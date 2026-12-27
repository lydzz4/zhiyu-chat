import { create } from 'zustand'

/** 记忆管理弹窗：侧边栏底部「记忆」按钮打开 */
export const useMemoryDialog = create(() => ({
  open: false,
}))

export const openMemoryDialog = () => useMemoryDialog.setState({ open: true })

export const closeMemoryDialog = () => useMemoryDialog.setState({ open: false })
