/**
 * 快捷入口 → 真实对话的桥：
 * - autoSend=true：写入草稿后直接发送（ensureApiKey 通过后调 sendMessage(null)），
 *   应用随即进入对应的新会话；
 * - autoSend=false：只写草稿并广播聚焦事件（输入框聚焦，用户补充后再发）。
 */
import { setDraftText } from '../../services/chat/drafts.js'
import { sendMessage } from '../../services/chat/store.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'

const FOCUS_EVENT = 'zhiyu-open:quick-start-focus'

export const requestQuickStart = (text: string, autoSend = false): void => {
  setDraftText(null, text)
  if (!autoSend) {
    window.dispatchEvent(new CustomEvent(FOCUS_EVENT))
    return
  }
  void ensureApiKey().then((ok) => {
    if (!ok) {
      return
    }
    setDraftText(null, text)
    // 发送失败（如正在导入历史）时退回输入框，让用户手动发
    if (!sendMessage(null)) {
      window.dispatchEvent(new CustomEvent(FOCUS_EVENT))
    }
  })
}
