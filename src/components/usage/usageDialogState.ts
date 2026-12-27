import { create } from 'zustand'

/** 用量统计弹窗：侧边栏底部「用量」按钮打开 */
export const useUsageDialog = create(() => ({
  open: false,
}))

export const openUsageDialog = () => useUsageDialog.setState({ open: true })

export const closeUsageDialog = () => useUsageDialog.setState({ open: false })
