/** 来自服务端或归档的链接会渲染成 href 或交给 window.open，只接受 HTTP / HTTPS。 */
export const isWebUrl = (value: string) => {
  try {
    if (!/^https?:\/\/[^\s\\]+$/i.test(value)) {
      return false
    }
    const parsed = new URL(value)
    return !parsed.username && !parsed.password
  } catch {
    return false
  }
}
