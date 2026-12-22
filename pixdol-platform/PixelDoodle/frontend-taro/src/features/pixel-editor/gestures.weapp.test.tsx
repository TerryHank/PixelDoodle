// @vitest-environment jsdom
import { act, Simulate } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'

const { change, save, highlight, rect } = vi.hoisted(() => ({ change: vi.fn(), save: vi.fn(), highlight: vi.fn(), rect: { left: 20, top: 100, width: 300, height: 300 } }))
vi.mock('@tarojs/taro', () => ({ default: {
  getEnv: () => 'WEAPP', getWindowInfo: () => ({ windowWidth: 375 }), nextTick: (cb: () => void) => cb(),
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({ exec: (cb: (value: unknown[]) => void) => cb([{ ...rect }]) }) }) })
} }))
vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) => ({ children, mode: _m, catchMove: _c, scrollX: _x, scrollY: _y, scrollLeft, scrollTop, ...props }: any) => createElement(tag, { ...props, 'data-scroll-left': scrollLeft, 'data-scroll-top': scrollTop, 'data-catch-move': _c ? 'true' : undefined }, children)
  return { View: component('div'), Text: component('span'), Image: component('img'), Picker: component('div'), ScrollView: component('div') }
})
vi.mock('@/components/canvas-panel', () => ({ CanvasPanel: ({ pixelMatrix, viewTransform }: any) => <div data-testid='matrix' data-view-transform={JSON.stringify(viewTransform)}>{JSON.stringify(pixelMatrix)}</div> }))
vi.mock('@/components/pattern-thumb', () => ({ PatternThumb: () => null }))
import { PixelEditorWeapp } from './index'

