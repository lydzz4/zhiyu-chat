import { scope, customOrigin } from './endpoint.js'
import { create } from 'zustand'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'
import { secureDelete, secureGet, secureSet } from './secureStore.js'
import type { ModelPrice } from './usage/store.js'
import { DEFAULT_PRICES } from './usage/store.js'
import type { CompressionConfig } from './chat/compress.js'
import { DEFAULT_COMPRESSION, MAX_TRIGGER_PERCENT, MIN_TRIGGER_PERCENT } from './chat/compress.js'
import { isBackgroundKey, type BackgroundKey } from './background/store.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** 模型采样参数；null 表示不发送该字段、使用服务端默认值 */
export type ModelParams = {
  temperature: number | null
  top_p: number | null
  max_tokens: number | null
}

const DEFAULT_MODEL_PARAMS: ModelParams = { temperature: null, top_p: null, max_tokens: null }

const isModelParams = (value: unknown): value is ModelParams =>
  typeof value === 'object' &&
  value !== null &&
  ['temperature', 'top_p', 'max_tokens'].every(
    (key) =>
      (value as Record<string, unknown>)[key] === null ||
      typeof (value as Record<string, unknown>)[key] === 'number'
  )

/**
 * 本机设置，存 localStorage：语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态、
 * API 地址、模型与采样参数。
 * API Key 不在这里持久化：优先保存到 secureStore（IndexedDB + 不可导出密钥加密）。
 */
type Settings = {
  apiKey: string | null
  /** API Key 是否已加密保存；false 表示当前环境仅在内存中使用 */
  apiKeyEncrypted: boolean
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  thinking: boolean
  search: boolean
  siderCollapsed: boolean
  /** 自定义 API 地址（http/https）；空串表示使用内置默认地址 */
  apiOrigin: string
  /** 模型名；官方为 deepseek-flash / deepseek-v4-pro，自定义接口可任意 */
  model: string
  modelParams: ModelParams
  /** 费用估算单价（元/百万 token），按模型名；未配置的用内置默认 */
  modelPricing: Record<string, ModelPrice>
  /** 上下文压缩配置 */
  compression: CompressionConfig
  /** 模型上下文窗口大小（token），用于计算输入框旁的「上下文剩余量」 */
  contextWindowTokens: number
  /** 每次请求最多带多少上下文（token）；0 = 不限，只受窗口和压缩阈值约束 */
  contextBudgetTokens: number
  /** 欢迎页背景风格 */
  background: BackgroundKey
  /** 记忆：每轮对话结束后自动整理（ChatGPT 式） */
  memoryAuto: boolean
  /** 记忆：整理时用的模型名；空串表示跟随当前聊天模型 */
  memoryModel: string
  /** 记忆：整理时读取最近几轮对话 */
  memoryRounds: number
}

const KEYS = {
  locale: 'zhiyu-open:locale',
  location: scope + ':location',
  themePreference: 'zhiyu-open:theme-preference',
  ttsVoice: scope + ':tts-voice',
  thinking: scope + ':thinking',
  search: scope + ':search',
  siderCollapsed: 'zhiyu-open:sider-collapsed',
  model: scope + ':model',
  modelParams: scope + ':model-params',
  modelPricing: scope + ':model-pricing',
  compression: scope + ':compression',
  contextWindowTokens: scope + ':context-window',
  contextBudget: scope + ':context-budget',
  background: scope + ':background',
  memoryAuto: scope + ':memory-auto',
  memoryModel: scope + ':memory-model',
  memoryRounds: scope + ':memory-rounds',
} as const

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

const initialModel = (): string => read(KEYS.model)?.trim() || 'deepseek-flash'

const initialModelParams = (): ModelParams => {
  try {
    const saved: unknown = JSON.parse(read(KEYS.modelParams) ?? 'null')
    if (isModelParams(saved)) {
      return { ...DEFAULT_MODEL_PARAMS, ...saved }
    }
  } catch {
    // 损坏的配置忽略，用默认值
  }
  return { ...DEFAULT_MODEL_PARAMS }
}

const isModelPrice = (value: unknown): value is ModelPrice => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const record = value as Record<string, unknown>
  return ['input', 'cacheWrite', 'cacheRead', 'output'].every((key) => {
    const num = record[key]
    return typeof num === 'number' && Number.isFinite(num) && num >= 0
  })
}

