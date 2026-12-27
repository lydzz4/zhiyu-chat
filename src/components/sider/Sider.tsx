import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconDataOutline16, IconCloseOutline16, IconPanelLeftOutline16, IconRefreshOutline16, IconSearchOutline16, IconSettingsOutline16, NewChatIcon } from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { searchSessionContent } from '../../services/chat/db.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openMemoryDialog } from '../memory/memoryDialogState.js'
import { openUsageDialog } from '../usage/usageDialogState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、搜索、按时间分组的会话列表、底部记忆/用量/设置；移动端放在抽屉里 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const [now, setNow] = useState(Date.now)
  const [query, setQuery] = useState('')
  const [contentHits, setContentHits] = useState<Map<string, string>>(new Map())
  const groups = useMemo(() => groupSessions(sessions, now, t), [sessions, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const trimmed = query.trim()
  const lower = trimmed.toLowerCase()

  // 内容搜索：防抖后扫 IndexedDB；标题过滤在渲染时即时做
  useEffect(() => {
    if (!trimmed) {
      setContentHits(new Map())
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      void searchSessionContent(trimmed)
        .then((hits) => {
          if (!cancelled) {
            setContentHits(hits)
          }
        })
        .catch(() => {})
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [trimmed])

  const matched = useMemo(() => {
    if (!trimmed) {
      return null
    }
    const list = sessions.filter(
      (session) =>
        (session.title || t('untitledChat')).toLowerCase().includes(lower) ||
        contentHits.has(session.id)
    )
    return new Set(list.map((session) => session.id))
  }, [trimmed, sessions, contentHits, lower, t])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.appName}>
          <span className={styles.logoDot} />
          <span>{t('appName')}</span>
        </div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <div className={styles.searchWrap}>
        <span className={styles.searchIcon}>
          <IconSearchOutline16 />
        </span>
        <input
          type="text"
          className={styles.search}
          placeholder={t('siderSearchPlaceholder')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setQuery('')
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className={styles.searchClear}
            aria-label={t('close')}
            onClick={() => setQuery('')}
          >
            <IconCloseOutline16 />
          </button>
        ) : null}
      </div>
      <div className={styles.listWrap}>
        {matched !== null && matched.size === 0 ? (
          <div className={styles.noResult}>{t('searchNoResults')}</div>
        ) : null}
        <div className={styles.list}>
          {matched !== null ? (
            <div className={styles.section}>
              <div className={styles.sectionHeader}>{t('searchResultLabel')}</div>
              {sessions
                .filter((session) => matched.has(session.id))
                .map((session) => (
                  <SessionItem
                    key={session.id}
                    session={session}
                    active={session.id === activeId}
                    snippet={contentHits.get(session.id)}
                    onDelete={() => setDeleting(session)}
                  />
                ))}
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.key} className={styles.section}>
                <div className={styles.sectionHeader}>{group.label}</div>
                {group.sessions.map((session) => (
                  <SessionItem
                    key={session.id}
                    session={session}
                    active={session.id === activeId}
                    onDelete={() => setDeleting(session)}
                  />
                ))}
              </div>
            ))
          )}
        </div>
      </div>
      <div className={styles.bottom}>
        <button type="button" className={styles.settings} onClick={() => {
            closeMobileSider()
            openMemoryDialog()
          }}>
          <span className={styles.settingsIcon}>
            <IconDataOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('siderMemoryButton')}</span>
        </button>
        <button type="button" className={styles.settings} onClick={() => {
            closeMobileSider()
            openUsageDialog()
          }}>
          <span className={styles.settingsIcon}>
            <IconRefreshOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('siderUsageButton')}</span>
        </button>
        <button type="button" className={styles.settings} onClick={() => {
            closeMobileSider()
            openSettings('general')
          }}>
          <span className={styles.settingsIcon}>
            <IconSettingsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('settings')}</span>
        </button>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer}>
        <Sider mobile />
      </div>
    </>
  )
}