let root: ReturnType<typeof createRoot>
let container: HTMLDivElement
const matrix = [['R', 'R'], ['R', 'B']]
const colors = [
  { code: 'R', name: 'Red', hex: '#ff0000', rgb: [255, 0, 0] },
  { code: 'B', name: 'Blue', hex: '#0000ff', rgb: [0, 0, 255] },
  { code: 'G', name: 'Green', hex: '#00ff00', rgb: [0, 255, 0] }
]
const editor = (pattern: string[][]) => <PixelEditorWeapp matrix={pattern} colors={colors as any} presets={{ all: { label: 'All', codes: ['R', 'B', 'G'] } }} palettePreset='all' boardLabel='104×104' colorLookup={{}} onBack={vi.fn()} onChange={change} onSave={save} onPalettePresetChange={vi.fn()} onColorVisibilityChange={highlight} />
beforeEach(async () => {
  container = document.createElement('div')
  root = createRoot(container)
  await act(async () => root.render(editor(matrix)))
  change.mockClear(); save.mockClear(); highlight.mockClear()
})
afterEach(async () => { await act(async () => root.unmount()) })
async function touch(type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: number[][]) {
  await act(async () => Simulate[type](container.querySelector('.pixel-editor-weapp__gestures')!, { touches: points.map(([x, y]) => ({ clientX: x + rect.left, clientY: y + rect.top })) } as any))
}
async function click(selector: string) { await act(async () => container.querySelector<HTMLElement>(selector)!.click()) }
const transform = () => {
  const view = JSON.parse(container.querySelector<HTMLElement>('[data-view-transform]')!.dataset.viewTransform!)
  return `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
}
const shownMatrix = () => JSON.parse(container.querySelector('[data-testid="matrix"]')!.textContent!)
it('enables painting only for free creation and cancels provisional edits on pinch', async () => {
  await act(async () => root.render(<PixelEditorWeapp {...editor(matrix).props} editable />))
  await click('[data-pen-color="G"]')
  await touch('touchStart', [[30, 30]])
  expect(change).not.toHaveBeenCalled()
  await touch('touchEnd', [])
  expect(shownMatrix()[0][0]).toBe('G')
  expect(change).toHaveBeenCalledOnce()
  const undo = [...container.querySelectorAll<HTMLElement>('.pixel-editor-weapp__tool')].find(el => el.textContent === '撤销')!
  await act(async () => undo.click())
  expect(shownMatrix()).toEqual(matrix)
  change.mockClear()
  await touch('touchStart', [[30, 30]])
  await touch('touchStart', [[30, 30], [150, 150]])
  await touch('touchEnd', [])
  expect(shownMatrix()).toEqual(matrix)
  expect(change).not.toHaveBeenCalled()
})
async function zoom() {
  await touch('touchStart', [[100, 150], [200, 150]])
  await touch('touchMove', [[50, 150], [250, 150]])
  await touch('touchEnd', [])
}

it('uses save/title/reset and keeps all view gestures independent of edits and hardware', async () => {
  expect(container.querySelector('.pixel-editor-weapp__gestures')?.getAttribute('data-catch-move')).toBe('true')
  expect(container.querySelector('.page-header__title > .pixel-editor-weapp__save-area')).not.toBeNull()
  expect(container.querySelector('.page-header__actions')).toBeNull()
  expect(container.querySelector('.pixel-editor-weapp__toolbar-scroll')).toBeNull()
  expect(container.textContent).not.toMatch(/查看工具|104×104|适配|100%/)
  await zoom()
  expect(transform()).toBe('translate(-150px, -150px) scale(2)')
  await touch('touchStart', [[150, 150]])
  await touch('touchMove', [[190, 180]])
  await touch('touchEnd', [])
  expect(transform()).toBe('translate(-110px, -120px) scale(2)')
  await click('.pixel-editor-weapp__reset')
  expect(transform()).toBe('translate(0px, 0px) scale(1)')
  expect(change).not.toHaveBeenCalled(); expect(highlight).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled()
  await click('.pixel-editor-weapp__save')
  expect(save).toHaveBeenCalledOnce()
})

it('treats every single-finger canvas gesture as view movement and never edits pixels', async () => {
  await zoom()
  await touch('touchStart', [[150, 150]])
  await touch('touchMove', [[190, 180]])
  await touch('touchEnd', [])
  expect(transform()).toBe('translate(-110px, -120px) scale(2)')
  await touch('touchCancel', [])
  expect(shownMatrix()).toEqual(matrix)
  expect(change).not.toHaveBeenCalled()
})

it('resets the view on partition changes without altering the work', async () => {
  const large = Array.from({ length: 104 }, () => Array(208).fill('R'))
  await act(async () => root.render(editor(large)))
  await zoom()
  expect(transform()).toContain('scale(2)')
  const next = [...container.querySelectorAll<HTMLElement>('.pixel-editor-weapp__partition-controls > div')].find(el => el.textContent === '下一页')!
  await act(async () => next.click())
  expect(transform()).toContain('scale(1)')
  expect(change).not.toHaveBeenCalled()
})

it('preserves the matrix and selected highlight through pinch, pan and reset', async () => {
  await click('[data-color-code="R"]')
  const highlighted = container.querySelector('[data-color-code="R"]')!.className
  change.mockClear(); highlight.mockClear()
  await zoom()
  await touch('touchStart', [[150, 150]])
  await touch('touchMove', [[9999, -9999]])
  await touch('touchEnd', [])
  expect(transform()).toBe('translate(0px, -300px) scale(2)')
  await click('.pixel-editor-weapp__reset')
  expect(shownMatrix()).toEqual(matrix)
  expect(container.querySelector('[data-color-code="R"]')!.className).toBe(highlighted)
  expect(change).not.toHaveBeenCalled(); expect(highlight).not.toHaveBeenCalled()
})

it.each([[4, 2, 0, 75], [2, 4, 75, 0]])('centres a %s by %s pattern and retains square cells', async (width, height, x, y) => {
  await act(async () => root.render(editor(Array.from({ length: height }, () => Array(width).fill('R')))))
  expect(transform()).toBe(`translate(${x}px, ${y}px) scale(1)`)
  await zoom()
  await click('.pixel-editor-weapp__reset')
  expect(transform()).toBe(`translate(${x}px, ${y}px) scale(1)`)
  expect(change).not.toHaveBeenCalled()
})
