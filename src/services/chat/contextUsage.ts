/**
 * 上下文剩余量：输入框旁实时显示当前会话还剩多少上下文可用。
 * - 有真实 usage 就用：input + cache 写入 + cache 读取 = 那次请求的完整上下文大小，
 *   流式回复开始（message_start）即更新，压缩后的下一次请求会自然回落；
 * - 没有 usage 时按消息文本估算：官方导出包导入的历史没有 usage 字段，上游不回 usage 也会缺，
 *   不兜底的话这些会话会永远显示「剩余 100%」；
 * - 再加上当前未发送草稿的估算（按 DeepSeek 口径：中文≈0.6、其他≈0.3 token/字符）；
 * - 百分比向下取整：只要用了就是 99%，只有一条消息都没发过的会话才是 100%。
 */
import { getVisibleMessages } from './branches.js'
import { estimateHistoryTokens, estimateTokens } from './compress.js'
import type { Message, Session } from './types.js'

/** 最后一次请求实际占用的上下文 token 数；没有 usage 数据时返回 null */
export const getLastRequestTokens = (messages: Message[]): number | null => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role === 'assistant' && message.usage) {
      return (
        message.usage.input_tokens +
        message.usage.cache_creation_input_tokens +
        message.usage.cache_read_input_tokens
      )
    }
  }
  return null
}

export type HistoryTokens = {
  tokens: number
  /** true 表示没有真实 usage，这个数是按文本估算的 */
  estimated: boolean
}

/**
 * 整段上下文占用的 token。
 * - 已经有压缩摘要：真正发出去的只是「摘要 + 边界之后的轮次」，按它估（压完剩余量会立刻回涨，
 *   否则旧请求的 usage 会把界面锁在压缩前的数字上）；
 * - 没有摘要：有真实 usage 用最后的真实值，没有就按文本估算，超过窗口就提前收手。
 */
export const getHistoryTokens = (session: Session, contextWindowTokens: number): HistoryTokens => {
  const messages = getVisibleMessages(session)
  const summary = session.contextSummary
  const boundary = summary ? messages.findIndex((message) => message.id === summary.uptoMessageId) : -1
  // uptoMessageId='' = 摘要从第一条消息之前就生效（/carry 开的新对话）
  if (summary && (summary.uptoMessageId === '' || boundary >= 0)) {
    const tail = messages.slice(boundary + 1)
    return {
      tokens:
        estimateTokens(summary.text) +
        estimateHistoryTokens(tail, Math.max(1, contextWindowTokens)),
      estimated: true,
    }
  }
  const measured = getLastRequestTokens(messages)
  if (measured !== null) {
    return { tokens: measured, estimated: false }
  }
  return {
    tokens: estimateHistoryTokens(messages, Math.max(1, contextWindowTokens)),
    estimated: true,
  }
}

/** 真正生效的上下文上限：窗口与预算取小（预算 0 = 不限） */
export const effectiveContextTokens = (
  contextWindowTokens: number,
  contextBudgetTokens: number
): number => {
  const window = Math.max(1, contextWindowTokens)
  return contextBudgetTokens > 0 ? Math.min(window, Math.max(1, contextBudgetTokens)) : window
}

export type ContextRemaining = {
  /** 已用（含草稿估算） */
  used: number
  /** 窗口总大小 */
  total: number
  /** 剩余，不小于 0 */
  remaining: number
  /** 剩余百分比 0-100，向下取整 */
  percent: number
  /** 已用量里是否含估算部分 */
  estimated: boolean
}

export const getContextRemaining = (
  history: HistoryTokens,
  draftText: string,
  contextWindowTokens: number,
  contextBudgetTokens = 0
): ContextRemaining => {
  const used = history.tokens + estimateTokens(draftText)
  const total = effectiveContextTokens(contextWindowTokens, contextBudgetTokens)
  const remaining = Math.max(0, total - used)
  return {
    used,
    total,
    remaining,
    percent: Math.floor((remaining / total) * 100),
    estimated: history.estimated,
  }
}

/** 紧凑格式：12300 → 12.3k，128000 → 128k，1000000 → 1M */
export const formatTokensShort = (count: number): string => {
  if (count >= 1_000_000) {
    const millions = count / 1_000_000
    return `${(Number.isInteger(millions) ? millions.toFixed(0) : millions.toFixed(1)).replace(/\.0$/, '')}M`
  }
  return count >= 1000
    ? `${(count / 1000).toFixed(count >= 100000 ? 0 : 1).replace(/\.0$/, '')}k`
    : `${count}`
}
