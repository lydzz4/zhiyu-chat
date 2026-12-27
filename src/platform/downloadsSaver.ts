import { Capacitor, registerPlugin } from '@capacitor/core'

/** 原生「保存到下载目录」插件的调用签名；实现在 android/app/src/main/java/org/zhiyuchat/client/DownloadsSaverPlugin.java */
type DownloadsSaverPlugin = {
  save(options: {
    fileName: string
    mimeType: string
    data: string
  }): Promise<{ location: string }>
}

const downloadsSaver = registerPlugin<DownloadsSaverPlugin>('DownloadsSaver')

/** Blob 转裸 Base64（去掉 data URL 前缀），交给原生侧解码落盘 */
const toBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('Blob 读取失败'))
    reader.onload = () => {
      const url = reader.result
      if (typeof url !== 'string') {
        reject(new Error('Blob 读取失败'))
        return
      }
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.readAsDataURL(blob)
  })

/**
 * 安卓壳里把备份 ZIP 存进系统「下载/ZhiyuOpen」并返回可读位置。
 * WebView 不响应 a[download]，所以原生环境走这个适配；网页版返回 null，仍用浏览器下载。
 */
export const saveExportToDevice = async (name: string, blob: Blob): Promise<string | null> => {
  if (!Capacitor.isNativePlatform()) {
    return null
  }
  const data = await toBase64(blob)
  const { location } = await downloadsSaver.save({
    fileName: name,
    mimeType: 'application/zip',
    data,
  })
  return location
}
