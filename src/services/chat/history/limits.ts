import { fail } from './errors.js'

// Apply the same limits before expanding a ZIP and before creating one.
const MiB = 1024 * 1024
export const checkArchiveBudget = (path: string, size: number, total: number) => {
  const limit = path.endsWith('.json') ? 32 * MiB : 256 * MiB
  if (size > limit || total > 1024 * MiB) {
    fail('backupSizeLimit')
  }
}
