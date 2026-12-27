import clsx from 'clsx'
import { useRef, useState, type ReactNode } from 'react'
import {
  IconDarkOutline16,
  IconDataOutline16,
  IconDownloadOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
IconLinkOutline16,
  IconLoadingOutline16,  IconSettingsOutline16,
  IconThinkOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import { BackupError } from '../../services/chat/history/errors.js'
import {
  clearHistory,
  exportHistory,
  importHistory,
  inspectArchive,
  type BackupSummary,
} from '../../services/chat/backup.js'
import { useMemories } from '../../services/memory/store.js'
import { useIsMobile } from '../../app/viewport.js'
import { useChatStore } from '../../services/chat/store.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  isChineseBrowser,
  setBackground,
  setCompression,
  setLocale,
  setLocation,
  setMemoryAuto,
  setMemoryModel,
  setMemoryRounds,
  setModel,
  setModelParams,
  setThemePreference,
  setTtsVoice,
  setContextWindowTokens,
  setContextBudgetTokens,
  useSettings,
  type ThemePreference,
} from '../../services/settings.js'
import { endpoint, switchEndpoint, normalizeApiOrigin, validApiOrigin } from '../../services/endpoint.js'
import { OFFICIAL_MODELS } from '../../services/api/types.js'
import {
  clearCustomBackground,
  saveCustomBackground,
  useCustomBackground,
  type BackgroundKey,
} from '../../services/background/store.js'
import {
  removePersona,
  savePersona,
  setActivePersona,
  usePersonas,
  type Persona,
} from '../../services/personas/store.js'
import { MAX_TRIGGER_PERCENT, MIN_TRIGGER_PERCENT } from '../../services/chat/compress.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { saveExportToDevice } from '../../platform/downloadsSaver.js'
import { ApiKeyConfirm, ApiKeyField, useApiKeyEditor } from './ApiKeyField.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import styles from './Settings.module.css'

