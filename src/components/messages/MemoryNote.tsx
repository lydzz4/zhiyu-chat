import clsx from 'clsx'
import { memo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconCheckOutline16, IconThinkOutline14 } from '../base/icons.js'
import { Tooltip } from '../base/Tooltip.js'
import { getMemoriesByIds, useMemories } from '../../services/memory/store.js'
import { forgetRemembered } from '../../services/chat/store.js'
import styles from './MemoryNote.module.css'

/**
 * 回复下方的记忆标注：
 * - 本次回答参考了哪些长期记忆（可展开看具体内容）；
 * - 这条回复之后自动写下了哪几条新记忆（可撤销）。
 * 两者都没有时不渲染。
 */
export const MemoryNote = memo(function MemoryNote({
  sessionId,
  messageId,
  injectedIds,
  rememberedIds,
  disabled,
}: {
  sessionId: string
  messageId: string
  injectedIds?: string[]
  rememberedIds?: string[]
  disabled: boolean
}) {
  const t = useTranslate()
  // 订阅记忆列表，撤销或编辑后文字能立即跟着变
  const memories = useMemories((state) => state.memories)
  const [open, setOpen] = useState<'used' | 'saved' | null>(null)
  const byId = new Map(memories.map((memory) => [memory.id, memory]))
  const used = getMemoriesByIds(injectedIds ?? []).filter((memory) => byId.has(memory.id))
  const saved = (rememberedIds ?? [])
    .map((id) => byId.get(id))
    .filter((memory): memory is NonNullable<typeof memory> => memory !== undefined)
  if (used.length === 0 && saved.length === 0) {
    return null
  }
  return (
    <div className={styles.wrap}>
      {used.length > 0 ? (
        <button
          type="button"
          className={clsx(
            styles.pill,
            'ds-memory-used',
            open === 'used' && styles.pillActive,
            open === 'used' && 'ds-memory-used-open'
          )}
          aria-expanded={open === 'used'}
          onClick={() => setOpen(open === 'used' ? null : 'used')}
        >
          <IconThinkOutline14 />
          <span>{t('memoryUsedCount', { count: used.length })}</span>
        </button>
      ) : null}
      {saved.length > 0 ? (
        <button
          type="button"
          className={clsx(styles.pill, styles.pillSaved, open === 'saved' && styles.pillActive)}
          aria-expanded={open === 'saved'}
          onClick={() => setOpen(open === 'saved' ? null : 'saved')}
        >
          <IconCheckOutline16 />
          <span>{t('memorySavedCount', { count: saved.length })}</span>
        </button>
      ) : null}
      {open ? (
        <div className={styles.panel}>
          {(open === 'used' ? used : saved).map((memory) => (
            <div key={memory.id} className={styles.row}>
              <span className={styles.text}>{memory.content}</span>
              {memory.evidence ? (
                <Tooltip content={t('memoryEvidenceTooltip')}>
                  <span className={styles.evidence}>「{memory.evidence}」</span>
                </Tooltip>
              ) : null}
            </div>
          ))}
          {open === 'saved' ? (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.undo}
                disabled={disabled}
                onClick={() => {
                  setOpen(null)
                  void forgetRemembered(
                    sessionId,
                    messageId,
                    saved.map((memory) => memory.id)
                  )
                }}
              >
                {t('memoryUndo')}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
})
