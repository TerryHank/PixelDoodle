// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('@tarojs/taro', () => ({ default: { getEnv: () => 'WEAPP', getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 44 }) } }))

vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) =>
    ({ children, mode: _mode, hoverClass: _hoverClass, hoverStayTime: _hoverStayTime, ...props }:
      { children?: ReactNode } & Record<string, unknown>) => createElement(tag, { ...props, 'data-mode': _mode }, children)
  return { Image: component('img'), Text: component('span'), View: component('div') }
})

import { V13HomeLanding } from './index'

describe('home connection button', () => {
  it.each([48, 70])('aligns the enlarged button with capsule centre %s and still opens devices', async (center) => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const onOpenConnection = vi.fn()
    try {
      await act(async () => root.render(
        <V13HomeLanding
          connectionCenterY={center}
          hasLocalDraft={false}
          onCreate={vi.fn()}
          onPixelImport={vi.fn()}
          onPhotoImport={vi.fn()}
          onOpenLibrary={vi.fn()}
          onOpenConnection={onOpenConnection}
          onRestoreDraft={vi.fn()}
        />
      ))
      const button = container.querySelector<HTMLElement>('.v13-home__connection')!
      expect(button.getAttribute('style')).toContain(`top: calc(${center}px - 52rpx)`)
      expect(container.querySelectorAll('.v13-entry-card')).toHaveLength(4)
      expect([...container.querySelectorAll('.v13-entry-card__button')].every(image => image.getAttribute('data-mode') === 'aspectFit')).toBe(true)
      await act(async () => container.querySelector<HTMLElement>('.v13-home__connection')!.click())
      expect(onOpenConnection).toHaveBeenCalledOnce()
    } finally {
      await act(async () => root.unmount())
    }
  })
})

it('keeps card arrows at their intrinsic aspect ratio and the landing in normal document flow', () => {
  const css = readFileSync('src/components/v13-home/index.scss', 'utf8')
  const arrow = css.match(/\.v13-entry-card__button\s*\{([^}]+)\}/g)!.find(rule => rule.includes('width: 126rpx'))!
  expect(arrow).toContain('height: 40.5rpx')
  expect(126 / 40.5).toBeCloseTo(112 / 36)
  const landing = css.match(/\.home-page--fixed-landing\s*\{([^}]+)\}/)![1]
  expect(landing).toContain('position: relative')
  expect(landing).toContain('overflow: hidden')
  expect(landing).not.toContain('position: fixed')
})
