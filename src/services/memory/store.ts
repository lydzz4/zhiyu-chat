/**
 * 本地长期记忆：仿 ChatGPT 的跨会话记忆。
 *
 * 两条通道（对应 ChatGPT 的 Saved memories / Reference chat history）：
 * - 记忆条目（memories）：一条条可编辑的事实，自动提取或手动添加；
 * - 长期画像（profile）：一段随对话持续改写的整体印象，每次请求整段注入。
 *
 * 流程：
 * 1. 每轮回复正常完成后（发送 / 重新生成 / 编辑提问触发的），静默调用一次模型：
 *    输入「最近若干轮对话 + 现有记忆清单 + 旧画像」，输出新增 / 改写 / 删除指令与新画像；
 * 2. 落库；写入的条目 id 记在那条回复上，界面显示「已记住 N 条」，可展开、可撤销；
 * 3. 每次发消息把画像与记忆（默认全量）拼进 system prompt，并把用了哪几条记在回复上。
 *
 * 全部数据存 IndexedDB（按服务划分的扩展 库），只随聊天请求发往用户配置的 API 服务。
 */
import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import { getExtrasDB } from '../appData/db.js'
import { estimateTokens } from '../chat/compress.js'

export type Memory = {
  id: string
  content: string
  /** auto = 模型从会话提取；manual = 手动添加 */
  source: 'auto' | 'manual'
  /** 提取来源会话 */
  sessionId?: string
  /** 触发这条记忆的原话摘录（出处） */
  evidence?: string
  createdAt: number
  updatedAt: number
  /** 最近一次被注入请求的时间与累计次数 */
  lastUsedAt?: number
  useCount?: number
}

/** 关于用户的长期画像：一段随对话持续改写的文字 */
export type MemoryProfile = {
  text: string
  updatedAt: number
}

type MemoryState = {
  ready: boolean
  memories: Memory[]
  profile: MemoryProfile
}

export const useMemories = create<MemoryState>(() => ({
  ready: false,
  memories: [],
  profile: { text: '', updatedAt: 0 },
}))

const PROFILE_KEY = 'profile'

