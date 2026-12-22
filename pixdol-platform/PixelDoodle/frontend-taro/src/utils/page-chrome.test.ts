import { describe, expect, it, vi } from 'vitest'
vi.mock('@tarojs/taro', () => ({ default: {} }))
import { calculatePageChrome } from './page-chrome'

describe('shared page chrome', () => {
  it.each([
    [375, 20, 24, 32],
    [390, 47, 51, 32],
    [430, 59, 63, 32]
  ])('aligns buttons with the capsule at width %s', (width, safeTop, menuTop, menuHeight) => {
    const chrome = calculatePageChrome({ windowWidth: width, statusBarHeight: safeTop }, { top: menuTop, height: menuHeight, left: width - 100 })
    expect(chrome.buttonSize).toBe(width * 104 / 750)
    expect(chrome.buttonTop + chrome.buttonSize / 2).toBe(menuTop + menuHeight / 2)
    expect(chrome.headerBottom).toBe(Math.ceil(chrome.buttonTop + chrome.buttonSize + 8))
    expect(chrome.statusBarInset).toBe(safeTop)
    expect(chrome.rightInset).toBe(108)
  })
  it('uses the safe area when the capsule API is unavailable', () => {
    const chrome = calculatePageChrome({ windowWidth: 375, statusBarHeight: 20, safeArea: { top: 44 } })
    expect(chrome.centerY).toBe(68)
    expect(chrome.statusBarInset).toBe(44)
  })
})
