import { useMemo } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'

type Period = 'morning' | 'daytime' | 'evening' | 'night'

/** 时段问候池：随机挑一句；深夜保持安静、不催促 */
const GREETINGS: Record<Period, TranslationKey[]> = {
  morning: ['welcomeGreetingMorning', 'welcomeGreetingMorning2', 'welcomeGreetingMorning3'],
  daytime: ['welcomeGreetingNoon', 'welcomeGreetingNoon2', 'welcomeGreetingNoon3'],
  evening: ['welcomeGreetingEvening', 'welcomeGreetingEvening2', 'welcomeGreetingEvening3'],
  night: ['welcomeGreetingNight', 'welcomeGreetingNight2', 'welcomeGreetingNight3'],
}

const currentPeriod = (): Period => {
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 11) {
    return 'morning'
  }
  if (hour >= 11 && hour < 18) {
    return 'daytime'
  }
  if (hour >= 18 && hour < 23) {
    return 'evening'
  }
  return 'night'
}

const pick = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)]

/** 主标题池：安静与有力量的句子混排，随机抽取 */
const MAIN_LINES: TranslationKey[] = [
  'welcomeMessageChat250808',
  'welcomeLineChat2',
  'welcomeLineChat3',
  'welcomeLineChat4',
  'welcomeLineChat5',
  'welcomeLineChat6',
  'welcomeLineChat7',
  'welcomeLineChat8',
]

/** 新对话：时段问候 + 随机欢迎词为主视觉，品牌标语与介绍收在页面下方 */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const words = useMemo(
    () => ({
      greeting: pick(GREETINGS[currentPeriod()]),
      line: pick(MAIN_LINES),
    }),
    []
  )
  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div className={styles.greetingBlock}>
          <div className={styles.hello}>{t(words.greeting)}</div>
          <div className={styles.greeting}>{t(words.line)}</div>
        </div>
        {/* 手机上输入框要贴底，用一层 wrapper 单独控制竖向位置 */}
        <div className={styles.inputArea}>
          <ChatInput sessionId={null} />
        </div>
        <div className={styles.brandFooter}>
          <div className={styles.brandDivider} aria-hidden />
          <div className={styles.brandTagline}>{t('brandTagline')}</div>
          <div className={styles.brandIntro}>{t('brandIntro')}</div>
        </div>
        {isMobile ? <div className={styles.caveat}>{t('contentCaveat')}</div> : null}
      </div>
    </div>
  )
}
