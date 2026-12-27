import { scope } from '../endpoint.js'
/**
 * 应用级数据（人设、记忆等）共用的 IndexedDB 库：按服务划分的扩展。
 * 与会话库分开：不受历史导入导出、删除所有对话影响。
 * 各存储的读写分散在 services/personas、services/memory 中。
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Persona } from '../personas/store.js'
import type { Memory, MemoryProfile } from '../memory/store.js'

interface ExtrasDB extends DBSchema {
  personas: { key: string; value: Persona }
  memories: { key: string; value: Memory }
  /** 关于用户的长期画像（单条，key 固定 'profile'） */
  profile: { key: string; value: MemoryProfile }
  /** 每日×模型的用量累计行，key 为 `${date}|${model}` */
  usage: { key: string; value: UsageRow }
  /** 自定义壁纸图片原件，key 固定 'custom' */
  backgrounds: { key: string; value: Blob }
}

export type UsageRow = {
  date: string
  model: string
  inputTokens: number
  cacheWriteTokens: number
  cacheReadTokens: number
  outputTokens: number
  requests: number
}

/** 存储结构版本：新增存储时递增并在 upgrade 里补建缺失的存储 */
const EXTRAS_VERSION = 5

let dbPromise: Promise<IDBPDatabase<ExtrasDB>> | null = null

export const getExtrasDB = () =>
  (dbPromise ??= openDB<ExtrasDB>(scope + ':extras', EXTRAS_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('personas')) {
        db.createObjectStore('personas', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('memories')) {
        db.createObjectStore('memories', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('profile')) {
        db.createObjectStore('profile')
      }
      if (!db.objectStoreNames.contains('usage')) {
        db.createObjectStore('usage')
      }
      if (!db.objectStoreNames.contains('backgrounds')) {
        db.createObjectStore('backgrounds')
      }
    },
  }).catch((error: unknown) => {
    dbPromise = null
    throw error
  }))