const reportError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[memory] ${action} failed`, error)
}

const sortMemories = (memories: Memory[]) => [...memories].sort((a, b) => b.updatedAt - a.updatedAt)

/** 启动时加载；库不可用时内存模式（不持久化） */
export const initMemories = (): Promise<void> => {
  if (useMemories.getState().ready) {
    return Promise.resolve()
  }
  return (async () => {
    try {
      const db = await getExtrasDB()
      const [stored, profile] = await Promise.all([
        db.getAll('memories'),
        db.get('profile', PROFILE_KEY),
      ])
      useMemories.setState({
        ready: true,
        memories: sortMemories(stored),
        profile: profile ?? { text: '', updatedAt: 0 },
      })
    } catch (error) {
      reportError('init')(error)
      useMemories.setState({ ready: true })
    }
  })()
}

/** 归一化后比对，用于去重 */
const normalize = (text: string) => text.replace(/\s+/g, '').toLowerCase()

export const addMemory = async (input: {
  content: string
  source: Memory['source']
  sessionId?: string
  evidence?: string
}): Promise<Memory> => {
  const duplicate = useMemories.getState().memories.find(
    (item) => normalize(item.content) === normalize(input.content)
  )
  if (duplicate) {
    if (input.source === 'manual' && duplicate.source === 'auto') {
      const edited = { ...duplicate, source: input.source, content: input.content.trim(), updatedAt: Date.now() }
      await putMemory(edited)
      return edited
    }
    return duplicate
  }
  const now = Date.now()
  const memory: Memory = {
    id: createId(),
    content: input.content.trim(),
    source: input.source,
    sessionId: input.sessionId,
    evidence: input.evidence?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  }
  useMemories.setState((state) => ({
    memories: sortMemories([
      memory,
      ...state.memories.filter((item) => normalize(item.content) !== normalize(memory.content)),
    ]),
  }))
  try {
    await (await getExtrasDB()).put('memories', memory)
  } catch (error) {
    reportError('add memory')(error)
  }
  return memory
}

/** 直接写入一条已构造好的记忆（提取流程里改写时用） */
const putMemory = async (memory: Memory): Promise<void> => {
  useMemories.setState((state) => ({
    memories: sortMemories(
      state.memories.map((item) => (item.id === memory.id ? memory : item))
    ),
  }))
  try {
    await (await getExtrasDB()).put('memories', memory)
  } catch (error) {
    reportError('put memory')(error)
  }
}

export const updateMemory = async (id: string, content: string): Promise<void> => {
  const existing = useMemories.getState().memories.find((memory) => memory.id === id)
  if (!existing || !content.trim()) {
    return
  }
  await putMemory({ ...existing, source: 'manual', content: content.trim(), updatedAt: Date.now() })
}

/** 按 id 批量删除（撤销一次自动提取用） */
export const removeMemories = async (ids: string[]): Promise<void> => {
  if (ids.length === 0) {
    return
  }
  const removing = new Set(ids)
  useMemories.setState((state) => ({
    memories: state.memories.filter((memory) => !removing.has(memory.id)),
  }))
  try {
    const db = await getExtrasDB()
    const tx = db.transaction('memories', 'readwrite')
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done])
  } catch (error) {
    reportError('remove memories')(error)
  }
}

export const removeMemory = (id: string) => removeMemories([id])

export const clearMemories = async (): Promise<void> => {
  useMemories.setState({ memories: [] })
  try {
    await (await getExtrasDB()).clear('memories')
  } catch (error) {
    reportError('clear memories')(error)
  }
}

/** 整体替换画像（界面编辑或自动更新后调用） */
export const setProfile = async (text: string): Promise<void> => {
  const profile: MemoryProfile = { text: text.trim(), updatedAt: Date.now() }
  useMemories.setState({ profile })
  try {
    await (await getExtrasDB()).put('profile', profile, PROFILE_KEY)
  } catch (error) {
    reportError('set profile')(error)
  }
}

export const clearProfile = async (): Promise<void> => {
  useMemories.setState({ profile: { text: '', updatedAt: 0 } })
  try {
    await (await getExtrasDB()).delete('profile', PROFILE_KEY)
  } catch (error) {
    reportError('clear profile')(error)
  }
}

/** 备份恢复：用给定列表整体替换内存中的记忆（落库由调用方负责） */
export const replaceMemories = (memories: Memory[]) =>
  useMemories.setState({ ready: true, memories: sortMemories(memories) })

/** 备份恢复：整体替换画像 */
export const replaceProfile = (profile: MemoryProfile | null) =>
  useMemories.setState({ profile: profile ?? { text: '', updatedAt: 0 } })

/**
 * 记录注入：更新 lastUsedAt / useCount。
 * 内存里的状态立刻更新；落库合并成一次事务并延迟 2 秒写，
 * 因为「全量注入」下一个请求会带上全部记忆，逐条写会把每轮变成 N 次读写。
 */
const PENDING_USAGE_FLUSH_MS = 2000
let pendingUsage = new Map<string, number>()
let usageTimer: ReturnType<typeof setTimeout> | null = null

const flushUsage = () => {
  if (usageTimer !== null) {
    clearTimeout(usageTimer)
    usageTimer = null
  }
  const pending = pendingUsage
  pendingUsage = new Map()
  if (pending.size === 0) {
    return
  }
  void (async () => {
    try {
      const db = await getExtrasDB()
      const tx = db.transaction('memories', 'readwrite')
      await Promise.all([
        ...[...pending].map(async ([id, at]) => {
          const memory = await tx.store.get(id)
          if (memory) {
            await tx.store.put({
              ...memory,
              lastUsedAt: at,
              useCount: (memory.useCount ?? 0) + 1,
            })
          }
        }),
        tx.done,
      ])
    } catch (error) {
      reportError('record memory usage')(error)
    }
  })()
}

const recordUsage = (ids: string[]) => {
  if (ids.length === 0) {
    return
  }
  const now = Date.now()
  const wanted = new Set(ids)
  useMemories.setState((state) => ({
    memories: state.memories.map((memory) =>
      wanted.has(memory.id)
        ? { ...memory, lastUsedAt: now, useCount: (memory.useCount ?? 0) + 1 }
        : memory
    ),
  }))
  for (const id of ids) {
    pendingUsage.set(id, now)
  }
  if (usageTimer === null) {
    usageTimer = setTimeout(flushUsage, PENDING_USAGE_FLUSH_MS)
  }
}

/** 页面隐藏或刷新前把还没落库的使用记录写掉 */
export const flushMemoryUsage = () => {
  if (pendingUsage.size > 0) {
    flushUsage()
  }
}

/** 从问题里取检索词：中文按 2 字滑窗、英文数字整词。只用于超限时排序，不做语义检索 */
const extractTokens = (text: string): string[] => {
  const segments = text.toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9][a-z0-9_-]*/gu) ?? []
  const tokens = new Set<string>()
  for (const segment of segments) {
    if (/[\p{Script=Han}]/u.test(segment)) {
      if (segment.length === 1) {
        tokens.add(segment)
      }
      for (let i = 0; i + 2 <= segment.length; i++) {
        tokens.add(segment.slice(i, i + 2))
      }
    } else if (segment.length >= 2) {
      tokens.add(segment)
    }
  }
  return [...tokens].slice(0, 24)
}

/** 记忆注入的软上限：默认全量注入，超过这个量才按相关度截断 */
export const INJECT_TOKEN_BUDGET = 2000

/** 画像注入的软上限（字） */
export const PROFILE_CHAR_BUDGET = 800

/**
 * 选本轮要注入的记忆：默认全量；总量超过预算时按
 * 「关键词命中 + 新近度 + 使用频次」排序，取到预算内为止。
 */
export const selectMemoriesForRequest = (question: string): Memory[] => {
  const { memories } = useMemories.getState()
  if (memories.length === 0) {
    return []
  }
  const total = memories.reduce((sum, memory) => sum + estimateTokens(memory.content) + 4, 0)
  if (total <= INJECT_TOKEN_BUDGET) {
    return memories
  }
  const tokens = extractTokens(question)
  const now = Date.now()
  const scored = memories.map((memory) => {
    let score = 0
    for (const token of tokens) {
      if (memory.content.toLowerCase().includes(token)) {
        score += token.length >= 2 ? 2 : 1
      }
    }
    if (now - memory.updatedAt < 7 * 24 * 3600 * 1000) {
      score += 0.5
    }
    score += Math.min(memory.useCount ?? 0, 10) * 0.2
    return { memory, score }
  })
  scored.sort((a, b) => b.score - a.score || b.memory.updatedAt - a.memory.updatedAt)
  const picked: Memory[] = []
  let used = 0
  for (const { memory } of scored) {
    const cost = estimateTokens(memory.content) + 4
    if (used + cost > INJECT_TOKEN_BUDGET && picked.length > 0) {
      break
    }
    picked.push(memory)
    used += cost
  }
  return picked
}

/**
 * 组装注入内容：长期画像 + 记忆条目。
 * 返回实际注入的记忆（用于在回复上标记来源）与画像文本。
 */
export const composeSystemPrompt = (
  base: string,
  question: string
): { system: string; injectedIds: string[] } => {
  const memories = selectMemoriesForRequest(question)
  const profile = useMemories.getState().profile.text.trim()
  const blocks: string[] = []
  if (profile) {
    const text =
      profile.length > PROFILE_CHAR_BUDGET ? profile.slice(0, PROFILE_CHAR_BUDGET) : profile
    blocks.push(`以下是关于用户的长期画像（由过往对话逐步归纳，仅供了解背景）：\n${text}`)
  }
  if (memories.length > 0) {
    recordUsage(memories.map((memory) => memory.id))
    const lines = memories.map((memory) => `- ${memory.content}`).join('\n')
    blocks.push(`以下是关于用户的长期记忆（本地记录，仅供参考）：\n${lines}`)
  }
  if (blocks.length === 0) {
    return { system: base, injectedIds: [] }
  }
  return {
    system: `${base}\n\n${blocks.join('\n\n')}\n\n以上记忆与画像只作背景参考；与用户本轮表述冲突时，一律以用户本轮表述为准，不要主动提起。`,
    injectedIds: memories.map((memory) => memory.id),
  }
}

/** 供界面「本次参考了哪些记忆」使用 */
export const getMemoriesByIds = (ids: string[]): Memory[] => {
  const { memories } = useMemories.getState()
  const wanted = new Set(ids)
  return memories.filter((memory) => wanted.has(memory.id))
}

// ---------- 自动整理 ----------

/** 记忆管家提示词：输出严格的指令块 + 更新后的画像 */
export const EXTRACTION_PROMPT = [
  '你是记忆管家。根据「新增对话」更新关于用户的长期记忆。',
  '',
  '只记值得长期记住的信息：身份背景、长期项目、稳定偏好、明确表达的好恶、重要约定、长期目标。',
  '不要记：一次性内容、闲聊寒暄、当轮临时细节、助手自己说的话、随时能从对话看出来的事。',
  '每条一句话、以第三人称陈述用户，控制在 40 字以内。',
  '',
  '输出格式（严格遵守，不要任何解释或多余文字）：',
  '<add evidence="触发这句话的用户原话摘录，不超过 30 字">一条新记忆</add>',
  '<update id="现有记忆的 id" evidence="摘录">改写后的完整内容</update>',
  '<remove id="现有记忆的 id"/>',
  '<profile>更新后的完整画像</profile>',
  '',
  '规则：',
  '- 新信息与现有记忆冲突时，用 <update> 改写那条，不要新增重复条目；',
  '- 语义重复但措辞不同，视为重复：用 <update> 合并，或什么都不做；',
  '- 现有记忆已经准确覆盖的内容不要再 <add>；',
  '- 没有值得记的内容就只输出 <profile>，profile 与原来完全相同时原样输出；',
  '- <profile> 是对用户的整体画像（身份、专业或职业、长期项目、稳定偏好、沟通习惯、正在推进的事），',
  '  保留旧画像里没有被推翻的内容；不要写成对话摘要，不要提及某次具体聊天，总长度不超过 400 字。',
].join('\n')

export type MemoryCommand =
  | { type: 'add'; content: string; evidence?: string }
  | { type: 'update'; id: string; content: string; evidence?: string }
  | { type: 'remove'; id: string }

const decodeEntities = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')

const attr = (tag: string, name: string): string | undefined => {
  const match = new RegExp(`${name}="([^"]*)"`).exec(tag)
  return match?.[1] ? decodeEntities(match[1]).trim() : undefined
}

