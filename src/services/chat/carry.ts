/**
 * /carry：把当前上下文总结成一份可以带到新对话里的背景。
 * 具体分块、合并都在 compress.summarizeRounds 里，这里只给两段提示词。
 */
import { summarizeRounds } from './compress.js'
import type { Message } from './types.js'

export const CARRY_PROMPT = [
  '你是对话总结助手。把下面这段对话整理成一份可以带到新对话里的背景：',
  '- 保留：用户是谁、他的目标与处境、已经明确的结论与决定、未完成的事项、正在做的事、称呼与约定、语气偏好；',
  '- 舍弃：寒暄、重复、过程细节、已经被推翻的方案；',
  '- 用第三人称、按要点列出，总长度不超过 600 字；直接输出，不要标题或解释。',
].join('\n')

export const CARRY_MERGE_PROMPT = [
  '把下面几段分段总结合并成一份完整的背景：去掉重复，保留全部事实、决定与约定。',
  '用第三人称、按要点列出，不超过 800 字；直接输出，不要标题或解释。',
].join('\n')

export const summarizeContext = async (
  rounds: [Message, Message][],
  previousSummary: string,
  call: (system: string, user: string, signal: AbortSignal) => Promise<string>,
  signal: AbortSignal
): Promise<{ text: string }> => {
  const previous = previousSummary.trim()
  const text = await summarizeRounds(rounds, previous, call, signal, CARRY_PROMPT, CARRY_MERGE_PROMPT)
  if (text) {
    return { text }
  }
  if (previous) {
    return { text: previous }
  }
  throw new Error('empty summary')
}
