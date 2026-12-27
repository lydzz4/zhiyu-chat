import clsx from 'clsx'
import { useMemo } from 'react'
import { useChatStore } from '../../services/chat/store.js'
import { useDrafts } from '../../services/chat/drafts.js'
import {
  effectiveContextTokens,
  formatTokensShort,
  getContextRemaining,
  getHistoryTokens,
} from '../../services/chat/contextUsage.js'
import { useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'

/** 输入框旁的「上下文剩余量」：最后一条回复的真实 usage + 当前草稿估算，流式开始即更新 */
export const ContextMeter = ({ sessionId }: { sessionId: string }) => {
  const t = useTranslate()
  const session = useChatStore((state) => state.sessionCache[sessionId])
  const draftText = useDrafts((state) => state.drafts.get(sessionId)?.text ?? '')
  const contextWindowTokens = useSettings((state) => state.contextWindowTokens)
  const contextBudgetTokens = useSettings((state) => state.contextBudgetTokens)
  // 预算比窗口小时，新请求会先把上下文压到预算以内，所以这里按预算算「剩余」
  const limit = effectiveContextTokens(contextWindowTokens, contextBudgetTokens)
  // 历史 token 只在会话内容变化时重算：没有 usage 的会话（导入的历史、上游不回 usage）
  // 要按文本估算，放在每次按键都跑会卡住输入
  const history = useMemo(
    () => (session ? getHistoryTokens(session, limit) : { tokens: 0, estimated: false }),
    [session, limit]
  )
  // 会话还在加载（缓存未命中）时不显示，避免闪一个错误的数字
  if (!session) {
    return null
  }
  const { percent, used, total, estimated } = getContextRemaining(
    history,
    draftText,
    contextWindowTokens,
    contextBudgetTokens
  )
  const full = t('contextRemaining', { percent })
  // 悬停看具体数字：导入的历史没有 usage，用 ≈ 标出是估算值
  const title = `${full} · ${estimated ? '≈' : ''}${formatTokensShort(used)} / ${formatTokensShort(total)}`
  return (
    <span
      className={clsx(styles.contextMeter, percent < 20 && styles.contextMeterLow)}
      aria-live="off"
      title={title}
    >
      {/* 桌面端完整文案；手机等窄屏换成短写，避免挤掉输入行右侧的按钮 */}
      <span className={styles.contextMeterFull}>{full}</span>
      <span className={styles.contextMeterShort}>{t('contextRemainingShort', { percent })}</span>
    </span>
  )
}
