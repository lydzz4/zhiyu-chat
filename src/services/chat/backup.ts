import { formatDate } from '../../utils/format.js'
import { getExtrasDB } from '../appData/db.js'
import { replaceMemories, replaceProfile } from '../memory/store.js'
import { getActivePersonaId, replacePersonas, withBuiltInPersonas } from '../personas/store.js'
import * as db from './db.js'
import type { ImportProgressCallback } from './history/importArchive.js'
import { replaceHistory, useChatStore } from './store.js'
import type { Session } from './types.js'
import { BackupError } from './history/errors.js'
import { EXTRAS_FORMAT_VERSION, type ExtrasFile } from './history/format.js'

export { inspectArchive, type BackupSummary } from './history/importArchive.js'

// 导入、导出与全部删除串行处理，避免读取归档时数据被清空或两个替换事务交错。
let backupQueue: Promise<unknown> = Promise.resolve()

const enqueueBackup = <T>(run: () => Promise<T>): Promise<T> => {
  const task = backupQueue.then(run)
  backupQueue = task.catch(() => {})
  return task
}

const backupFileName = (date: Date) => `deepseek_data-${formatDate(date)}.zip`

/**
 * 导出完整备份：会话与图片之外，附带长期记忆与人设（app_extras.json，自描述版本）。
 * 记忆与人设从 extras 库直接读取；读取失败时中止导出并明确报错，绝不生成缺数据的备份。
 * 只读操作，不修改或清空原有数据。
 */
export const exportHistory = (): Promise<{ name: string; blob: Blob }> =>
  enqueueBackup(async () => {
    const { sessions, sessionCache } = useChatStore.getState()
    async function* readSessions(): AsyncGenerator<Session> {
      for (const summary of sessions) {
        const session = Object.hasOwn(sessionCache, summary.id)
          ? sessionCache[summary.id]
          : await db.loadSession(summary.id)
        if (!session) {
          throw new Error(`History session disappeared during export: ${summary.id}`)
        }
        // 详情读取期间可能重命名，归档标题与开始时的列表保持一致。
        yield { ...session, ...summary }
      }
    }
    let extras: ExtrasFile
    try {
      const extrasDb = await getExtrasDB()
      const [memories, personas, profile] = await Promise.all([
        extrasDb.getAll('memories'),
        extrasDb.getAll('personas'),
        extrasDb.get('profile', 'profile'),
      ])
      extras = {
        version: EXTRAS_FORMAT_VERSION,
        memories,
        personas,
        active_persona_id: getActivePersonaId(),
        profile: profile ?? null,
      }
    } catch {
      throw new BackupError('backupExtrasLoadFailed')
    }
    const { exportArchive } = await import('./history/exportArchive.js')
    const now = new Date()
    const blob = await exportArchive(readSessions(), extras)
    return { name: backupFileName(now), blob }
  })

export type ImportResult =
  | { sessions: number; memories: number; personas: number }
  | { sessions: number; memories: null; personas: null }

/**
 * 恢复记忆与人设：单事务整体替换（clear + put），内置人设缺失时补种；
 * 成功后同步内存状态与激活人设。失败时抛出——历史对话已恢复，
 * 重新导入同一备份文件即可补齐记忆与人设。
 */
const applyExtras = async (extras: ExtrasFile): Promise<void> => {
  let extrasDb
  try {
    extrasDb = await getExtrasDB()
  } catch {
    throw new BackupError('backupExtrasRestoreFailed')
  }
  try {
    const tx = extrasDb.transaction(['memories', 'personas', 'profile'], 'readwrite')
    const memories = tx.objectStore('memories')
    const personas = tx.objectStore('personas')
    const profileStore = tx.objectStore('profile')
    await Promise.all([
      memories.clear(),
      ...extras.memories.map((memory) => memories.put(memory)),
      personas.clear(),
      ...withBuiltInPersonas(extras.personas).map((persona) => personas.put(persona)),
      profileStore.clear(),
      extras.profile ? profileStore.put(extras.profile, 'profile') : Promise.resolve(),
      tx.done,
    ])
  } catch {
    throw new BackupError('backupExtrasRestoreFailed')
  }
  replaceMemories(extras.memories)
  replaceProfile(extras.profile ?? null)
  replacePersonas(extras.personas, extras.active_persona_id ?? undefined)
}

/**
 * 导入 = 恢复：先按既有机制原子替换全部会话与附件（旧版本 ZIP 仅恢复会话），
 * 归档携带 extras 时再整体替换记忆与人设。API Key 等敏感信息不在备份内，恢复流程不触碰。
 * onProgress 由上游导入器提供（processed / total 条目数），仅在解析阶段回调。
 */
export const importHistory = (
  file: File,
  onProgress?: ImportProgressCallback
): Promise<ImportResult> =>
  enqueueBackup(async () => {
    const { checkArchiveFormat, importArchive } = await import('./history/importArchive.js')
    await checkArchiveFormat(file)
    let extras: ExtrasFile | undefined
    const sessions = await replaceHistory(async () => {
      extras = await importArchive(file, onProgress)
    })
    if (extras) {
      await applyExtras(extras)
      return {
        sessions,
        memories: extras.memories.length,
        personas: extras.personas.length,
      }
    }
    return { sessions, memories: null, personas: null }
  })

/** 确认删除后调用：以空历史原子替换全部本地会话与附件，保留 API Key 和其他设置。 */
export const clearHistory = (): Promise<void> =>
  enqueueBackup(async () => {
    await replaceHistory(async () => {})
  })
