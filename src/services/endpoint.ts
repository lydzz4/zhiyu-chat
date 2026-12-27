// A page uses one endpoint for its entire lifetime. Switching reloads the app,
// so existing connections, pending requests and stores never change destination.
const selectionKey = 'zhiyu-open-v2:service'

export const validApiOrigin = (text: string) => {
  if (text.length > 1024 || !/^https?:\/\/[^\s\\?#]+$/i.test(text)) {
    return false
  }
  try {
    const url = new URL(text)
    if (Array.from(text).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127) || /%0[ad]/i.test(text)) {
      return false
    }
    return !url.username && !url.password &&
      (url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  } catch {
    return false
  }
}

export const normalizeApiOrigin = (text: string) => {
  const value = text.trim()
  if (!validApiOrigin(value)) {
    return ''
  }
  const href = new URL(value).href.replace(/\/+$/, '')
  return href === __API_ORIGIN__ ? '' : href
}

const initialOrigin = () => {
  try {
    return normalizeApiOrigin(localStorage.getItem(selectionKey) ?? '')
  } catch {
    return ''
  }
}
export const customOrigin = initialOrigin()
export const endpoint = customOrigin || __API_ORIGIN__
export const scope = 'zhiyu-open-v2:' + encodeURIComponent(endpoint)

export const switchEndpoint = (text: string): boolean => {
  if (text.trim() && !validApiOrigin(text.trim())) {
    return false
  }
  const next = normalizeApiOrigin(text)
  if (next === customOrigin) {
    return true
  }
  try {
    localStorage.setItem(selectionKey, next)
    if (localStorage.getItem(selectionKey) !== next) {
      return false
    }
  } catch {
    return false
  }
  window.location.reload()
  return true
}
