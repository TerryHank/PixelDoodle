// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tarojs/taro', () => ({
  default: {
    getWindowInfo: () => ({ windowWidth: 375 }),
    nextTick: (callback: () => void) => callback()
  }
}))

vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) =>
    ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      createElement(tag, props, children)
  return {
    Image: component('img'),
    Picker: component('div'),
    ScrollView: component('div'),
    Text: component('span'),
    View: component('div')
  }
})

vi.mock('@/components/canvas-panel', () => ({
  CanvasPanel: ({ activeCodes }: { activeCodes: string[] }) => <div data-testid='canvas' data-active={activeCodes.join(',')} />
}))
vi.mock('@/components/pattern-thumb', () => ({ PatternThumb: () => <div /> }))
import { PixelEditorWeapp } from './index'

describe('mini-program pixel editor color highlight', () => {
  it('groups all used colors above unused palette colors and independently toggles their visibility', () => {
    const onColorVisibilityChange = vi.fn()
    const onChange = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => {
      root.render(
        <PixelEditorWeapp
          matrix={[["R", "B", "B"]]}
          colors={[
            { code: 'G', name: 'Green', name_zh: '绿', hex: '#00ff00', rgb: [0, 255, 0] },
            { code: 'R', name: 'Red', name_zh: '红', hex: '#ff0000', rgb: [255, 0, 0] },
            { code: 'B', name: 'Blue', name_zh: '蓝', hex: '#0000ff', rgb: [0, 0, 255] }
          ]}
          presets={{ all: { label: '方案不含蓝色', codes: ['R', 'G'] } }}
          palettePreset='all'
          boardLabel='1 × 1'
          colorLookup={{ R: '#ff0000' }}
          onBack={vi.fn()}
          onChange={onChange}
          onPalettePresetChange={vi.fn()}
          onSave={vi.fn()}
          onColorVisibilityChange={onColorVisibilityChange}
        />
      )
    })

    expect(container.textContent).not.toContain('豆仓核对')
    expect(container.textContent).not.toContain('色号校对')
    expect(container.textContent).not.toContain('已用颜色置顶')
    expect(container.querySelector('[data-tool="select"]')).toBeNull()
    expect(container.querySelector('.pixel-editor-weapp__toolbar-scroll')).toBeNull()
    expect(container.querySelector('.pixel-editor-weapp__palette-actions')).toBeNull()
    expect(container.textContent).not.toContain('一键套用')
    expect(container.textContent).not.toContain('其他颜色')
    expect(container.textContent).toContain('已用颜色')
    const used = [...container.querySelectorAll<HTMLElement>('.pixel-editor-weapp__used-swatches .pixel-editor-weapp__swatch')]
    expect(used.map(el => el.dataset.colorCode)).toEqual(['B', 'R'])
    expect(used.every(el => el.classList.contains('is-highlighted'))).toBe(true)
    expect(container.querySelector('[data-color-code="G"]')).toBeNull()
    expect(container.textContent).toContain('2 颗')

    act(() => used[0].click())
    expect(onColorVisibilityChange).toHaveBeenLastCalledWith(['B'])
    expect(used[0].classList.contains('is-highlighted')).toBe(true)
    expect(used[1].classList.contains('is-muted')).toBe(true)
    expect(container.querySelector('[data-testid="canvas"]')?.getAttribute('data-active')).toBe('B')
    act(() => used[1].click())
    expect(onColorVisibilityChange).toHaveBeenLastCalledWith(['R'])
    expect(used[0].classList.contains('is-muted')).toBe(true)
    expect(used[1].classList.contains('is-highlighted')).toBe(true)
    act(() => used[0].click())
    expect(onColorVisibilityChange).toHaveBeenLastCalledWith(['B'])
    expect(onChange).not.toHaveBeenCalled()
    expect(container.textContent).not.toContain('已用颜色高亮')

    act(() => root.unmount())
  })
})
