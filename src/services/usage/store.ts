/**
 * Token 用量统计与费用估算（本地）。
 * - 数据来源：每条回复结束时 API 返回的真实 usage（message_start / message_delta 事件）；
 * - 存储：IndexedDB（按服务划分的扩展 库 usage 存储），按「日期 × 模型」累计；
 * - 费用：按本机配置的单价估算（元 / 百万 token），单价可在用量弹窗里改，不含任何远端查询。
 */
import { create } from 'zustand'
import { getExtrasDB, type UsageRow } from '../appData/db.js'
import type { MessageUsage } from '../api/types.js'

export type { UsageRow }

export type ModelPrice = {
  /** 输入单价：元 / 百万 token */
  input: number
  /** 缓存写入单价 */
  cacheWrite: number
  /** 缓存读取单价 */
  cacheRead: number
  /** 输出单价 */
  output: number
}

/** 内置默认单价（元/百万 token）；可被设置里的自定义单价覆盖 */
export const DEFAULT_PRICES: Record<string, ModelPrice> = {
  'deepseek-flash': { input: 1, cacheWrite: 1, cacheRead: 0.2, output: 4 },
  'deepseek-v4-pro': { input: 4, cacheWrite: 4, cacheRead: 0.8, output: 16 },
}

/** 未配置单价的模型按 flash 价估算 */
export const FALLBACK_MODEL = 'deepseek-flash'

type UsageState = {
  ready: boolean
  rows: UsageRow[]
}

export const useUsage = create<UsageState>(() => ({
  ready: false,
  rows: [],
}))

const reportError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[usage] ${action} failed`, error)
}

/** 本地日期（YYYY-MM-DD），按浏览器时区 */
export const localDate = (time = Date.now()): string => {
  const d = new Date(time)
  const month = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
}

/** 启动时加载累计行 */
export const initUsage = (): Promise<void> => {
  if (useUsage.getState().ready) {
    return Promise.resolve()
  }
  return (async () => {
    try {
      const db = await getExtrasDB()
      const rows = await db.getAll('usage')
      useUsage.setState({ ready: true, rows })
    } catch (error) {
      reportError('init')(error)
      useUsage.setState({ ready: true })
    }
  })()
}

/** 一条回复结束（done）后记录本次请求的真实用量；失败只留控制台痕迹 */
export const recordReplyUsage = (model: string, usage: MessageUsage): void => {
  const date = localDate()
  const key = `${date}|${model}`
  const row: UsageRow = {
    date,
    model,
    inputTokens: usage.input_tokens,
    cacheWriteTokens: usage.cache_creation_input_tokens,
    cacheReadTokens: usage.cache_read_input_tokens,
    outputTokens: usage.output_tokens,
    requests: 1,
  }
  useUsage.setState((state) => {
    const existing = state.rows.find((item) => item.date === date && item.model === model)
    const rows = existing
      ? state.rows.map((item) =>
          item.date === date && item.model === model
            ? {
                ...item,
                inputTokens: item.inputTokens + row.inputTokens,
                cacheWriteTokens: item.cacheWriteTokens + row.cacheWriteTokens,
                cacheReadTokens: item.cacheReadTokens + row.cacheReadTokens,
                outputTokens: item.outputTokens + row.outputTokens,
                requests: item.requests + 1,
              }
            : item
        )
      : [...state.rows, row]
    return { rows }
  })
  void (async () => {
    try {
      const db = await getExtrasDB()
      const tx = db.transaction('usage', 'readwrite')
      const existing = await tx.store.get(key)
      if (existing) {
        await tx.store.put(
          {
            ...existing,
            inputTokens: existing.inputTokens + row.inputTokens,
            cacheWriteTokens: existing.cacheWriteTokens + row.cacheWriteTokens,
            cacheReadTokens: existing.cacheReadTokens + row.cacheReadTokens,
            outputTokens: existing.outputTokens + row.outputTokens,
            requests: existing.requests + 1,
          },
          key
        )
      } else {
        await tx.store.put(row, key)
      }
      await tx.done
    } catch (error) {
      reportError('record usage')(error)
    }
  })()
}

/** 清空本地统计（不删除远端数据） */
export const clearUsage = async (): Promise<void> => {
  useUsage.setState({ rows: [] })
  try {
    await (await getExtrasDB()).clear('usage')
  } catch (error) {
    reportError('clear usage')(error)
  }
}

/** 单套用量行合计 */
export const sumRows = (rows: UsageRow[]) => {
  const total = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, requests: 0 }
  for (const row of rows) {
    total.input += row.inputTokens
    total.cacheWrite += row.cacheWriteTokens
    total.cacheRead += row.cacheReadTokens
    total.output += row.outputTokens
    total.requests += row.requests
  }
  return total
}

/** 按单价估算一组用量行的费用（元）；单价缺失时回退默认价 */
export const estimateCost = (rows: UsageRow[], prices: Record<string, ModelPrice>): number => {
  let cost = 0
  for (const row of rows) {
    const price = prices[row.model] ?? prices[FALLBACK_MODEL] ?? DEFAULT_PRICES[FALLBACK_MODEL]
    cost +=
      (row.inputTokens * price.input +
        row.cacheWriteTokens * price.cacheWrite +
        row.cacheReadTokens * price.cacheRead +
        row.outputTokens * price.output) /
      1_000_000
  }
  return cost
}

/** token 数格式化：千位以下原样，超过用 k */
export const formatTokens = (count: number): string =>
  count >= 10_000 ? `${(count / 1000).toFixed(1)}k` : `${count}`

/** 金额格式化：小金额保留 4 位，其余 2 位 */
export const formatCost = (yuan: number): string =>
  yuan > 0 && yuan < 1 ? `≈¥${yuan.toFixed(4)}` : `≈¥${yuan.toFixed(2)}`
