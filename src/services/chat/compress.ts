/**
 * 上下文压缩：长对话自动把较早轮次摘要成一段「更早对话摘要」，随 system 发送，
 * 请求里只保留最近的轮次，避免上下文无限膨胀。
 * - 触发：上下文估算 token 超过阈值（估算按 DeepSeek 口径：中文字≈0.6、其他≈0.3）；
 * - 摘要缓存：存在会话的 contextSummary 字段，随会话持久化；已有摘要时增量扩展、不重压全部；
 * - 压缩请求单独走一次 LLM 调用；失败不阻塞对话，当次仍按完整历史发送。
 */
import { getContextRounds } from './reply.js'
import type { Message } from './types.js'

/** 压缩配置（存 settings） */
export type CompressionConfig = {
  enabled: boolean
  /** 已用上下文达到窗口的这个百分比时自动压缩（75 就是 75%） */
  triggerPercent: number
  /** 压缩时保留最近几轮不压缩 */
  keepRecentRounds: number
}

export const DEFAULT_COMPRESSION: CompressionConfig = {
  enabled: true,
  triggerPercent: 75,
  keepRecentRounds: 6,
}

/** 百分比阈值的允许范围 */
export const MIN_TRIGGER_PERCENT = 10
export const MAX_TRIGGER_PERCENT = 95

/** 会话上缓存的压缩摘要 */
export type ContextSummary = {
  text: string
  /** 已摘要覆盖的最后一条消息 id；此后仍在历史里的轮次照常进入请求 */
  uptoMessageId: string
  createdAt: number
}

/** 中文/全角字符：这些按 0.6 token/字，其余按 0.3 */
const CJK = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/gu

/** 按 DeepSeek 口径粗略估算 token 数 */
export const estimateTokens = (text: string): number => {
  if (!text) {
    return 0
  }
  // 一次全局匹配数字符，比逐字符 test 快一个量级（大历史算估算时每秒都要跑）
  const cjk = text.match(CJK)?.length ?? 0
  return Math.ceil(cjk * 0.6 + (text.length - cjk) * 0.3)
}

const messageText = (message: Message): string =>
  message.role === 'user'
    ? message.content
    : message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')

/**
 * 估算历史 token。
 * `cap` 是提前收手用的上限：界面只需要知道「还剩多少」，历史已经超过窗口时不必算完
 * （导入的几千条大会话算全量会卡住渲染）。命中上限时返回 cap。
 */
export const estimateHistoryTokens = (
  history: Message[],
  cap = Number.POSITIVE_INFINITY
): number => {
  // 每条消息额外计入协议开销（角色、块结构），按每条 8 token 估
  let tokens = history.length * 8
  if (tokens >= cap) {
    return cap
  }
  for (const message of history) {
    tokens += estimateTokens(messageText(message))
    if (tokens >= cap) {
      return cap
    }
  }
  return tokens
}

export type CompressionOutcome = {
  /** 压缩后仍应进入请求的历史（被摘要覆盖的轮次已剔除） */
  history: Message[]
  /** 需要附加到 system 的摘要文本；空串表示本次请求没有摘要 */
  summaryText: string
  /** 本次是否执行了新的压缩 */
  compressed: boolean
  /** 新摘要覆盖到的最后一条消息 id；未压缩时为 undefined */
  uptoMessageId?: string
  /** 本次新压进去的轮数（手动 /compact 的提示用） */
  compressedRounds?: number
}

const NO_COMPRESSION: CompressionOutcome = { history: [], summaryText: '', compressed: false }

const noCompression = (history: Message[]): CompressionOutcome => ({
  ...NO_COMPRESSION,
  history,
})

/** 找摘要覆盖边界；覆盖的最后一条消息不在当前分支时摘要作废 */
const findBoundary = (history: Message[], uptoMessageId: string): number =>
  history.findIndex((message) => message.id === uptoMessageId)

