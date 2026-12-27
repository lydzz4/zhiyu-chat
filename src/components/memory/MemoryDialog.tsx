import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { formatDate } from '../../utils/format.js'
import { collectText } from '../../services/api/collect.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { useChatStore } from '../../services/chat/store.js'
import {
  addMemory,
  clearMemories,
  clearProfile,
  extractMemories,
  MEMORY_LIMIT,
  removeMemory,
  setProfile,
  updateMemory,
  useMemories,
  type Memory,
} from '../../services/memory/store.js'
import { useSettings } from '../../services/settings.js'
import { recordReplyUsage } from '../../services/usage/store.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { closeMemoryDialog, useMemoryDialog } from './memoryDialogState.js'
import styles from './Memory.module.css'

/** 当前模型名（与 chat/store 的请求口径一致） */
const currentModel = () => useSettings.getState().model.trim() || 'deepseek-flash'

/** 记忆管理弹窗：长期画像 / 记忆条目两个分页 */
export const MemoryDialog = () => {
  const open = useMemoryDialog((state) => state.open)
  return open ? <MemoryContent /> : null
}

const MemoryContent = () => {
  const t = useTranslate()
  const memories = useMemories((state) => state.memories)
  const profile = useMemories((state) => state.profile)
  const [tab, setTab] = useState<'list' | 'profile'>('list')
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [editingProfile, setEditingProfile] = useState(false)
  const [extracting, setExtracting] = useState(false)
  const [extractHint, setExtractHint] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const activeId = useChatStore((state) => state.activeId)
  const streaming = useChatStore((state) =>
    state.activeId !== null ? Object.hasOwn(state.streaming, state.activeId) : false
  )
  const importingHistory = useChatStore((state) => state.importingHistory)

  const filtered = useMemo(() => {
    const key = query.trim().toLowerCase()
    if (!key) {
      return memories
    }
    return memories.filter((memory) => memory.content.toLowerCase().includes(key))
  }, [memories, query])

  /** 手动补跑一次整理：取当前会话发给模型 */
  const onExtract = () => {
    if (extracting) {
      return
    }
    const sessionId = activeId
    const session = sessionId !== null ? useChatStore.getState().sessionCache[sessionId] : undefined
    if (!session) {
      setExtractHint(t('memoryExtractNeedSession'))
      return
    }
    setExtracting(true)
    setExtractHint(null)
    const controller = new AbortController()
    const model = useSettings.getState().memoryModel.trim() || currentModel()
    void extractMemories(
      { messages: getVisibleMessages(session) },
      (system, user, signal) =>
        collectText({
          apiKey: useSettings.getState().apiKey ?? '',
          model,
          system,
          user,
          signal,
          onUsage: (usage) => recordReplyUsage(model, usage),
        }),
      controller.signal
    )
      .then((result) => {
        const count = result.added + result.updated
        showToast({
          key: count > 0 ? 'memoryExtracted' : 'memoryExtractedNone',
          params: { count },
        })
        if (result.consolidated > 0) {
          setExtractHint(t('memoryConsolidatedHint', { count: result.consolidated }))
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return
        }
        showToast({
          key: 'memoryExtractFailed',
          type: 'error',
          params: { message: error instanceof Error ? error.message : String(error) },
        })
      })
      .finally(() => setExtracting(false))
  }

  return (
    <Modal
      title={`${t('memoryDialogTitle')}（${memories.length}）`}
      closable
      className={styles.dialog}
      mainClassName={styles.dialogMain}
      onClose={() => {
        if (!extracting) {
          closeMemoryDialog()
        }
      }}
    >
      <div role="tablist" className={styles.tabs}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'list'}
          className={clsx(styles.tab, tab === 'list' && styles.tabActive)}
          onClick={() => setTab('list')}
        >
          {t('memoryTabList')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'profile'}
          className={clsx(styles.tab, tab === 'profile' && styles.tabActive)}
          onClick={() => setTab('profile')}
        >
          {t('memoryTabProfile')}
        </button>
      </div>
      {tab === 'profile' ? (
        <ProfilePanel
          text={profile.text}
          updatedAt={profile.updatedAt}
          editing={editingProfile}
          disabled={extracting || importingHistory}
          onEdit={() => setEditingProfile(true)}
          onCancel={() => setEditingProfile(false)}
        />
      ) : (
        <>
          <div className={styles.description}>{t('memoryDialogDescription')}</div>
          {memories.length >= MEMORY_LIMIT * 0.8 ? (
            <div className={styles.hint}>
              {t('memoryLimitHint', { count: memories.length, limit: MEMORY_LIMIT })}
            </div>
          ) : null}
          <div className={styles.toolbar}>
            <input
              type="text"
              className={styles.search}
              placeholder={t('memorySearchPlaceholder')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button
              variant="outlined"
              size="m"
              disabled={importingHistory}
              onClick={() => setEditingId('new')}
            >
              {t('memoryAddButton')}
            </Button>
            <Button
              variant="outlined"
              size="m"
              disabled={importingHistory || streaming || extracting}
              onClick={onExtract}
            >
              {extracting ? t('memoryExtracting') : t('memoryExtractButton')}
            </Button>
          </div>
          {extractHint ? <div className={styles.hint}>{extractHint}</div> : null}
          {editingId !== null ? (
            <MemoryEditor editingId={editingId} onClose={() => setEditingId(null)} />
          ) : null}
          {filtered.length === 0 ? (
            <div className={styles.empty}>{t('memoryEmpty')}</div>
          ) : (
            <div className={styles.list}>
              {filtered.map((memory) => (
                <MemoryItem
                  key={memory.id}
                  memory={memory}
                  onEdit={() => setEditingId(memory.id)}
                  onDelete={() => {
                    void removeMemory(memory.id).then(() => showToast({ key: 'memoryDeleted' }))
                  }}
                />
              ))}
            </div>
          )}
          <div className={styles.footer}>
            <Button
              variant="dangerOutlined"
              size="s"
              disabled={memories.length === 0 || extracting}
              onClick={() => setClearing(true)}
            >
              {t('memoryClearButton')}
            </Button>
          </div>
        </>
      )}
      {clearing ? (
        <ClearConfirm count={memories.length} onClose={() => setClearing(false)} />
      ) : null}
    </Modal>
  )
}

