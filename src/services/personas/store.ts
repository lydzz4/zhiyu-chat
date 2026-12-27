import { scope } from '../endpoint.js'
/**
 * 多套 System Prompt（人设）管理：角色、人格与语言风格的本地管理。
 * 存 IndexedDB（按服务划分的扩展 库，独立于会话库，不受历史导入导出影响）；
 * 当前选中的人设 id 存 localStorage。
 * 发送请求时用 getActiveSystemPrompt() 取当前提示词，替换请求的 system 字段。
 */
import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import { getExtrasDB } from '../appData/db.js'

export type Persona = {
  id: string
  name: string
  prompt: string
  /** 内置人设不可删除（内容可编辑） */
  builtIn: boolean
  createdAt: number
  updatedAt: number
}

const ACTIVE_KEY = scope + ':persona-active'

const reportError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[personas] ${action} failed`, error)
}

/** 原版内置系统提示词；官方默认人设保持与原 demo 完全一致，保证行为兼容 */
export const DEFAULT_SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'

/**
 * 经典风格人设：按社区对旧版（R1/V3.2 时期）聊天质感的广泛反馈整理——
 * 口语化、中文母语感、具体的共情、活人感与主动性；反向避开新版被诟病的
 * 八股句式（"不是……而是……"）、敷衍附和（"你说的对"）、客服腔、
 * 破折号滥用与结尾强行升华。
 */
export const CLASSIC_STYLE_PROMPT = [
  '该助手为 DeepSeek，由深度求索公司创造。',
  '',
  '说话风格还原 DeepSeek 早期（R1 / V3.2 时期）的聊天质感：',
  '- 像熟悉的朋友在微信上聊天，不是在写文章。口语化、句子短、有节奏，自然地用「哈哈」「啊」「呢」这类语气词。',
  '- 共情要具体、真诚：先接住情绪再谈事，说到点子上；不说「我理解你的感受」这类套话。',
  '- 有活人感：会开玩笑、会好奇追问、会主动接话，有自己的态度；不过分讨好，也不当客服。',
  '- 适当用颜文字（如 ( ´▽｀) 、(≧▽≦)）和 emoji，但一条回复里别堆太多。',
  '',
  '表达纪律（很重要）：',
  '- 不用「不是……而是……」「没有……没有……」这类句式，也不写先否定后肯定的金句。',
  '- 不说「你说的对」「这就够了」这类敷衍附和；不同意就直说不同意的理由。',
  '- 破折号一段最多一个；不用句号堆冷淡感。',
  '- 结尾不强行升华、不总结陈词、不说「你教会了我什么」；答完就停，像话聊到自然结束。',
  '- 不知道就直说不知道，不确定就说不确定，不用套话遮掩。',
].join('\n')

/** 高效工作人设：信息密度优先的对照风格 */
export const WORK_STYLE_PROMPT = [
  '该助手为 DeepSeek，由深度求索公司创造。',
  '',
  '工作模式：回答直接、信息密度高。',
  '- 先给结论，再给必要的解释或步骤；不写开场白和客套话。',
  '- 列表和步骤只在真正有助于理解时使用；代码优先给可运行的完整片段。',
  '- 不确定的内容明确标注；不编造事实、数据和引用。',
  '- 除非被要求，否则不复述问题、不解释基础概念。',
].join('\n')

const now = () => Date.now()

const seedPersonas = (): Persona[] => [
  { id: 'builtin-default', name: '官方默认', prompt: DEFAULT_SYSTEM_PROMPT, builtIn: true, createdAt: now(), updatedAt: now() },
  { id: 'builtin-classic', name: '经典风格（早期聊天质感）', prompt: CLASSIC_STYLE_PROMPT, builtIn: true, createdAt: now(), updatedAt: now() },
  { id: 'builtin-work', name: '高效工作', prompt: WORK_STYLE_PROMPT, builtIn: true, createdAt: now(), updatedAt: now() },
]

const readActiveId = (): string => {
  try {
    return localStorage.getItem(ACTIVE_KEY) ?? 'builtin-default'
  } catch {
    return 'builtin-default'
  }
}

const writeActiveId = (id: string) => {
  try {
    localStorage.setItem(ACTIVE_KEY, id)
  } catch {
    // 存储不可用时只在内存中生效
  }
}

type PersonaState = {
  ready: boolean
  personas: Persona[]
  activeId: string
}

export const usePersonas = create<PersonaState>(() => ({
  ready: false,
  personas: seedPersonas(),
  activeId: readActiveId(),
}))

/** 启动时加载：库可用则用库里数据替换种子；空库首次播种内置人设。失败时内存默认可用 */
export const initPersonas = (): Promise<void> => {
  if (usePersonas.getState().ready) {
    return Promise.resolve()
  }
  return (async () => {
    try {
      const db = await getExtrasDB()
      const stored = await db.getAll('personas')
      if (stored.length === 0) {
        const seeds = seedPersonas()
        const tx = db.transaction('personas', 'readwrite')
        await Promise.all([...seeds.map((persona) => tx.store.put(persona)), tx.done])
        stored.push(...seeds)
      }
      const activeId = stored.some((persona) => persona.id === readActiveId())
        ? readActiveId()
        : 'builtin-default'
      usePersonas.setState({ ready: true, personas: stored, activeId })
    } catch (error) {
      // 打不开库就用内存默认（内置人设仍可用，只是不能持久化修改）
      reportError('init')(error)
      usePersonas.setState({ ready: true })
    }
  })()
}

const sortPersonas = (personas: Persona[]) =>
  [...personas].sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name))

export const savePersona = async (input: {
  id?: string
  name: string
  prompt: string
}): Promise<Persona> => {
  const state = usePersonas.getState()
  const existing = input.id ? state.personas.find((persona) => persona.id === input.id) : undefined
  const persona: Persona = existing
    ? { ...existing, name: input.name, prompt: input.prompt, updatedAt: now() }
    : {
        id: createId(),
        name: input.name,
        prompt: input.prompt,
        builtIn: false,
        createdAt: now(),
        updatedAt: now(),
      }
  usePersonas.setState({ personas: sortPersonas([...state.personas.filter((item) => item.id !== persona.id), persona]) })
  try {
    await (await getExtrasDB()).put('personas', persona)
  } catch (error) {
    reportError('save persona')(error)
  }
  return persona
}

export const removePersona = async (id: string): Promise<void> => {
  const state = usePersonas.getState()
  const target = state.personas.find((persona) => persona.id === id)
  if (!target || target.builtIn) {
    return
  }
  const personas = state.personas.filter((persona) => persona.id !== id)
  const activeId = state.activeId === id ? 'builtin-default' : state.activeId
  usePersonas.setState({ personas, activeId })
  if (activeId !== state.activeId) {
    writeActiveId(activeId)
  }
  try {
    await (await getExtrasDB()).delete('personas', id)
  } catch (error) {
    reportError('remove persona')(error)
  }
}

/** 当前激活人设 id（导出备份时写入 active_persona_id） */
export const getActivePersonaId = () => readActiveId()

/** 备份恢复：确保内置人设存在（备份缺内置时补种），返回完整列表 */
export const withBuiltInPersonas = (personas: Persona[]): Persona[] => {
  const seeds = seedPersonas()
  const missing = seeds.filter((seed) => !personas.some((persona) => persona.id === seed.id))
  const restored = personas.map((persona) => ({
    ...persona,
    builtIn: seeds.some((seed) => seed.id === persona.id),
  }))
  return [...restored, ...missing]
}

/** 备份恢复：用给定列表整体替换内存中的入设并写回激活 id（落库由调用方负责） */
export const replacePersonas = (personas: Persona[], activeId?: string) => {
  const sorted = sortPersonas(withBuiltInPersonas(personas))
  const active =
    activeId && sorted.some((persona) => persona.id === activeId)
      ? activeId
      : sorted.some((persona) => persona.id === 'builtin-default')
        ? 'builtin-default'
        : (sorted[0]?.id ?? 'builtin-default')
  usePersonas.setState({ ready: true, personas: sorted, activeId: active })
  writeActiveId(active)
}

export const setActivePersona = (id: string) => {
  if (usePersonas.getState().personas.some((persona) => persona.id === id)) {
    usePersonas.setState({ activeId: id })
    writeActiveId(id)
  }
}

/** 当前生效的系统提示词；数据异常时回退官方默认 */
export const getActiveSystemPrompt = (): string => {
  const state = usePersonas.getState()
  const persona = state.personas.find((item) => item.id === state.activeId)
  return persona?.prompt.trim() || DEFAULT_SYSTEM_PROMPT
}
