// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) =>
    ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      createElement(tag, props, children)
  return { Text: component('span'), View: component('div') }
})

import { useDeviceStore } from '@/store/device-store'
import { ColorPanel } from './index'

const colors = [
  { code: 'A1', name: 'Red', name_zh: '红', hex: '#ff0000', rgb: [255, 0, 0] as [number, number, number], count: 2 },
  { code: 'B2', name: 'Blue', name_zh: '蓝', hex: '#0000ff', rgb: [0, 0, 255] as [number, number, number], count: 1 }
]

describe('used-color highlight panel', () => {
  it('highlights one color, mutes the rest, and clears on a second tap', () => {
    useDeviceStore.setState({ activeHighlightCodes: [] })
    const container = document.createElement('div')
    const root = createRoot(container)
    const render = () => root.render(
      <ColorPanel
        colors={colors}
        totalBeads={3}
        onToggleColor={(code) => useDeviceStore.getState().toggleHighlightCode(code)}
      />
    )

    act(render)
    const tags = () => [...container.querySelectorAll<HTMLElement>('.color-tag')]
    act(() => tags()[0].click())
    expect(useDeviceStore.getState().activeHighlightCodes).toEqual(['A1'])
    expect(tags()[0].className).toContain('color-tag--active')
    expect(tags()[1].className).toContain('color-tag--muted')

    act(() => tags()[0].click())
    expect(useDeviceStore.getState().activeHighlightCodes).toEqual([])
    expect(tags().every((tag) => !tag.className.includes('color-tag--muted'))).toBe(true)

    act(() => root.unmount())
  })
})