/**
 * 设置弹窗：分「通用设置」（主题、语言、朗读音色、位置）与「数据管理」（API Key、导入、导出、删除）。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  const historyImport = useHistoryImport()
  return open ? <SettingsContent historyImport={historyImport} /> : null
}

const sections: { value: SettingsSection; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'general',
    label: 'settingDialogAsideGeneralOptionLabel',
    icon: <IconSettingsOutline16 />,
  },
  {
    value: 'persona',
    label: 'settingDialogAsidePersonaOptionLabel',
    icon: <IconThinkOutline16 />,
  },
  {
    value: 'model',
    label: 'settingDialogAsideModelOptionLabel',
    icon: <IconLinkOutline16 />,
  },
  { value: 'data', label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },
]

const SettingsContent = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  // 打开时按调用方指定的分组选中，之后在弹窗内切换
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  // 切换分组不丢失正在输入的 API Key
  const apiKeyEditor = useApiKeyEditor()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory
  return (
    <>
      <Modal
        title={t('settings')}
        closable
        className={styles.dialog}
        mainClassName={styles.dialogMain}
        onClose={() => {
          if (!historyDelete.busy) {
            historyImport.dismiss()
            closeSettings()
          }
        }}
      >
        <div role="tablist" className={styles.navigation}>
          {sections.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={section === item.value}
              className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
              onClick={() => setSection(item.value)}
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </div>
        <div role="tabpanel" className={styles.content}>
          {section === 'general' ? (
            <>
              <ThemeSetting />
              <BackgroundSetting />
              <LocaleSetting />
              <TtsVoiceSetting />
              <LocationSetting />
            </>
          ) : section === 'persona' ? (
            <PersonaSection />
          ) : section === 'model' ? (
            <>
              <ApiOriginSetting />
              <ModelSetting />
              <ModelParamsSetting />
              <CompressionSetting />
              <MemorySetting />
              <ContextWindowSetting />
              <ContextBudgetSetting />
            </>
          ) : (
            <>
              <ApiKeyField editor={apiKeyEditor} />
              <ImportHistory historyImport={historyImport} disabled={historyBusy} />
              <ExportHistory disabled={historyBusy} />
              <SettingCell
                label={t('deleteAllSessions')}
                status={null}
                action={
                  <Button
                    variant="dangerOutlined"
                    size="m"
                    className={styles.cellButton}
                    disabled={historyBusy}
                    onClick={historyDelete.open}
                  >
                    {t('delete')}
                  </Button>
                }
              />
              {isMobile ? <ApiKeyConfirm editor={apiKeyEditor} /> : null}
            </>
          )}
        </div>
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}


/** 人设管理：列表 + 内联编辑器；内置人设可编辑内容但不可删除 */
const PersonaSection = () => {
  const t = useTranslate()
  const personas = usePersonas((state) => state.personas)
  const activeId = usePersonas((state) => state.activeId)
  // null = 列表；'new' = 新建；其他值 = 编辑对应 id
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Persona | null>(null)
  return (
    <div className={styles.cell}>
      <div className={styles.description}>{t('personaSectionDescription')}</div>
      {editing === null ? (
        <>
          <div className={styles.personaToolbar}>
            <Button variant="outlined" size="m" onClick={() => setEditing('new')}>
              {t('personaNewButton')}
            </Button>
          </div>
          <div className={styles.personaList}>
            {personas.map((persona) => (
              <div
                key={persona.id}
                className={clsx(
                  styles.personaItem,
                  persona.id === activeId && styles.personaItemActive
                )}
              >
                <div className={styles.personaHead}>
                  <span className={styles.personaName}>{persona.name}</span>
                  <span className={styles.personaBadges}>
                    {persona.builtIn ? (
                      <span className={styles.personaBadge}>{t('personaBuiltInBadge')}</span>
                    ) : null}
                    {persona.id === activeId ? (
                      <span
                        className={clsx(styles.personaBadge, styles.personaBadgeActive)}
                      >
                        {t('personaActiveBadge')}
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className={styles.personaPromptPreview}>{persona.prompt}</div>
                <div className={styles.personaActions}>
                  {persona.id !== activeId ? (
                    <Button
                      variant="outlined"
                      size="s"
                      onClick={() => setActivePersona(persona.id)}
                    >
                      {t('personaUseAction')}
                    </Button>
                  ) : null}
                  <Button variant="outlined" size="s" onClick={() => setEditing(persona.id)}>
                    {t('personaEditAction')}
                  </Button>
                  {!persona.builtIn ? (
                    <Button variant="dangerOutlined" size="s" onClick={() => setDeleting(persona)}>
                      {t('delete')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <PersonaEditor editingId={editing} onClose={() => setEditing(null)} />
      )}
      {deleting ? (
        <PersonaDeleteConfirm persona={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </div>
  )
}

/** 新建 / 编辑人设：名称 + 完整 system prompt，保存后立即生效（对之后的对话） */
const PersonaEditor = ({
  editingId,
  onClose,
}: {
  editingId: string | 'new'
  onClose: () => void
}) => {
  const t = useTranslate()
  const personas = usePersonas((state) => state.personas)
  const existing = editingId === 'new' ? undefined : personas.find((p) => p.id === editingId)
  const [name, setName] = useState(existing?.name ?? '')
  const [prompt, setPrompt] = useState(existing?.prompt ?? '')
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0 && prompt.trim().length > 0
  return (
    <div className={styles.personaEditor}>
      <label className={styles.personaField}>
        <span>{t('personaNameLabel')}</span>
        <input
          type="text"
          value={name}
          maxLength={40}
          placeholder={t('personaNamePlaceholder')}
          onChange={(event) => setName(event.target.value)}
        />
        {name.trim() ? null : <span className={styles.error}>{t('personaNameRequired')}</span>}
      </label>
      <label className={styles.personaField}>
        <span>{t('personaPromptLabel')}</span>
        <textarea
          value={prompt}
          rows={10}
          placeholder={t('personaPromptPlaceholder')}
          onChange={(event) => setPrompt(event.target.value)}
        />
        {prompt.trim() ? null : (
          <span className={styles.error}>{t('personaPromptRequired')}</span>
        )}
      </label>
      <div className={styles.personaEditorActions}>
        <Button variant="outlined" size="m" disabled={busy} onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          size="m"
          disabled={busy || !valid}
          onClick={() => {
            setBusy(true)
            void savePersona({ id: existing?.id, name: name.trim(), prompt })
              .then(() => {
                showToast({ key: 'personaSaved' })
                onClose()
              })
              .finally(() => setBusy(false))
          }}
        >
          {t('personaSaveAction')}
        </Button>
      </div>
    </div>
  )
}

/** 删除确认：删除正在使用的人设时自动切回官方默认 */
const PersonaDeleteConfirm = ({
  persona,
  onClose,
}: {
  persona: Persona
  onClose: () => void
}) => {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={t('personaDeleteConfirmTitle')}
      className={styles.deleteConfirm}
      onClose={onClose}
      footer={
        <div className={styles.deleteActions} aria-busy={busy}>
          <Button variant="outlined" autoFocus disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void removePersona(persona.id)
                .then(() => {
                  showToast({ key: 'personaDeleted' })
                  onClose()
                })
                .finally(() => setBusy(false))
            }}
          >
            {t('delete')}
          </Button>
        </div>
      }
    >
      {t('personaDeleteConfirmDescription', { name: persona.name })}
    </Modal>
  )
}

const ApiOriginSetting = () => {
  const t = useTranslate()
  const apiOrigin = useSettings((state) => state.apiOrigin)
  const [value, setValue] = useState(apiOrigin)
  const [confirming, setConfirming] = useState(false)
  const busy = useChatStore((s) => s.importingHistory ||
    Object.values(s.sessionSaveErrors).some(Boolean) || Object.keys(s.streaming).length > 0)
  const invalid = value.trim().length > 0 && !validApiOrigin(value.trim())
  const next = normalizeApiOrigin(value) || __API_ORIGIN__
  const changed = next !== endpoint
  return (
    <div className={styles.cell}>
      <div className={styles.modelField}>
        <div className={styles.label}>{t('settingsApiOrigin')}</div>
        <div className={styles.textInputBox}>
          <input
            type="url"
            placeholder={t('settingsApiOriginPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            value={value}
            aria-label={t('settingsApiOrigin')}
            aria-invalid={invalid}
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
        {invalid ? (
          <div className={styles.error} role="alert">{t('settingsApiOriginInvalid')}</div>
        ) : (
          <div className={styles.description}>{t('settingsApiOriginDescription')}</div>
        )}
        {changed && !invalid ? (
          <div className={styles.deleteActions}>
            <Button size="s" variant="outlined" onClick={() => setValue(apiOrigin)}>{t('cancel')}</Button>
            <Button size="s" disabled={busy} onClick={() => setConfirming(true)}>{t('switchEndpoint')}</Button>
          </div>
        ) : null}
        {busy && changed ? <div className={styles.description}>{t('switchBusy')}</div> : null}
      </div>
      {confirming ? (
        <Modal
          title={t('switchEndpoint')}
          className={styles.deleteConfirm}
          onClose={() => setConfirming(false)}
          footer={
            <div className={styles.deleteActions}>
              <Button variant="outlined" autoFocus onClick={() => setConfirming(false)}>{t('cancel')}</Button>
              <Button disabled={busy} onClick={() => {
                if (!switchEndpoint(value)) {
                  setConfirming(false)
                  showToast({ key: 'switchFailed' })
                }
              }}>{t('confirmSwitch')}</Button>
            </div>
          }
        >
          <div style={{ overflowWrap: 'anywhere', marginBottom: 12 }}><strong>{next}</strong></div>
          {t('switchPrivacy')}
        </Modal>
      ) : null}
    </div>
  )
}

const CUSTOM_MODEL = 'custom'

/** 欢迎页背景：内置风格 + 自定义图片壁纸（存本机 IndexedDB） */
const BACKGROUND_OPTIONS: { value: BackgroundKey; labelKey: TranslationKey }[] = [
  { value: 'aurora', labelKey: 'backgroundAurora' },
  { value: 'night', labelKey: 'backgroundNight' },
  { value: 'sunset', labelKey: 'backgroundSunset' },
  { value: 'forest', labelKey: 'backgroundForest' },
  { value: 'plain', labelKey: 'backgroundPlain' },
  { value: 'custom', labelKey: 'backgroundCustom' },
]

const BACKGROUND_MAX_MB = 8

const BackgroundSetting = () => {
  const t = useTranslate()
  const background = useSettings((state) => state.background)
  const customUrl = useCustomBackground((state) => state.url)
  const inputRef = useRef<HTMLInputElement>(null)
  const onFile = (file: File | undefined) => {
    if (!file) {
      return
    }
    if (!file.type.startsWith('image/') || file.size > BACKGROUND_MAX_MB * 1024 * 1024) {
      showToast({ key: 'backgroundInvalid', type: 'error', params: { size: BACKGROUND_MAX_MB } })
      return
    }
    void saveCustomBackground(file)
      .then(() => {
        setBackground('custom')
        showToast({ key: 'backgroundSaved' })
      })
      .catch(() =>
        showToast({ key: 'backgroundInvalid', type: 'error', params: { size: BACKGROUND_MAX_MB } })
      )
  }
  return (
    <>
      <SettingCell
        label={t('settingsBackground')}
        status={null}
        action={
          <div className={styles.locationSelectors}>
            <Select
              ariaLabel={t('settingsBackground')}
              className={styles.provinceSelect}
              value={background}
              options={BACKGROUND_OPTIONS.map(({ value, labelKey }) => ({
                value,
                label: t(labelKey),
              }))}
              onChange={(value) => setBackground(value)}
            />
            {background === 'custom' ? (
              <>
                <Button
                  variant="outlined"
                  size="m"
                  onClick={() => inputRef.current?.click()}
                >
                  {t('backgroundUpload')}
                </Button>
                {customUrl ? (
                  <Button
                    variant="outlined"
                    size="m"
                    onClick={() => {
                      void clearCustomBackground().then(() =>
                        showToast({ key: 'backgroundCleared' })
                      )
                    }}
                  >
                    {t('backgroundClear')}
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          onFile(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </>
  )
}

/** 上下文压缩：开关 + 触发百分比 + 保留轮数；已用上下文到窗口的 75% 时才自动摘要 */
const CompressionSetting = () => {
  const t = useTranslate()
  const compression = useSettings((state) => state.compression)
  const [percentText, setPercentText] = useState(compression.triggerPercent.toString())
  const [keepText, setKeepText] = useState(compression.keepRecentRounds.toString())
  const percentValue = Number(percentText)
  const invalid =
    (percentText.trim() &&
      (!Number.isFinite(percentValue) ||
        percentValue < MIN_TRIGGER_PERCENT ||
        percentValue > MAX_TRIGGER_PERCENT)) ||
    (keepText.trim() &&
      (!Number.isFinite(Number(keepText)) ||
        Number(keepText) < 1 ||
        Number(keepText) > 50))
  const commit = (patch: Partial<typeof compression>) => {
    setCompression({ ...compression, ...patch })
  }
  return (
    <SettingCell
      label={t('settingsCompression')}
      description={t('settingsCompressionDescription')}
      status={invalid ? { key: 'settingsCompressionInvalid', error: true } : null}
      className={styles.paramsCell}
      action={
        <div className={styles.paramInputs}>
          <Select
            ariaLabel={t('settingsCompression')}
            className={styles.modelSelect}
            value={compression.enabled ? 'on' : 'off'}
            options={[
              { value: 'on', label: t('settingsCompressionOn') },
              { value: 'off', label: t('settingsCompressionOff') },
            ]}
            onChange={(value) => commit({ enabled: value === 'on' })}
          />
          <label className={styles.paramInput}>
            <span>{t('settingsCompressionThreshold')}</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={t('settingsCompressionThreshold')}
              value={percentText}
              onChange={(event) => {
                const next = event.target.value
                setPercentText(next)
                const parsed = Number(next)
                if (
                  next.trim() &&
                  Number.isFinite(parsed) &&
                  parsed >= MIN_TRIGGER_PERCENT &&
                  parsed <= MAX_TRIGGER_PERCENT
                ) {
                  commit({ triggerPercent: Math.round(parsed) })
                }
              }}
              onBlur={() => {
                const parsed = Number(percentText)
                if (
                  !percentText.trim() ||
                  !Number.isFinite(parsed) ||
                  parsed < MIN_TRIGGER_PERCENT ||
                  parsed > MAX_TRIGGER_PERCENT
                ) {
                  setPercentText(compression.triggerPercent.toString())
                }
              }}
            />
          </label>
          <label className={styles.paramInput}>
            <span>{t('settingsCompressionKeep')}</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={t('settingsCompressionKeep')}
              value={keepText}
              onChange={(event) => {
                const next = event.target.value
                setKeepText(next)
                const parsed = Number(next)
                if (
                  next.trim() &&
                  Number.isFinite(parsed) &&
                  parsed >= 1 &&
                  parsed <= 50
                ) {
                  commit({ keepRecentRounds: Math.round(parsed) })
                }
              }}
              onBlur={() => {
                const parsed = Number(keepText)
                if (!keepText.trim() || !Number.isFinite(parsed) || parsed < 1 || parsed > 50) {
                  setKeepText(compression.keepRecentRounds.toString())
                }
              }}
            />
          </label>
        </div>
      }
    />
  )
}

/**
 * 记忆：自动整理开关（每轮对话结束后静默跑一次）、整理用模型、读取最近几轮。
 * 与 ChatGPT 的跨会话记忆对应；默认关闭，打开后每轮多一次请求。
 */
const MemorySetting = () => {
  const t = useTranslate()
  const memoryAuto = useSettings((state) => state.memoryAuto)
  const memoryModel = useSettings((state) => state.memoryModel)
  const memoryRounds = useSettings((state) => state.memoryRounds)
  const [modelText, setModelText] = useState(memoryModel)
  const [roundsText, setRoundsText] = useState(memoryRounds.toString())
  const invalid =
    roundsText.trim() &&
    (!Number.isFinite(Number(roundsText)) || Number(roundsText) < 1 || Number(roundsText) > 10)
  return (
    <>
      <SettingCell
        label={t('memorySettingsTitle')}
        description={t('memorySettingsDescription')}
        status={null}
        className={styles.paramsCell}
        action={
          <Select
            ariaLabel={t('memorySettingsTitle')}
            className={styles.modelSelect}
            value={memoryAuto ? 'on' : 'off'}
            options={[
              { value: 'on', label: t('memorySettingsOn') },
              { value: 'off', label: t('memorySettingsOff') },
            ]}
            onChange={(value) => setMemoryAuto(value === 'on')}
          />
        }
      />
      <SettingCell
        label={t('memorySettingsModel')}
        description={t('memorySettingsModelDescription')}
        status={null}
        className={styles.paramsCell}
        action={
          <div className={styles.paramInputs}>
            <label className={styles.paramInput}>
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                aria-label={t('memorySettingsModel')}
                placeholder={t('memorySettingsModelPlaceholder')}
                value={modelText}
                onChange={(event) => {
                  const next = event.target.value
                  setModelText(next)
                  setMemoryModel(next)
                }}
                onBlur={() => setModelText(useSettings.getState().memoryModel)}
              />
            </label>
            <label className={styles.paramInput}>
              <span>{t('memorySettingsRounds')}</span>
              <input
                type="text"
                inputMode="numeric"
                aria-label={t('memorySettingsRounds')}
                value={roundsText}
                onChange={(event) => {
                  const next = event.target.value
                  setRoundsText(next)
                  const parsed = Number(next)
                  if (next.trim() && Number.isFinite(parsed) && parsed >= 1 && parsed <= 10) {
                    setMemoryRounds(Math.round(parsed))
                  }
                }}
                onBlur={() => {
                  const parsed = Number(roundsText)
                  if (!roundsText.trim() || !Number.isFinite(parsed) || parsed < 1 || parsed > 10) {
                    setRoundsText(useSettings.getState().memoryRounds.toString())
                  }
                }}
              />
            </label>
          </div>
        }
      />
      {invalid ? (
        <div className={clsx(styles.description, styles.error)}>
          {t('memorySettingsRoundsDescription')}
        </div>
      ) : null}
    </>
  )
}

/** 上下文预算：每轮最多带多少上下文，超过就先压缩（窗口是能力，预算是花钱上限） */
const BUDGET_OPTIONS = [0, 32_000, 64_000, 96_000, 128_000, 256_000]

const ContextBudgetSetting = () => {
  const t = useTranslate()
  const contextBudgetTokens = useSettings((state) => state.contextBudgetTokens)
  return (
    <SettingCell
      label={t('settingsContextBudget')}
      description={t('settingsContextBudgetDescription')}
      status={null}
      className={styles.paramsCell}
      action={
        <div className={styles.paramInputs}>
          <Select
            ariaLabel={t('settingsContextBudget')}
            className={styles.modelSelect}
            value={String(contextBudgetTokens)}
            options={BUDGET_OPTIONS.map((value) => ({
              value: String(value),
              label: value === 0 ? t('settingsContextBudgetUnlimited') : `${Math.round(value / 1000)}k`,
            }))}
            onChange={(value) => setContextBudgetTokens(Number(value))}
          />
        </div>
      }
    />
  )
}

/** 上下文窗口：模型的上下文 token 上限，输入框旁「上下文剩余量」的计算基准 */
const ContextWindowSetting = () => {
  const t = useTranslate()
  const contextWindowTokens = useSettings((state) => state.contextWindowTokens)
  const [windowText, setWindowText] = useState(contextWindowTokens.toString())
  const invalid =
    windowText.trim() && (!Number.isFinite(Number(windowText)) || Number(windowText) < 1000)
  return (
    <SettingCell
      label={t('settingsContextWindow')}
      description={t('settingsContextWindowDescription')}
      status={invalid ? { key: 'settingsContextWindowInvalid', error: true } : null}
      className={styles.paramsCell}
      action={
        <div className={styles.paramInputs}>
          <label className={styles.paramInput}>
            <input
              type="text"
              inputMode="numeric"
              aria-label={t('settingsContextWindow')}
              value={windowText}
              onChange={(event) => {
                const next = event.target.value
                setWindowText(next)
                const parsed = Number(next)
                if (next.trim() && Number.isFinite(parsed) && parsed >= 1000) {
                  setContextWindowTokens(Math.round(parsed))
                }
              }}
              onBlur={() => {
                if (!windowText.trim() || Number(windowText) < 1000) {
                  setWindowText(contextWindowTokens.toString())
                }
              }}
            />
          </label>
        </div>
      }
    />
  )
}

/** 模型：官方模型下拉选择；选「自定义」后输入任意模型名（对接自定义接口时用） */
const ModelSetting = () => {
  const t = useTranslate()
  const model = useSettings((state) => state.model)
  const isPreset = (OFFICIAL_MODELS as readonly string[]).includes(model)
  const [customValue, setCustomValue] = useState(model)
  return (
    <SettingCell
      label={t('settingsModel')}
      status={null}
      className={styles.modelCell}
      action={
        <div className={styles.modelSelectors}>
          <Select
            ariaLabel={t('settingsModel')}
            className={styles.modelSelect}
            value={isPreset ? model : CUSTOM_MODEL}
            options={[
              { value: OFFICIAL_MODELS[0], label: t('settingsModelFlash') },
              { value: OFFICIAL_MODELS[1], label: t('settingsModelV4Pro') },
              { value: CUSTOM_MODEL, label: t('settingsModelCustom') },
            ]}
            onChange={(value) => {
              if (value === CUSTOM_MODEL) {
                setCustomValue(model)
              } else {
                setModel(value)
              }
            }}
          />
          {!isPreset ? (
            <input
              type="text"
              className={styles.modelCustomInput}
              placeholder={t('settingsModelCustomPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              aria-label={t('settingsModelCustom')}
              value={customValue}
              onChange={(event) => {
                const next = event.target.value
                setCustomValue(next)
                if (next.trim()) {
                  setModel(next)
                }
              }}
              onBlur={() => {
                // 清空后失焦视为放弃修改，回滚到已保存的模型名
                if (!customValue.trim()) {
                  setCustomValue(model)
                }
              }}
            />
          ) : null}
        </div>
      }
    />
  )
}

/** 采样参数字段定义：范围与官方接口对齐；空串表示不发送、用服务端默认值 */
const PARAM_FIELDS = [
  { key: 'temperature', labelKey: 'settingsTemperatureLabel', min: 0, max: 2 },
  { key: 'top_p', labelKey: 'settingsTopPLabel', min: 0, max: 1 },
  { key: 'max_tokens', labelKey: 'settingsMaxTokensLabel', min: 1, max: 65536 },
] as const

type ParamKey = (typeof PARAM_FIELDS)[number]['key']

/** 采样参数：temperature / top_p / max_tokens，移开焦点时保存合法地址，非法提示且不保存 */
const ModelParamsSetting = () => {
  const t = useTranslate()
  const modelParams = useSettings((state) => state.modelParams)
  const [texts, setTexts] = useState<Record<ParamKey, string>>(() => ({
    temperature: modelParams.temperature?.toString() ?? '',
    top_p: modelParams.top_p?.toString() ?? '',
    max_tokens: modelParams.max_tokens?.toString() ?? '',
  }))
  const invalid = PARAM_FIELDS.some(({ key, min, max }) => {
    const text = texts[key].trim()
    if (!text) {
      return false
    }
    const parsed = Number(text)
    return !Number.isFinite(parsed) || parsed < min || parsed > max
  })
  const commit = (key: ParamKey, text: string) => {
    const field = PARAM_FIELDS.find((item) => item.key === key)
    if (!field) {
      return
    }
    const trimmed = text.trim()
    let num: number | null = null
    if (trimmed) {
      const parsed = Number(trimmed)
      if (!Number.isFinite(parsed) || parsed < field.min || parsed > field.max) {
        return
      }
      num = parsed
    }
    setModelParams({ ...modelParams, [key]: num })
  }
  return (
    <SettingCell
      label={t('settingsModelParams')}
      description={t('settingsModelParamsDescription')}
      status={invalid ? { key: 'settingsModelParamsInvalid', error: true } : null}
      className={styles.paramsCell}
      action={
        <div className={styles.paramInputs}>
          {PARAM_FIELDS.map(({ key, labelKey }) => (
            <label key={key} className={styles.paramInput}>
              <span>{t(labelKey)}</span>
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                aria-label={t(labelKey)}
                placeholder="默认"
                value={texts[key]}
                onChange={(event) => {
                  const next = event.target.value
                  setTexts({ ...texts, [key]: next })
                  commit(key, next)
                }}
                onBlur={() => {
                  // 修改后不合法或清空就回滚到已保存值，避免界面与实际请求不一致
                  if (texts[key].trim() !== (modelParams[key]?.toString() ?? '')) {
                    setTexts({ ...texts, [key]: modelParams[key]?.toString() ?? '' })
                  }
                }}
              />
            </label>
          ))}
          <Button
            variant="outlined"
            size="s"
            onClick={() => {
              setModelParams({ temperature: null, top_p: null, max_tokens: null })
              setTexts({ temperature: '', top_p: '', max_tokens: '' })
            }}
          >
            {t('settingsModelParamsReset')}
          </Button>
        </div>
      }
    />
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上；预检摘要展示备份包含的数据类型与数量 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const { summary, summaryPending } = historyImport
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      onClose={historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" disabled={summaryPending || !summary} onClick={() => void historyImport.confirm()}>
            {t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.importConfirmText}>
        <p>{t('importServiceWarning')}</p>
        <p style={{ overflowWrap: 'anywhere' }}>{endpoint}</p>
        {summary ? (
          summary.memories === null
            ? t('backupSummarySessionsOnly', {
                sessions: summary.sessions,
                messages: summary.messages,
              })
            : t('backupSummaryWithExtras', {
                sessions: summary.sessions,
                messages: summary.messages,
                memories: summary.memories,
                personas: summary.personas,
              })
        ) : summaryPending ? (
          t('backupSummaryPending')
        ) : (
          t('historyImportConfirmDescription')
        )}
      </div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先读备份摘要供确认框展示；确认后再完整校验并执行导入，失败时提示具体原因。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [summary, setSummary] = useState<BackupSummary | null>(null)
  const [summaryPending, setSummaryPending] = useState(false)
  const [progress, setProgress] = useState<{ processed: number; total?: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)
  const selection = useRef(0)

  const select = (selected: File) => {
    setFile(selected)
    setStatus(null)
    setSummary(null)
    setSummaryPending(true)
    const ticket = ++selection.current
    void inspectArchive(selected)
      .then((value) => {
        if (ticket === selection.current) { setSummary(value) }
      })
      .catch((error: unknown) => {
        if (ticket !== selection.current) { return }
        setFile(null)
        setStatus(error instanceof BackupError
          ? errorStatus('historyImportFailedWithReason', error)
          : { key: 'historyImportFailed', error: true })
      })
      .finally(() => {
        if (ticket === selection.current) { setSummaryPending(false) }
      })
  }

  const confirm = async () => {
    if (!file || !summary || summaryPending || importing.current) {
      return
    }
    importing.current = true
    setFile(null)
    setProgress({ processed: 0 })
    setStatus(null)
    try {
      const result = await importHistory(file, (processed, total) =>
        setProgress({ processed, total })
      )
      setStatus(
        result.memories === null
          ? {
              key: result.sessions === 1 ? 'historyImportedOne' : 'historyImported',
              params: { count: result.sessions },
            }
          : {
              key: 'backupRestoredFull',
              params: {
                sessions: result.sessions,
                memories: result.memories,
                personas: result.personas,
              },
            },
      )
    } catch (error) {
      setStatus(
        error instanceof BackupError
          ? errorStatus('historyImportFailedWithReason', error)
          : { key: 'historyImportFailed', error: true },
      )
    } finally {
      importing.current = false
      setProgress(null)
    }
  }

  return {
    file,
    summary,
    summaryPending,
    busy: progress !== null,
    progress,
    status,
    select,
    cancel: () => {
      selection.current++
      setFile(null)
    },
    dismiss: () => {
      selection.current++
      setFile(null)
      setStatus(null)
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const { progress } = historyImport

  return (
    <SettingCell
      className={progress ? styles.importing : undefined}
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            aria-busy={historyImport.busy}
            aria-label={historyImport.busy ? t('historyImport') : undefined}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {progress ? (
              <IconLoadingOutline16 />
            ) : (
              <>
                <IconUploadOutline14 />
                {t('upload')}
              </>
            )}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
          {progress?.total !== undefined && (
            <div className={styles.importProgress}>
              <div
                className={styles.importTrack}
                role="progressbar"
                aria-label={t('historyImport')}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.processed}
              >
                <span
                  style={{
                    width: `${progress.total ? (progress.processed / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span>
                {progress.processed} / {progress.total}
              </span>
            </div>
          )}
        </>
      }
    />
  )
}

/** 将全部会话与图片、长期记忆和人设导出为完整备份 ZIP 并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const memoriesEmpty = useMemories((state) => state.memories.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      // 安卓壳里 a[download] 不生效，交给原生插件存进「下载/ZhiyuOpen」
      const saved = await saveExportToDevice(name, blob)
      if (saved !== null) {
        showToast({ key: 'exportSavedToDevice', params: { name } })
        return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || (empty && memoriesEmpty)}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}
