/**
 * 内部任务的「一次性取全文」调用：上下文压缩、记忆整理、手动提取都用它。
 * 与主对话不同：关闭深度思考、不带任何工具、固定开安全审核，只取正文文本。
 * 用量通过 onUsage 回传给调用方（默认计入本机统计，不再像 0.8.5 那样漏记）。
 */
import { streamMessage } from './client.js'
import type { ChatModel, MessageUsage } from './types.js'

/** 安全审核固定开启，与主请求一致 */
const SAFETY_CHECK = { level: 'high' } as const

export type CollectInput = {
  apiKey: string
  model: ChatModel
  system: string
  /** 单条 user 消息（这些内部任务的输入都是一整段文字） */
  user: string
  signal: AbortSignal
  /** 收到服务端用量回执时回调；可用于计入本机统计 */
  onUsage?: (usage: MessageUsage) => void
}

export const collectText = async ({
  apiKey,
  model,
  system,
  user,
  signal,
  onUsage,
}: CollectInput): Promise<string> => {
  let text = ''
  let latest: MessageUsage | null = null
  for await (const event of streamMessage(
    apiKey,
    {
      model,
      system,
      messages: [{ role: 'user', content: user }],
      thinking: { type: 'disabled' },
      tools: [],
      safety_check: SAFETY_CHECK,
    },
    signal
  )) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
    } else if (event.type === 'message_delta' && event.usage) {
      // message_delta 里的 usage 是全轮累计值，取最后一次即可
      latest = event.usage
    }
  }
  if (latest && onUsage) {
    onUsage(latest)
  }
  return text
}