const initialModelPricing = (): Record<string, ModelPrice> => {
  try {
    const saved: unknown = JSON.parse(read(KEYS.modelPricing) ?? 'null')
    if (typeof saved === 'object' && saved !== null) {
      const prices: Record<string, ModelPrice> = { ...DEFAULT_PRICES }
      for (const [model, price] of Object.entries(saved as Record<string, unknown>)) {
        if (isModelPrice(price)) {
          prices[model] = price
        }
      }
      return prices
    }
  } catch {
    // 损坏的配置忽略，用默认值
  }
  return { ...DEFAULT_PRICES }
}

const initialCompression = (): CompressionConfig => {
  try {
    const saved: unknown = JSON.parse(read(KEYS.compression) ?? 'null')
    if (typeof saved === 'object' && saved !== null) {
      const record = saved as Record<string, unknown>
      // 0.9.13 及以前存的是 token 阈值（thresholdTokens，默认 50000），没有百分比；
      // 那时相当于「窗口的 5%」，与现在要的 75% 完全不同口径，旧值一律换成新默认。
      const percent =
        typeof record.triggerPercent === 'number' &&
        record.triggerPercent >= MIN_TRIGGER_PERCENT &&
        record.triggerPercent <= MAX_TRIGGER_PERCENT
          ? Math.round(record.triggerPercent)
          : DEFAULT_COMPRESSION.triggerPercent
      return {
        enabled: typeof record.enabled === 'boolean' ? record.enabled : DEFAULT_COMPRESSION.enabled,
        triggerPercent: percent,
        keepRecentRounds:
          typeof record.keepRecentRounds === 'number' &&
          record.keepRecentRounds >= 1 &&
          record.keepRecentRounds <= 50
            ? record.keepRecentRounds
            : DEFAULT_COMPRESSION.keepRecentRounds,
      }
    }
  } catch {
    // 损坏的配置忽略，用默认值
  }
  return { ...DEFAULT_COMPRESSION }
}

/** 上下文窗口默认值：deepseek-flash / v4-pro 的上下文长度都是 1M */
const DEFAULT_CONTEXT_WINDOW = 1_000_000
/** 0.9.0 之前的默认值；存到这个数视为「没自己设过」，跟着新默认走 */
const LEGACY_CONTEXT_WINDOW = 128_000

const initialContextWindow = (): number => {
  const saved = Number(read(KEYS.contextWindowTokens))
  if (!Number.isFinite(saved) || saved < 1000 || saved === LEGACY_CONTEXT_WINDOW) {
    return DEFAULT_CONTEXT_WINDOW
  }
  return saved
}

/** 上下文预算默认 64k：窗口是模型能装多少，预算才是每轮愿意付多少 */
const DEFAULT_CONTEXT_BUDGET = 64_000

const initialContextBudget = (): number => {
  const raw = read(KEYS.contextBudget)
  if (raw === null) {
    return DEFAULT_CONTEXT_BUDGET
  }
  const saved = Number(raw)
  if (!Number.isFinite(saved) || saved < 0 || (saved > 0 && saved < 8000)) {
    return DEFAULT_CONTEXT_BUDGET
  }
  return Math.round(saved)
}

const initialBackground = (): BackgroundKey => {
  const saved = read(KEYS.background)
  // 从未选择过背景 → 素净（0.9.3 起的默认，安静的雾色底）；用户明确选过的任何风格（含极光）都尊重，
  // 否则换默认值会把用户自己的选择改掉
  return isBackgroundKey(saved) ? saved : 'plain'
}

/** 自动整理记忆：默认关闭，由用户在设置里显式打开 */
const initialMemoryAuto = (): boolean => read(KEYS.memoryAuto) === 'true'

const initialMemoryModel = (): string => read(KEYS.memoryModel)?.trim() ?? ''

/** 整理时读取最近几轮：默认 2 轮，限制 1–10 */
const initialMemoryRounds = (): number => {
  const saved = Number(read(KEYS.memoryRounds))
  return Number.isFinite(saved) && saved >= 1 && saved <= 10 ? Math.round(saved) : 2
}

