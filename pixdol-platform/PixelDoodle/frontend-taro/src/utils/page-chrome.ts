import Taro from '@tarojs/taro'
import { getRuntimeEnv } from './runtime-env'

export function calculatePageChrome(
  windowInfo: { windowWidth?: number; statusBarHeight?: number; safeArea?: { top?: number } },
  menu?: { top: number; height: number; left?: number }
) {
  const width = windowInfo.windowWidth || 375
  const statusBarInset = Math.max(windowInfo.statusBarHeight || 0, windowInfo.safeArea?.top || 0)
  const buttonSize = width * 104 / 750
  const centerY = menu && menu.height > 0 ? menu.top + menu.height / 2 : statusBarInset + 24
  return {
    statusBarInset,
    buttonSize,
    buttonTop: centerY - buttonSize / 2,
    centerY,
    headerBottom: Math.ceil(centerY + buttonSize / 2 + 8),
    rightInset: menu?.left ? width - menu.left + 8 : 104
  }
}

export function getPageChrome() {
  if (getRuntimeEnv() !== 'weapp') return calculatePageChrome({ windowWidth: 375 }, { top: 16, height: 32 })
  try {
    const info = typeof Taro.getWindowInfo === 'function' ? Taro.getWindowInfo() : Taro.getSystemInfoSync()
    const wxApi = (globalThis as { wx?: { getMenuButtonBoundingClientRect?: () => { top: number; height: number; left?: number } } }).wx
    const menu = wxApi?.getMenuButtonBoundingClientRect?.()
    return calculatePageChrome(info, menu)
  } catch {
    return calculatePageChrome({ windowWidth: 375, statusBarHeight: 20 })
  }
}

export function getPageContentStyle() {
  if (getRuntimeEnv() !== 'weapp') return undefined
  const chrome = getPageChrome()
  return { paddingTop: `${chrome.statusBarInset + 8}px` }
}
