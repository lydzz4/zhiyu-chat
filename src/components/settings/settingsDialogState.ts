import { create } from 'zustand'
import { hydrateApiKey, useSettings } from '../../services/settings.js'

/** 设置弹窗的分组：通用设置 / 人格与风格 / 模型与接口 / 数据管理 */
export type SettingsSection = 'general' | 'persona' | 'model' | 'data'

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  section: 'general' as SettingsSection,
}))

export const openSettings = (section: SettingsSection) =>
  useSettingsDialog.setState({ open: true, section })

export const closeSettings = () => useSettingsDialog.setState({ open: false })

/** 没有 API Key 时打开设置并选中 API Key 所在的「数据管理」，返回是否已有 Key；先等待加密存储的水合完成 */
export const ensureApiKey = async (): Promise<boolean> => {
  await hydrateApiKey()
  if (useSettings.getState().apiKey) {
    return true
  }
  openSettings('data')
  return false
}