export const useSettings = create<Settings>(() => ({
  apiKey: null,
  apiKeyEncrypted: false,
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  thinking: read(KEYS.thinking) === 'true',
  search: read(KEYS.search) === 'true',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
  apiOrigin: customOrigin,
  model: initialModel(),
  modelParams: initialModelParams(),
  modelPricing: initialModelPricing(),
  compression: initialCompression(),
  contextWindowTokens: initialContextWindow(),
  contextBudgetTokens: initialContextBudget(),
  background: initialBackground(),
  memoryAuto: initialMemoryAuto(),
  memoryModel: initialMemoryModel(),
  memoryRounds: initialMemoryRounds(),
}))

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

const storageKey = () => 'key:' + (useSettings.getState().apiOrigin || __API_ORIGIN__)

// Sibling tabs exchange a revision only, never credentials.
const revisionKey = scope + ':credential-revision'
let revision = read(revisionKey)
let generation = 0
const invalidateCredential = () => {
  generation++
  revision = read(revisionKey)
  useSettings.setState({ apiKey: null, apiKeyEncrypted: false })
}
export const credentialCurrent = (): boolean => {
  if (read(revisionKey) !== revision) {
    invalidateCredential()
    return false
  }
  return true
}
export const credentialGeneration = () => generation
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === null) {
      invalidateCredential()
    } else if (event.key === revisionKey) {
      credentialCurrent()
    }
  })
  window.addEventListener('pageshow', credentialCurrent)
}

export const setApiKey = async (apiKey: string | null) => {
  const key = storageKey()
  const current = ++generation
  const saved = apiKey !== null && await secureSet(key, apiKey).catch(() => false)
  if (!saved) {
    try {
      await secureDelete(key)
    } catch (error) {
      if (apiKey === null) {
        throw error
      }
    }
  }
  if (current === generation && key === storageKey()) {
    const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    write(revisionKey, token)
    revision = read(revisionKey)
    useSettings.setState({ apiKey, apiKeyEncrypted: saved })
  }
}

let apiKeyHydration: Promise<void> | null = null
export const hydrateApiKey = (): Promise<void> =>
  (apiKeyHydration ??= (async () => {
    const key = storageKey()
    const current = generation
    const apiKey = await secureGet(key).catch(() => null)
    if (current === generation && credentialCurrent() && key === storageKey() && apiKey && !useSettings.getState().apiKey) {
      useSettings.setState({ apiKey, apiKeyEncrypted: true })
    }
  })())

export const setModel = (model: string) => {
  const trimmed = model.trim()
  write(KEYS.model, trimmed || null)
  useSettings.setState({ model: trimmed })
}

export const setModelParams = (modelParams: ModelParams) => {
  write(KEYS.modelParams, JSON.stringify(modelParams))
  useSettings.setState({ modelParams })
}

export const setModelPricing = (modelPricing: Record<string, ModelPrice>) => {
  write(KEYS.modelPricing, JSON.stringify(modelPricing))
  useSettings.setState({ modelPricing })
}

export const setCompression = (compression: CompressionConfig) => {
  write(KEYS.compression, JSON.stringify(compression))
  useSettings.setState({ compression })
}

export const setContextWindowTokens = (contextWindowTokens: number) => {
  write(KEYS.contextWindowTokens, String(contextWindowTokens))
  useSettings.setState({ contextWindowTokens })
}

export const setContextBudgetTokens = (contextBudgetTokens: number) => {
  write(KEYS.contextBudget, String(contextBudgetTokens))
  useSettings.setState({ contextBudgetTokens })
}

export const setBackground = (background: BackgroundKey) => {
  write(KEYS.background, background)
  useSettings.setState({ background })
}

export const setMemoryAuto = (memoryAuto: boolean) => {
  write(KEYS.memoryAuto, String(memoryAuto))
  useSettings.setState({ memoryAuto })
}

export const setMemoryModel = (memoryModel: string) => {
  const trimmed = memoryModel.trim()
  write(KEYS.memoryModel, trimmed || null)
  useSettings.setState({ memoryModel: trimmed })
}

export const setMemoryRounds = (memoryRounds: number) => {
  const value = Math.min(10, Math.max(1, Math.round(memoryRounds)))
  write(KEYS.memoryRounds, String(value))
  useSettings.setState({ memoryRounds: value })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}
