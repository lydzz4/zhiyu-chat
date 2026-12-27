import { App as NativeApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { showToast } from '../components/base/toastState.js'
import { closeMemoryDialog, useMemoryDialog } from '../components/memory/memoryDialogState.js'
import { closeSearchPanel, useSearchPanel } from '../components/search/searchPanelState.js'
import { closeSettings, useSettingsDialog } from '../components/settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from '../components/sider/mobileSiderState.js'
import { closeUsageDialog, useUsageDialog } from '../components/usage/usageDialogState.js'
import { translate } from '../i18n/index.js'
import { newChat, useChatStore } from '../services/chat/store.js'

/** 两次返回键的判定窗口（毫秒）：超过就重新提示一次 */
const EXIT_WINDOW = 2000

let exitArmed = false
let exitTimer = 0

/**
 * 返回键逐层回退：弹窗 → 搜索结果 → 侧栏抽屉 → 会话回欢迎页；
 * 已经在欢迎页时连按两次才退出，避免一下就把应用关掉。
 */
const handleBack = (): void => {
  if (useSettingsDialog.getState().open) {
    closeSettings()
    return
  }
  if (useMemoryDialog.getState().open) {
    closeMemoryDialog()
    return
  }
  if (useUsageDialog.getState().open) {
    closeUsageDialog()
    return
  }
  if (useSearchPanel.getState().entry !== null) {
    closeSearchPanel()
    return
  }
  if (useMobileSider.getState().open) {
    closeMobileSider()
    return
  }
  if (useChatStore.getState().activeId !== null) {
    newChat()
    return
  }
  if (exitArmed) {
    window.clearTimeout(exitTimer)
    exitArmed = false
    void NativeApp.exitApp()
    return
  }
  exitArmed = true
  showToast(translate('androidBackExitHint'))
  exitTimer = window.setTimeout(() => {
    exitArmed = false
  }, EXIT_WINDOW)
}

/**
 * 安卓壳接管返回键：注册监听后 Capacitor 不再自行退出应用，是否退出由 handleBack 决定。
 * 网页环境不做任何事，返回 undefined。
 */
export const initNativeShell = (): (() => void) | undefined => {
  if (!Capacitor.isNativePlatform()) {
    return undefined
  }
  const listener = NativeApp.addListener('backButton', handleBack)
  return () => {
    void listener.then((handle) => handle.remove())
  }
}