/** 把若干轮拼成压缩用的对话文本 */
const transcriptOf = (rounds: [Message, Message][]): string =>
  rounds
    .map(
      ([user, reply]) =>
        `用户：${messageText(user)}\n助手：${messageText(reply as Message)}`
    )
    .join('\n\n')

/** 把几轮对话拼成纯文本（手动总结 / 接续到新对话用） */
export const formatTranscript = (rounds: [Message, Message][]): string => transcriptOf(rounds)

/**
 * 判断是否需要压缩并执行：
 * - 触发条件：已用上下文 ≥ 窗口 × triggerPercent（默认 75%）；`force` 用于手动 /compact，不看阈值；
 * - 未超阈值：已有有效摘要时沿用（请求保持更小），否则原样发送；
 * - 超阈值：无摘要 → 全量压缩保留窗口之外的轮次；有摘要且新增轮次足够 → 增量压缩（旧摘要+新轮次）。
 */
export const compressContext = async (
  history: Message[],
  existing: ContextSummary | undefined,
  config: CompressionConfig,
  call: (system: string, user: string, signal: AbortSignal) => Promise<string>,
  signal: AbortSignal,
  /** 本次请求前已用的上下文 token（与输入框旁剩余量同一口径） */
  usedTokens: number,
  /** 模型上下文窗口 */
  contextWindowTokens: number,
  /** 手动触发（/compact）：不看开关与阈值，直接把保留轮数之外的轮次压掉 */
  force = false
): Promise<CompressionOutcome> => {
  if (!config.enabled && !force) {
    return noCompression(history)
  }
  const boundary = existing ? findBoundary(history, existing.uptoMessageId) : -1
  // uptoMessageId='' 表示「从第一条消息之前就生效」（/carry 开的新对话），整段历史都在摘要之后
  const summaryValid = existing !== undefined && (existing.uptoMessageId === '' || boundary >= 0)
  const rounds = getContextRounds(history)
  // 手动 /compact 时如果轮数不够，就把保留轮数压到「只剩最近一轮」，别让命令白跑
  const keep = force
    ? Math.min(config.keepRecentRounds, Math.max(1, rounds.length - 1))
    : config.keepRecentRounds
  const limit = Math.max(1, contextWindowTokens) * (config.triggerPercent / 100)
  const overLimit = force || usedTokens >= limit

  // 没到阈值：沿用有效摘要即可
  if (!overLimit) {
    if (existing && summaryValid) {
      return {
        history: history.slice(boundary + 1),
        summaryText: existing.text,
        compressed: false,
      }
    }
    return noCompression(history)
  }

  // 超过阈值
  if (existing && summaryValid) {
    const tail = history.slice(boundary + 1)
    const tailRounds = getContextRounds(tail)
    if (tailRounds.length <= keep) {
      // 新增不多：沿用旧摘要
      return {
        history: tail,
        summaryText: existing.text,
        compressed: false,
      }
    }
    // 增量压缩：旧摘要 + 超出保留窗口的新轮次
    const newRounds = tailRounds.slice(0, tailRounds.length - keep)
    const last = newRounds.at(-1)?.[1]
    if (!last) {
      return { history: tail, summaryText: existing.text, compressed: false }
    }
    const summaryText = await summarizeRounds(newRounds, existing.text, call, signal)
    if (!summaryText) {
      return { history: tail, summaryText: existing.text, compressed: false }
    }
    const lastIndex = tail.findIndex((message) => message.id === last.id)
    return {
      history: lastIndex >= 0 ? tail.slice(lastIndex + 1) : tail,
      summaryText,
      compressed: true,
      uptoMessageId: last.id,
      compressedRounds: newRounds.length,
    }
  }

  // 全量压缩：保留窗口之外的轮次
  if (rounds.length <= keep) {
    return noCompression(history)
  }
  const compressing = rounds.slice(0, rounds.length - keep)
  const last = compressing.at(-1)?.[1]
  if (!last) {
    return noCompression(history)
  }
  const summaryText = await summarizeRounds(compressing, '', call, signal)
  if (!summaryText) {
    return noCompression(history)
  }
  const lastIndex = history.findIndex((message) => message.id === last.id)
  return {
    history: lastIndex >= 0 ? history.slice(lastIndex + 1) : history,
    summaryText,
    compressed: true,
    uptoMessageId: last.id,
    compressedRounds: compressing.length,
  }
}

