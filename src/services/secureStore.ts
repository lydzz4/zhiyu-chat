import { scope } from './endpoint.js'
/**
 * 敏感值（API Key）的本地安全存储。
 *
 * 方案：IndexedDB 中保存一条不可导出（non-extractable）的 AES-256-GCM 主密钥（CryptoKey
 * 对象经结构化克隆直接落库，密钥材料不暴露给页面脚本，也无法随数据导出），
 * 敏感值用该密钥加密后存入同一个库。localStorage 里不再出现明文。
 *
 * crypto.subtle 或 IndexedDB 不可用（个别 file:// / 隐私模式环境）时仅在内存中使用——可用性优先，界面上会提示存储方式。
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

interface SecretsDB extends DBSchema {
  /** 加密后的敏感值：{ iv, data } 均为 base64 */
  secrets: { key: string; value: { iv: string; data: string } }
  /** 主密钥；CryptoKey 经结构化克隆存储 */
  keys: { key: string; value: CryptoKey }
}

const DB_NAME = scope + ':secrets'
const MASTER_KEY_ID = 'master'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const toBase64 = (bytes: Uint8Array) => {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

let dbPromise: Promise<IDBPDatabase<SecretsDB>> | null = null
/** 测试钩子：跳过加密路径，验证回退行为 */
let forceFallback = false

const getDB = () =>
  (dbPromise ??= openDB<SecretsDB>(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('secrets')) {
        db.createObjectStore('secrets')
      }
      if (!db.objectStoreNames.contains('keys')) {
        db.createObjectStore('keys')
      }
    },
  }).catch((error: unknown) => {
    dbPromise = null
    throw error
  }))

const getMasterKey = async (): Promise<CryptoKey> => {
  const db = await getDB()
  const existing = await db.get('keys', MASTER_KEY_ID)
  if (existing) {
    return existing
  }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
  // Two new tabs may generate keys concurrently. Recheck under one write transaction.
  const tx = db.transaction('keys', 'readwrite')
  const winner = await tx.store.get(MASTER_KEY_ID)
  if (!winner) {
    await tx.store.add(key, MASTER_KEY_ID)
  }
  await tx.done
  return winner ?? key
}

/** 加密存储是否可用；不可用时仅在内存中使用 */
export const secureStorageAvailable = async (): Promise<boolean> => {
  if (forceFallback || typeof crypto === 'undefined' || !crypto.subtle) {
    return false
  }
  try {
    await getMasterKey()
    return true
  } catch {
    return false
  }
}

export const secureSet = async (name: string, value: string): Promise<boolean> => {
  if (!(await secureStorageAvailable())) {
    return false
  }
  const key = await getMasterKey()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(value)
  )
  await (await getDB()).put('secrets', { iv: toBase64(iv), data: toBase64(new Uint8Array(encrypted)) }, name)
  return true
}

export const secureGet = async (name: string): Promise<string | null> => {
  if (!(await secureStorageAvailable())) {
    return null
  }
  const stored = await (await getDB()).get('secrets', name)
  if (!stored) {
    return null
  }
  const key = await getMasterKey()
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(stored.iv) },
    key,
    fromBase64(stored.data)
  )
  return decoder.decode(decrypted)
}

export const secureDelete = async (name: string): Promise<void> => {
  await (await getDB()).delete('secrets', name)
}

/** 仅用于测试：强制走回退路径 */
export const setForceFallback = (value: boolean) => {
  forceFallback = value
}
