import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { Capacitor } from '@capacitor/core'
import { Keyboard } from '@capacitor/keyboard'

/** 窄于 768px 按移动端布局 */
const query = window.matchMedia('not all and (min-width: 768px)')

const subscribe = (onChange: () => void) => {
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

export const useIsMobile = () => useSyncExternalStore(subscribe, () => query.matches)

const preventPageScroll = (event: TouchEvent) => {
  if (event.touches.length !== 1) {
    return
  }
  for (
    let element = event.target instanceof Element ? event.target : null;
    element && element !== document.body;
    element = element.parentElement
  ) {
    const style = getComputedStyle(element)
    const scrollsY =
      /auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight
    const scrollsX =
      /auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth
    if (scrollsY || scrollsX) {
      return
    }
  }
  event.preventDefault()
}

/** 阻止移动端整页滚动，保留内部可滚动区域的滚动和双指缩放。 */
export const usePreventPageScroll = (enabled: boolean) => {
  useEffect(() => {
    if (!enabled) {
      return
    }
    document.addEventListener('touchmove', preventPageScroll, { passive: false })
    return () => document.removeEventListener('touchmove', preventPageScroll)
  }, [enabled])
}

/** 移动端页面跟随视觉视口，键盘弹出后顶栏和输入框仍留在可见区域。 */
export const useMobileViewport = (enabled: boolean) => {
  const frameRef = useRef<HTMLDivElement>(null)
  /** 键盘弹出前的完整高度（系统缩放前），用来算「减掉键盘还剩多少」 */
  const baselineRef = useRef(0)
  /** 当前键盘高度；0 表示键盘收起 */
  const keyboardRef = useRef(0)

  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!enabled || !frame) {
      return
    }
    const viewport = window.visualViewport
    const inputSelector = 'textarea, input:not([type="file"])'
    let animationFrame = 0
    const reset = () => {
      frame.style.removeProperty('--app-viewport-height')
      frame.style.removeProperty('--app-viewport-top')
      // 键盘收起、输入框失焦时页面就是全高，记下来作为下一次的基准。
      // 取历史最大值：focusout 有可能在键盘收回之前就触发，那时 innerHeight 还是缩过的，
      // 用它当基准会越算越小。
      baselineRef.current = Math.max(baselineRef.current, window.innerHeight)
    }
    const update = () => {
      // 双指缩放由浏览器处理，保持当前布局尺寸。
      if (viewport && viewport.scale !== 1) {
        return
      }
      // 失焦后直接恢复 CSS 的全高布局，不等 Safari 收键盘后的 resize。
      if (!document.activeElement?.matches(inputSelector)) {
        reset()
        return
      }
      const innerHeight = window.innerHeight
      const baseline = Math.max(baselineRef.current, innerHeight)
      let visible: number
      if (keyboardRef.current > 0) {
        /*
          键盘打开时先看窗口有没有被原生侧缩过：
          @capacitor/keyboard 的 resizeOnFullScreen 在 Android 上会调 possiblyResizeChildOfContent()，
          把 WebView 的高度直接设成「键盘顶 + 系统栏底」，再被 Capacitor 给系统栏留的两道边距抵消，
          结果就是 innerHeight 刚好等于键盘之上的可见高度。这时 innerHeight 就是答案。
          再减一次键盘高度会多减一个导航栏（0.9.10 输入框下面那条缝就是它）：
          keyboardHeight 是 IME 相对窗口底边的内边距，里面含了导航栏，而 WebView 早就不在导航栏下面了。
          只有窗口没被缩（innerHeight 没变）时，才退回自己算。
        */
        const shrunk = innerHeight < baseline - 24
        visible = shrunk ? innerHeight : Math.max(240, baseline - keyboardRef.current)
      } else {
        visible = viewport?.height ?? innerHeight
      }
      frame.style.setProperty('--app-viewport-height', visible + 'px')
      frame.style.setProperty('--app-viewport-top', (viewport?.offsetTop ?? 0) + 'px')
    }
    const scheduleFrame = () => {
      cancelAnimationFrame(animationFrame)
      animationFrame = requestAnimationFrame(update)
    }
    const schedule = () => {
      // 先同步跟上键盘动画，下一帧再校准 Safari 延迟更新的视口读数。
      update()
      scheduleFrame()
    }
    const onFocusIn = () => {
      if (document.activeElement?.matches(inputSelector)) {
        schedule()
      }
    }

    update()
    // Android 全屏/边到边时系统不一定缩放 WebView（targetSdk 35），
    // 靠键盘插件拿到实际高度，把可视区压到键盘之上；取 min 防止和系统缩放重复扣减。
    const listeners: Array<{ remove: () => Promise<void> }> = []
    if (Capacitor.isNativePlatform()) {
      const show = (info: { keyboardHeight: number }) => {
        keyboardRef.current = info.keyboardHeight
        schedule()
      }
      const hide = () => {
        keyboardRef.current = 0
        scheduleFrame()
      }
      void Keyboard.addListener('keyboardWillShow', show).then((l) => listeners.push(l))
      void Keyboard.addListener('keyboardDidShow', show).then((l) => listeners.push(l))
      void Keyboard.addListener('keyboardWillHide', hide).then((l) => listeners.push(l))
    }
    viewport?.addEventListener('resize', schedule)
    viewport?.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    document.addEventListener('focusin', onFocusIn)
    // 等点击和焦点切换完成，避免按钮移动、或切换输入框时短暂恢复全高。
    document.addEventListener('focusout', scheduleFrame)
    return () => {
      cancelAnimationFrame(animationFrame)
      listeners.forEach((l) => void l.remove())
      viewport?.removeEventListener('resize', schedule)
      viewport?.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', scheduleFrame)
      reset()
    }
  }, [enabled])

  return frameRef
}
