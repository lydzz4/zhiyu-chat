import { useEffect, useRef, useState } from 'react'
import { ApiError, verifyApiKey } from '../../services/api/client.js'
import { classifyApiError } from '../../services/api/errors.js'
import { credentialCurrent, credentialGeneration, setApiKey, useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'

/** 输入 API Key 后先用 GET /models 校验，通过才保存 */
export const useApiKeyForm = (onSaved?: () => void) => {
  const t = useTranslate()
  const [value, setValue] = useState('')
  const activeOrigin = useSettings((state) => state.apiOrigin)
  useEffect(() => { setValue('') }, [activeOrigin])
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const [verifying, setVerifying] = useState(false)
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const cause = failure?.cause
  const error =
    failure === null
      ? null
      : classifyApiError(cause) === 'unauthorized'
        ? t('apiKeyInvalid')
        : classifyApiError(cause) === 'network'
          ? t('commonNetworkErrorToast')
          : t('apiKeyVerificationFailed', {
              message:
                cause instanceof ApiError && cause.localMessage
                  ? t(cause.localMessage.key, cause.localMessage.params)
                  : cause instanceof Error
                    ? cause.message
                    : String(cause),
            })

  const submit = async () => {
    const apiKey = value.trim()
    if (!apiKey || verifying || pending.current || !credentialCurrent()) {
      return
    }
    const controller = new AbortController()
    const generation = credentialGeneration()
    pending.current = controller
    setVerifying(true)
    setFailure(null)
    try {
      const origin = useSettings.getState().apiOrigin
      await verifyApiKey(apiKey, controller.signal)
      if (controller.signal.aborted || !credentialCurrent() || credentialGeneration() !== generation) { return }
      if (useSettings.getState().apiOrigin !== origin) { return }
      await setApiKey(apiKey)
      setValue('')
      onSaved?.()
    } catch (e) {
      if (!controller.signal.aborted) { setFailure({ cause: e }) }
    } finally {
      pending.current = null
      setVerifying(false)
    }
  }

  return { value, setValue, verifying, error, submit }
}
