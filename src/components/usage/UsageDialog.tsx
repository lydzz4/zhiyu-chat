import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import { useSettings, setModelPricing } from '../../services/settings.js'
import {
  clearUsage,
  estimateCost,
  formatCost,
  formatTokens,
  localDate,
  sumRows,
  useUsage,
  type UsageRow,
} from '../../services/usage/store.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { closeUsageDialog, useUsageDialog } from './usageDialogState.js'
import styles from './Usage.module.css'

/** 用量统计弹窗：今日 / 近 7 天 / 累计汇总、按模型明细、当前对话、单价编辑 */
export const UsageDialog = () => {
  const open = useUsageDialog((state) => state.open)
  return open ? <UsageContent /> : null
}

/** 单价可编辑字段 */
const PRICE_FIELDS = [
  { key: 'input', labelKey: 'usagePriceInput' },
  { key: 'cacheWrite', labelKey: 'usagePriceCacheWrite' },
  { key: 'cacheRead', labelKey: 'usagePriceCacheRead' },
  { key: 'output', labelKey: 'usagePriceOutput' },
] as const

type PriceField = (typeof PRICE_FIELDS)[number]['key']

const UsageContent = () => {
  const t = useTranslate()
  const rows = useUsage((state) => state.rows)
  const modelPricing = useSettings((state) => state.modelPricing)
  const activeId = useChatStore((state) => state.activeId)
  const session = useChatStore((state) =>
    activeId !== null && Object.hasOwn(state.sessionCache, activeId)
      ? state.sessionCache[activeId]
      : undefined
  )
  const [clearing, setClearing] = useState(false)
  const [invalidPrice, setInvalidPrice] = useState<string | null>(null)

  const today = localDate()
  const todayRows = useMemo(() => rows.filter((row) => row.date === today), [rows, today])
  const weekRows = useMemo(() => {
    const weekAgo = localDate(Date.now() - 7 * 24 * 3600 * 1000)
    return rows.filter((row) => row.date >= weekAgo)
  }, [rows])

  const sessionRows = useMemo<UsageRow[]>(() => {
    if (!session) {
      return []
    }
    const byModel = new Map<string, UsageRow>()
    for (const message of session.messages) {
      if (message.role !== 'assistant' || !message.usage) {
        continue
      }
      const model = message.model ?? 'deepseek-flash'
      const row = byModel.get(model) ?? {
        date: '',
        model,
        inputTokens: 0,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        requests: 0,
      }
      row.inputTokens += message.usage.input_tokens
      row.cacheWriteTokens += message.usage.cache_creation_input_tokens
      row.cacheReadTokens += message.usage.cache_read_input_tokens
      row.outputTokens += message.usage.output_tokens
      row.requests += 1
      byModel.set(model, row)
    }
    return [...byModel.values()]
  }, [session])

  const allModels = useMemo(() => {
    const names = new Set<string>(Object.keys(modelPricing))
    for (const row of rows) {
      names.add(row.model)
    }
    return [...names].sort()
  }, [modelPricing, rows])

  const commitPrice = (model: string, field: PriceField, text: string) => {
    const trimmed = text.trim()
    if (!trimmed) {
      return
    }
    const value = Number(trimmed)
    if (!Number.isFinite(value) || value < 0) {
      setInvalidPrice(model)
      return
    }
    setInvalidPrice(null)
    const current = modelPricing[model]
    setModelPricing({ ...modelPricing, [model]: { ...current, [field]: value } })
  }

  const statCard = (titleKey: Parameters<typeof t>[0], rows_: UsageRow[]) => {
    const total = sumRows(rows_)
    return (
      <div className={styles.card}>
        <div className={styles.cardTitle}>{t(titleKey)}</div>
        <div className={styles.cardCost}>{formatCost(estimateCost(rows_, modelPricing))}</div>
        <div className={styles.cardDetail}>
          {t('usageInputTokens')} {formatTokens(total.input)} · {t('usageOutputTokens')}{' '}
          {formatTokens(total.output)}
        </div>
      </div>
    )
  }

  return (
    <Modal
      title={t('usageDialogTitle')}
      closable
      className={styles.dialog}
      onClose={closeUsageDialog}
    >
      <div className={styles.description}>{t('usageDialogDescription')}</div>
      <div className={styles.body}>
        <div className={styles.cards}>
          {statCard('usageToday', todayRows)}
          {statCard('usage7days', weekRows)}
          {statCard('usageAllTime', rows)}
        </div>
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t('usageByModel')}</div>
          {rows.length === 0 ? (
            <div className={styles.empty}>{t('usageEmpty')}</div>
          ) : (
            <div className={styles.table}>
              <div className={clsx(styles.tableRow, styles.tableHeader)}>
                <span className={styles.modelName}>{t('settingsModel')}</span>
                <span className={styles.num}>{t('usageInputTokens')}</span>
                <span className={styles.num}>{t('usageOutputTokens')}</span>
                <span className={styles.num}>{t('usageRequests')}</span>
                <span className={styles.cost}>{t('usageCost')}</span>
              </div>
              {allModels
                .map((model) => ({
                  model,
                  rows: rows.filter((row) => row.model === model),
                }))
                .filter(({ rows: modelRows }) => modelRows.length > 0)
                .map(({ model, rows: modelRows }) => {
                  const total = sumRows(modelRows)
                  return (
                    <div key={model} className={styles.tableRow}>
                      <span className={styles.modelName}>{model}</span>
                      <span className={styles.num}>{formatTokens(total.input)}</span>
                      <span className={styles.num}>{formatTokens(total.output)}</span>
                      <span className={styles.num}>{total.requests}</span>
                      <span className={styles.cost}>
                        {formatCost(estimateCost(modelRows, modelPricing))}
                      </span>
                    </div>
                  )
                })}
            </div>
          )}
          <div className={styles.hint}>{t('usageContinueNote')}</div>
        </div>
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t('usageCurrentSession')}</div>
          {sessionRows.length === 0 ? (
            <div className={styles.empty}>{t('usageNoSession')}</div>
          ) : (
            <div className={styles.table}>
              {sessionRows.map((row) => {
                const total = sumRows([row])
                return (
                  <div key={row.model} className={styles.tableRow}>
                    <span className={styles.modelName}>{row.model}</span>
                    <span className={styles.num}>{formatTokens(total.input)}</span>
                    <span className={styles.num}>{formatTokens(total.output)}</span>
                    <span className={styles.num}>{total.requests}</span>
                    <span className={styles.cost}>
                      {formatCost(estimateCost([row], modelPricing))}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t('usagePricing')}</div>
          <div className={styles.hint}>{t('usagePricingHint')}</div>
          {allModels.map((model) => (
            <div key={model} className={styles.priceRow}>
              <span className={styles.modelName}>{model}</span>
              {PRICE_FIELDS.map(({ key, labelKey }) => (
                <label key={key} className={styles.priceInput}>
                  <span>{t(labelKey)}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`${model} ${t(labelKey)}`}
                    value={modelPricing[model]?.[key] ?? ''}
                    onChange={(event) => commitPrice(model, key, event.target.value)}
                  />
                </label>
              ))}
            </div>
          ))}
          {invalidPrice ? (
            <div className={styles.priceInvalid}>{t('usagePriceInvalid')}</div>
          ) : null}
        </div>
      </div>
      <div className={styles.footer}>
        <Button variant="dangerOutlined" size="s" onClick={() => setClearing(true)}>
          {t('usageClearButton')}
        </Button>
      </div>
      {clearing ? (
        <Modal
          title={t('usageClearConfirmTitle')}
          className={styles.clearConfirm}
          onClose={() => setClearing(false)}
          footer={
            <div className={styles.clearActions}>
              <Button variant="outlined" autoFocus onClick={() => setClearing(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  void clearUsage().then(() => {
                    showToast({ key: 'usageCleared' })
                    setClearing(false)
                  })
                }}
              >
                {t('usageClearButton')}
              </Button>
            </div>
          }
        >
          {t('usageClearConfirmDescription')}
        </Modal>
      ) : null}
    </Modal>
  )
}