/** 长期画像：一段持续改写的文字，可整段编辑或清空 */
const ProfilePanel = ({
  text,
  updatedAt,
  editing,
  disabled,
  onEdit,
  onCancel,
}: {
  text: string
  updatedAt: number
  editing: boolean
  disabled: boolean
  onEdit: () => void
  onCancel: () => void
}) => {
  const t = useTranslate()
  const [value, setValue] = useState(text)
  const [busy, setBusy] = useState(false)
  const [clearing, setClearing] = useState(false)
  return (
    <>
      <div className={styles.description}>
        {updatedAt > 0
          ? t('memoryProfileUpdated', { date: formatDate(new Date(updatedAt)) ?? '' })
          : ''}
      </div>
      {editing ? (
        <div className={styles.editor}>
          <textarea
            value={value}
            rows={12}
            maxLength={1200}
            placeholder={t('memoryProfilePlaceholder')}
            onChange={(event) => setValue(event.target.value)}
          />
          <div className={styles.editorActions}>
            <Button variant="outlined" size="m" disabled={busy} onClick={onCancel}>
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              size="m"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void setProfile(value)
                  .then(() => {
                    showToast({ key: 'memorySaved' })
                    onCancel()
                  })
                  .finally(() => setBusy(false))
              }}
            >
              {t('memorySaveAction')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.profileBox}>
            {text.trim() ? text : <span className={styles.profileEmpty}>{t('memoryProfileEmpty')}</span>}
          </div>
          <div className={styles.footer}>
            <Button
              variant="dangerOutlined"
              size="s"
              disabled={disabled || !text.trim()}
              onClick={() => setClearing(true)}
            >
              {t('memoryProfileClear')}
            </Button>
            <Button
              variant="outlined"
              size="s"
              disabled={disabled}
              onClick={() => {
                setValue(text)
                onEdit()
              }}
            >
              {t('memoryProfileEdit')}
            </Button>
          </div>
          {clearing ? <ProfileClearConfirm onClose={() => setClearing(false)} /> : null}
        </>
      )}
    </>
  )
}

