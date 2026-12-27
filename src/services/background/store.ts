/**
 * 欢迎页背景：内置风格（极光/星夜/暖阳/森青/素净）+ 自定义图片壁纸。
 * 自定义图片原件存 IndexedDB（按服务划分的扩展 的 backgrounds 存储），
 * 加载后生成 objectURL 供背景层使用；风格 key 存 localStorage（settings）。
 */
import { create } from 'zustand'
import { getExtrasDB } from '../appData/db.js'

export type BackgroundKey =
  | 'aurora'
  | 'night'
  | 'sunset'
  | 'forest'
  | 'plain'
  | 'custom'

export const BACKGROUND_KEYS: BackgroundKey[] = [
  'aurora',
  'night',
  'sunset',
  'forest',
  'plain',
  'custom',
]

export const isBackgroundKey = (value: unknown): value is BackgroundKey =>
  typeof value === 'string' && (BACKGROUND_KEYS as string[]).includes(value)

/** 自定义壁纸的本地 objectURL；null 表示没有设置 */
export const useCustomBackground = create<{ url: string | null }>(() => ({
  url: null,
}))

const reportError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[background] ${action} failed`, error)
}

let currentUrl: string | null = null

const setUrl = (url: string | null) => {
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl)
  }
  currentUrl = url
  useCustomBackground.setState({ url })
}

/** 启动时加载自定义壁纸 */
export const initCustomBackground = (): Promise<void> =>
  (async () => {
    try {
      const blob = await (await getExtrasDB()).get('backgrounds', 'custom')
      if (blob) {
        setUrl(URL.createObjectURL(blob))
      }
    } catch (error) {
      reportError('init')(error)
    }
  })()

/** 保存自定义壁纸（图片 Blob），成功后立即生效 */
export const saveCustomBackground = async (blob: Blob): Promise<void> => {
  await (await getExtrasDB()).put('backgrounds', blob, 'custom')
  setUrl(URL.createObjectURL(blob))
}

/** 清除自定义壁纸 */
export const clearCustomBackground = async (): Promise<void> => {
  try {
    await (await getExtrasDB()).delete('backgrounds', 'custom')
  } catch (error) {
    reportError('clear')(error)
  }
  setUrl(null)
}