/**
 * 解析模型输出：<add> / <update> / <remove> / <profile>。
 * 三种指令都允许自闭合写法，属性值里不含引号。
 */
export const parseMemoryOutput = (
  output: string
): { commands: MemoryCommand[]; profile: string | null } => {
  const commands: MemoryCommand[] = []
  const pattern =
    /<(add|update|remove)((?:\s+[a-zA-Z]+="[^"]*")*)\s*(?:\/>|>([\s\S]*?)<\/\1>)/g
  for (const match of output.matchAll(pattern)) {
    const verb = match[1]
    const tag = `${verb}${match[2] ?? ''}`
    const body = decodeEntities((match[3] ?? '').replace(/\s+/g, ' ').trim())
    if (verb === 'add') {
      if (body.length >= 4 && body.length <= 160) {
        commands.push({ type: 'add', content: body, evidence: attr(tag, 'evidence') })
      }
    } else if (verb === 'update') {
      const id = attr(tag, 'id')
      if (id && body.length >= 4 && body.length <= 160) {
        commands.push({ type: 'update', id, content: body, evidence: attr(tag, 'evidence') })
      }
    } else {
      const id = attr(tag, 'id')
      if (id) {
        commands.push({ type: 'remove', id })
      }
    }
  }
  const profileMatch = /<profile>([\s\S]*?)<\/profile>/.exec(output)
  const raw = profileMatch?.[1]?.trim()
  const profile = raw ? raw.replace(/\s*\n\s*/g, '\n').slice(0, 1200) : null
  return { commands, profile }
}

/** 组装提取用的对话记录：只取文字，最多 12 条消息、约 6000 字 */
export const buildTranscript = (session: {
  messages: { role: string; content?: string; blocks?: { type: string; text?: string }[] }[]
}): string => {
  const lines: string[] = []
  for (const message of session.messages.slice(-12)) {
    if (message.role === 'user') {
      lines.push(`用户：${message.content ?? ''}`)
    } else if (message.role === 'assistant') {
      const text = (message.blocks ?? [])
        .filter((block) => block.type === 'text' && block.text)
        .map((block) => block.text)
        .join('')
      lines.push(`助手：${text}`)
    }
  }
  const transcript = lines.filter((line) => line.trim().length > 2).join('\n')
  return transcript.length > 6000 ? transcript.slice(-6000) : transcript
}

export type ExtractionResult = {
  added: number
  updated: number
  removed: number
  /** 本次新写入或改写的条目 id（界面「已记住 N 条」用） */
  ids: string[]
  profileUpdated: boolean
  /** 超出上限时合并/淘汰掉的条数 */
  consolidated: number
}

/** 记忆条数上限：超过就先让模型合并去重，再不行淘汰最久没用的「自动」记忆 */
export const MEMORY_LIMIT = 150

/** 合并请求的目标条数 */
const CONSOLIDATE_TARGET = 100

const CONSOLIDATION_PROMPT = [
  '你是记忆管家。下面关于用户的长期记忆太多了，请合并重复与高度重叠的内容。',
  '',
  '输出格式（严格遵守，不要任何解释）：',
  '<update id="要保留的那条 id">合并后的完整内容</update>',
  '<remove id="要删掉的 id"/>',
  '没有需要合并的就什么都不输出。',
  '',
  '规则：',
  '- 同一主题的多条合成一条，保留信息量最大的写法，不要丢掉任何独有信息；',
  '- 删掉已经过期、被后来的事实推翻、或没有长期价值的条目；',
  '- 不要新增条目，不要输出 <add>；',
  '- 涉及用户身份、专业/职业、长期项目、明确偏好这几类核心信息的条目，除非被推翻否则保留。',
].join('\n')

/**
 * 条数超限时的处理：先让模型合并去重；合并完还超，就淘汰最不常用的「自动」记忆。
 * 手动添加的条目永远不会被自动删除。返回被合并/淘汰掉的条数。
 */
const editableAutoMemory = (snapshot: Map<string, Memory>, id: string) => {
  const old = snapshot.get(id)
  const current = useMemories.getState().memories.find((item) => item.id === id)
  return old?.source === 'auto' && current?.source === 'auto' &&
    current.updatedAt === old.updatedAt && current.content === old.content ? current : undefined
}

const enforceMemoryLimit = async (
  call: (system: string, user: string, signal: AbortSignal) => Promise<string>,
  signal: AbortSignal
): Promise<number> => {
  const over = () => useMemories.getState().memories.length - MEMORY_LIMIT
  if (over() <= 0) {
    return 0
  }
  let changed = 0
  const before = useMemories.getState().memories.filter((item) => item.source === 'auto')
  if (before.length === 0) { return 0 }
  const listing = before.map((memory) => `id=${memory.id} ${memory.content}`).join('\n')
  try {
    const output = await call(
      CONSOLIDATION_PROMPT,
      `共 ${before.length} 条，请压缩到 ${CONSOLIDATE_TARGET} 条以内：\n${listing}`,
      signal
    )
    if (!signal.aborted) {
      const { commands } = parseMemoryOutput(output)
      const byId = new Map(before.map((memory) => [memory.id, memory]))
      for (const command of commands) {
        if (command.type === 'update') {
          const target = editableAutoMemory(byId, command.id)
          if (!target || normalize(target.content) === normalize(command.content)) {
            continue
          }
          await putMemory({ ...target, content: command.content, updatedAt: Date.now() })
          changed += 1
        } else if (command.type === 'remove') {
          if (editableAutoMemory(byId, command.id)) {
            await removeMemories([command.id])
            changed += 1
          }
        }
      }
    }
  } catch (error) {
    reportError('consolidate memories')(error)
  }
  // 合并后仍超限：淘汰最不常用的自动记忆（手动条目不动）
  const still = useMemories.getState().memories
  const excess = still.length - MEMORY_LIMIT
  if (excess > 0) {
    const victims = still
      .filter((memory) => memory.source === 'auto')
      .sort(
        (a, b) =>
          (a.useCount ?? 0) - (b.useCount ?? 0) || a.updatedAt - b.updatedAt
      )
      .slice(0, excess)
    if (victims.length > 0) {
      await removeMemories(victims.map((memory) => memory.id))
      changed += victims.length
    }
  }
  return changed
}

/**
 * 执行一次记忆整理：输入最近对话 + 现有记忆清单 + 旧画像，
 * 解析模型输出后落到本地。调用方负责提供 call 与中止信号。
 */
export const extractMemories = async (
  session: Parameters<typeof buildTranscript>[0],
  call: (system: string, user: string, signal: AbortSignal) => Promise<string>,
  signal: AbortSignal
): Promise<ExtractionResult> => {
  const result: ExtractionResult = {
    added: 0,
    updated: 0,
    removed: 0,
    ids: [],
    profileUpdated: false,
    consolidated: 0,
  }
  const transcript = buildTranscript(session)
  if (!transcript) {
    return result
  }
  const state = useMemories.getState()
  const existing = state.memories
  const listing =
    existing.length === 0
      ? '（暂无）'
      : existing.map((memory) => `id=${memory.id} ${memory.content}`).join('\n')
  const question = [
    `现有记忆清单：\n${listing}`,
    '',
    `现有画像：\n${state.profile.text.trim() || '（暂无）'}`,
    '',
    `新增对话：\n${transcript}`,
  ].join('\n')
  const output = await call(EXTRACTION_PROMPT, question, signal)
  if (signal.aborted) {
    return result
  }
  const { commands, profile } = parseMemoryOutput(output)
  const byId = new Map(existing.map((memory) => [memory.id, memory]))
  const seen = new Set(existing.map((memory) => normalize(memory.content)))
  for (const command of commands) {
    if (command.type === 'add') {
      const key = normalize(command.content)
      if (seen.has(key) || useMemories.getState().memories.some((item) => normalize(item.content) === key)) {
        continue
      }
      seen.add(key)
      const memory = await addMemory({
        content: command.content,
        source: 'auto',
        evidence: command.evidence,
      })
      result.added += 1
      result.ids.push(memory.id)
    } else if (command.type === 'update') {
      const target = editableAutoMemory(byId, command.id)
      if (!target || normalize(target.content) === normalize(command.content)) {
        continue
      }
      await putMemory({
        ...target,
        content: command.content,
        evidence: command.evidence ?? target.evidence,
        updatedAt: Date.now(),
      })
      result.updated += 1
      result.ids.push(command.id)
    } else {
      if (!editableAutoMemory(byId, command.id)) {
        continue
      }
      await removeMemories([command.id])
      result.removed += 1
    }
  }
  const currentProfile = useMemories.getState().profile.text.trim()
  if (profile && profile !== currentProfile && useMemories.getState().profile === state.profile) {
    await setProfile(profile)
    result.profileUpdated = true
  }
  // 条数超限时合并去重 / 淘汰，失败不影响本次整理结果
  if (useMemories.getState().memories.length > MEMORY_LIMIT) {
    result.consolidated = await enforceMemoryLimit(call, signal)
  }
  return result
}
