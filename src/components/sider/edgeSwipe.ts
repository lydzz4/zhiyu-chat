import { closeMobileSider, openMobileSider, useMobileSider } from './mobileSiderState.js'
import { useSearchPanel } from '../search/searchPanelState.js'

/** 起手区域：离屏幕左边缘这么多像素内才算「从边缘滑出」 */
const EDGE_ZONE = 26
/** 横向滑出这么远就打开抽屉 */
const OPEN_DISTANCE = 46
/** 抽屉里向左滑这么远就关上 */
const CLOSE_DISTANCE = 64
/** 横向位移要比纵向大这么多倍，避免和上下滚动抢手势 */
const HORIZONTAL_RATIO = 1.4

let startX = 0
let startY = 0
let tracking = false
let fromEdge = false

const isNarrow = () => window.matchMedia('(max-width: 767px)').matches

/** 弹窗/搜索面板打开时不抢手势 */
const blocked = () =>
  document.querySelector('[role="dialog"]') !== null || useSearchPanel.getState().entry !== null

const onTouchStart = (event: TouchEvent) => {
  tracking = false
  fromEdge = false
  if (event.touches.length !== 1 || !isNarrow() || blocked()) {
    return
  }
  const touch = event.touches[0]
  const open = useMobileSider.getState().open
  startX = touch.clientX
  startY = touch.clientY
  if (!open && startX <= EDGE_ZONE) {
    tracking = true
    fromEdge = true
    return
  }
  tracking = open
}

const onTouchMove = (event: TouchEvent) => {
  if (!tracking || event.touches.length !== 1) {
    return
  }
  const touch = event.touches[0]
  const dx = touch.clientX - startX
  const dy = Math.abs(touch.clientY - startY)
  if (fromEdge) {
    if (dx >= OPEN_DISTANCE && dx > dy * HORIZONTAL_RATIO) {
      tracking = false
      fromEdge = false
      openMobileSider()
    }
    return
  }
  if (dx <= -CLOSE_DISTANCE && -dx > dy * HORIZONTAL_RATIO) {
    tracking = false
    closeMobileSider()
  }
}

const onTouchEnd = () => {
  tracking = false
  fromEdge = false
}

/**
 * 手机端侧滑手势：从屏幕左边缘横滑打开侧边栏，在抽屉上向左滑关闭。
 * 只监听 touch 事件，桌面端（宽屏）完全不受影响。
 */
export const initEdgeSwipe = (): (() => void) => {
  document.addEventListener('touchstart', onTouchStart, { passive: true })
  document.addEventListener('touchmove', onTouchMove, { passive: true })
  document.addEventListener('touchend', onTouchEnd, { passive: true })
  document.addEventListener('touchcancel', onTouchEnd, { passive: true })
  return () => {
    document.removeEventListener('touchstart', onTouchStart)
    document.removeEventListener('touchmove', onTouchMove)
    document.removeEventListener('touchend', onTouchEnd)
    document.removeEventListener('touchcancel', onTouchEnd)
  }
}