/** 摘要请求的 system 提示词（Mock 服务识别「上下文压缩」返回固定摘要） */
export const COMPRESSION_PROMPT = [
  '你是上下文压缩助手。把给出的较早对话压缩成一段摘要，供后续对话作为背景：',
  '- 保留用户的身份信息、明确的决定与结论、未完成的事项和重要约定；',
  '- 舍弃寒暄、重复内容和过程细节；',
  '- 用第三人称、按要点列出，总长度不超过 400 字；直接输出摘要，不要加标题或解释。',
].join('\n')

/** 把摘要文本拼进 system prompt；空文本原样返回 */
export const appendSummaryToSystem = (system: string, summaryText: string): string =>
  summaryText
    ? `${system}\n\n以下是更早对话的摘要（由本机压缩生成，供参考）：\n${summaryText}`
    : system

/** 单次总结的输入上限（估算 token）：超过就分块，避免一次请求超窗 */
const SUMMARY_CHUNK_TOKENS = 20_000
/** 最多分多少块，再多就只总结最近的部分 */
const SUMMARY_MAX_CHUNKS = 40

/** 分段总结的合并提示词 */
export const COMPRESSION_MERGE_PROMPT = [
  '把下面几段分段总结合并成一段：去掉重复，保留全部事实、决定与约定；',
  '用第三人称、按要点列出，总长度不超过 400 字；直接输出摘要，不要标题或解释。',
].join('\n')

/**
 * 把若干轮总结成一段摘要；输入太大时先分块总结再合并。
 * 会话大到一次请求装不下时，不分块就会整次压缩失败——「手动压缩没反应」的常见原因之一。
 */
export const summarizeRounds = async (
  rounds: [Message, Message][],
  previous: string,
  call: (system: string, user: string, signal: AbortSignal) => Promise<string>,
  signal: AbortSignal,
  prompt = COMPRESSION_PROMPT,
  mergePrompt = COMPRESSION_MERGE_PROMPT
): Promise<string> => {
  const chunks: string[] = []
  let current: string[] = []
  let tokens = 0
  for (const round of rounds) {
    const text = transcriptOf([round])
    const size = estimateTokens(text)
    if (current.length > 0 && tokens + size > SUMMARY_CHUNK_TOKENS) {
      chunks.push(current.join('\n\n'))
      current = []
      tokens = 0
    }
    current.push(text)
    tokens += size
  }
  if (current.length > 0) {
    chunks.push(current.join('\n\n'))
  }
  const used = chunks.length > SUMMARY_MAX_CHUNKS ? chunks.slice(-SUMMARY_MAX_CHUNKS) : chunks
  if (used.length === 0) {
    return ''
  }
  if (used.length === 1) {
    const body = previous ? `已有摘要：\n${previous}\n\n新增对话：\n${used[0]}` : used[0]
    return (await call(prompt, body, signal)).trim()
  }
  const partials: string[] = []
  for (const chunk of used) {
    const part = (await call(prompt, chunk, signal)).trim()
    if (part) {
      partials.push(part)
    }
  }
  if (partials.length === 0) {
    return ''
  }
  if (partials.length === 1 && !previous) {
    return partials[0]
  }
  const merged = [
    previous ? `已有摘要：\n${previous}` : '',
    `分段总结：\n${partials.map((part, index) => `${index + 1}. ${part}`).join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return (await call(mergePrompt, merged, signal)).trim()
}