/** 单条记忆：内容 + 出处 + 来源/时间徽章 + 编辑/删除 */
const MemoryItem = ({
  memory,
  onEdit,
  onDelete,
}: {
  memory: Memory
  onEdit: () => void
  onDelete: () => void
}) => {
  const t = useTranslate()
  return (
    <div className={styles.item}>
      <div className={styles.itemText}>{memory.content}</div>
      {memory.evidence ? (
        <div className={styles.evidence} title={t('memoryEvidenceTooltip')}>
          「{memory.evidence}」
        </div>
      ) : null}
      <div className={styles.itemMeta}>
        <span className={clsx(styles.badge, memory.source === 'manual' && styles.badgeManual)}>
          {t(memory.source === 'manual' ? 'memoryManualBadge' : 'memoryAutoBadge')}
        </span>
        <span className={styles.date}>{formatDate(new Date(memory.updatedAt))}</span>
      </div>
      <div className={styles.itemActions}>
        <Button variant="outlined" size="s" onClick={onEdit}>
          {t('memoryEditAction')}
        </Button>
        <Button variant="dangerOutlined" size="s" onClick={onDelete}>
          {t('delete')}
        </Button>
      </div>
    </div>
  )
}

/** 新增 / 编辑记忆的内联表单 */
const MemoryEditor = ({
  editingId,
  onClose,
}: {
  editingId: string | 'new'
  onClose: () => void
}) => {
  const t = useTranslate()
  const sessionId = useChatStore((state) => state.activeId)
  const existing =
    editingId === 'new'
      ? undefined
      : useMemories.getState().memories.find((m) => m.id === editingId)
  const [value, setValue] = useState(existing?.content ?? '')
  const [busy, setBusy] = useState(false)
  const valid = value.trim().length > 0 && value.trim().length <= 200
  return (
    <div className={styles.editor}>
      <textarea
        value={value}
        rows={3}
        maxLength={200}
        placeholder={t('memoryEditPlaceholder')}
        onChange={(event) => setValue(event.target.value)}
      />
      <div className={styles.editorActions}>
        <Button variant="outlined" size="m" disabled={busy} onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          size="m"
          disabled={busy || !valid}
          onClick={() => {
            setBusy(true)
            const task =
              existing !== undefined
                ? updateMemory(existing.id, value)
                : addMemory({ content: value, source: 'manual', sessionId: sessionId ?? undefined })
            void task
              .then(() => {
                showToast({ key: 'memorySaved' })
                onClose()
              })
              .finally(() => setBusy(false))
          }}
        >
          {t('memorySaveAction')}
        </Button>
      </div>
    </div>
  )
}

/** 清空全部记忆：两步确认，第二步才真的执行 */
const ClearConfirm = ({ count, onClose }: { count: number; onClose: () => void }) => {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  return (
    <Modal
      title={t(confirmed ? 'memoryClearFinalTitle' : 'memoryClearConfirmTitle')}
      className={styles.clearConfirm}
      onClose={onClose}
      footer={
        <div className={styles.clearActions} aria-busy={busy}>
          <Button variant="outlined" autoFocus disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          {confirmed ? (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void clearMemories()
                  .then(() => {
                    showToast({ key: 'memoryCleared' })
                    onClose()
                  })
                  .finally(() => setBusy(false))
              }}
            >
              {t('memoryClearFinalAction')}
            </Button>
          ) : (
            <Button variant="danger" disabled={busy} onClick={() => setConfirmed(true)}>
              {t('memoryClearContinue')}
            </Button>
          )}
        </div>
      }
    >
      {confirmed
        ? t('memoryClearFinalDescription', { count })
        : t('memoryClearConfirmDescription', { count })}
    </Modal>
  )
}

/** 清空长期画像：同样两步确认 */
const ProfileClearConfirm = ({ onClose }: { onClose: () => void }) => {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  return (
    <Modal
      title={t(confirmed ? 'memoryProfileClearFinalTitle' : 'memoryProfileClearConfirmTitle')}
      className={styles.clearConfirm}
      onClose={onClose}
      footer={
        <div className={styles.clearActions} aria-busy={busy}>
          <Button variant="outlined" autoFocus disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          {confirmed ? (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void clearProfile()
                  .then(() => {
                    showToast({ key: 'memoryProfileCleared' })
                    onClose()
                  })
                  .finally(() => setBusy(false))
              }}
            >
              {t('memoryProfileClearFinalAction')}
            </Button>
          ) : (
            <Button variant="danger" disabled={busy} onClick={() => setConfirmed(true)}>
              {t('memoryClearContinue')}
            </Button>
          )}
        </div>
      }
    >
      {confirmed
        ? t('memoryProfileClearFinalDescription')
        : t('memoryProfileClearConfirmDescription')}
    </Modal>
  )
}
