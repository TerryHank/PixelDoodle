// @vitest-environment jsdom
import { act, Simulate } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ query: vi.fn(), show: undefined as (() => void) | undefined, hide: undefined as (() => void) | undefined, context: {
  fillStyle: '', strokeStyle: '', lineWidth: 0,
  fillRect: vi.fn(), strokeRect: vi.fn(), scale: vi.fn(),
  beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn()
} }))
vi.mock('@/utils/runtime-env', () => ({ getRuntimeEnv: () => 'weapp' }))
vi.mock('@tarojs/taro', () => ({
  useDidShow: (callback: () => void) => { mocks.show = callback },
  useDidHide: (callback: () => void) => { mocks.hide = callback },
  default: {
  getWindowInfo: () => ({ pixelRatio: 2, windowWidth: 375 }),
  nextTick: (callback: () => void) => callback(),
  createSelectorQuery: mocks.query,
  canvasToTempFilePath: vi.fn()
} }))
vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) => ({ children, ...props }: any) => createElement(tag, props, children)
  return { Canvas: component('canvas'), View: component('div'), Image: component('img'), Text: component('span') }
})
import { CanvasPanel } from './index'
import Taro from '@tarojs/taro'

it('uses an offscreen canvas snapshot for scrollable previews and ignores stale exports', async () => {
  const context = { ...mocks.context, setTransform: vi.fn(), clearRect: vi.fn() }
  const node = { width: 0, height: 0, getContext: () => context }
  mocks.query.mockReturnValue({ select: vi.fn().mockReturnThis(), fields: vi.fn().mockReturnThis(), exec: (cb: (r: unknown[]) => void) => cb([{ node, left: 0, top: 0 }]) })
  const exports: Array<(r: { tempFilePath: string }) => void> = []
  vi.mocked(Taro.canvasToTempFilePath).mockImplementation(() => new Promise(resolve => exports.push(resolve)) as any)
  const container = document.createElement('div'), root = createRoot(container)
  const props = { snapshotPreview: true, showUploadGuide: false, uploadAreaMode: 'upload' as const, uploadAreaClassName: '', uploadAreaIcon: '', uploadAreaText: '', uploadAreaHint: '', colorLookup: { A:'#f00', B:'#00f' } }
  await act(async () => root.render(<CanvasPanel {...props} pixelMatrix={[["A"]]} />))
  expect(container.querySelector('canvas')?.style.left).toBe('-10000px')
  await act(async () => root.render(<CanvasPanel {...props} pixelMatrix={[["B"]]} />))
  await act(async () => exports[0]({ tempFilePath: 'old.png' }))
  expect(container.querySelector('img')).toBeNull()
  await act(async () => exports[1]({ tempFilePath: 'current.png' }))
  expect(container.querySelector('img')?.getAttribute('src')).toBe('current.png')
  await act(async () => root.unmount())
  mocks.query.mockClear(); mocks.context.fillRect.mockClear(); mocks.context.scale.mockClear()
})

it('changes masks in place without resizing, clearing the full canvas or accumulating DPR scale', () => {
  const widthWrite = vi.fn()
  const heightWrite = vi.fn()
  let width = 0
  let height = 0
  const node = {
    get width() { return width }, set width(value: number) { width = value; widthWrite(value) },
    get height() { return height }, set height(value: number) { height = value; heightWrite(value) },
    getContext: () => mocks.context
  }
  const query = { select: vi.fn().mockReturnThis(), fields: vi.fn().mockReturnThis(),
    exec: (callback: (result: unknown[]) => void) => callback([{ node, left: 0, top: 0 }]) }
  mocks.query.mockReturnValue(query)
  const container = document.createElement('div')
  const root = createRoot(container)
  const props = { showUploadGuide: false, uploadAreaMode: 'upload' as const,
    uploadAreaClassName: '', uploadAreaIcon: '', uploadAreaText: '', uploadAreaHint: '',
    pixelMatrix: [['A', 'B'], ['A', 'B']], colorLookup: { A: '#ff0000', B: '#0000ff' } }
  const render = (activeCodes: string[]) => act(() => root.render(<CanvasPanel {...props} activeCodes={activeCodes} />))
  render([])
  const canvas = container.querySelector('canvas')
  expect(widthWrite).toHaveBeenCalledTimes(1)
  const initialDraws = mocks.context.fillRect.mock.calls.length
  mocks.context.fillRect.mockClear()
  render(['B'])
  expect(container.querySelector('canvas')).toBe(canvas)
  expect(widthWrite).toHaveBeenCalledTimes(1)
  expect(heightWrite).toHaveBeenCalledTimes(1)
  expect(mocks.context.fillRect).toHaveBeenCalledTimes(4) // two cells: original colour + mask
  expect(mocks.context.fillRect.mock.calls.every((args) => args[2] < width / 2)).toBe(true)
  mocks.context.fillRect.mockClear()
  render([])
  expect(mocks.context.fillRect).toHaveBeenCalledTimes(2) // restore only the two masked cells
  expect(mocks.context.scale).toHaveBeenCalledTimes(1)
  expect(mocks.query).toHaveBeenCalledTimes(1)
  expect(initialDraws).toBe(5)
  // On iOS the native canvas backing node may change while a page is hidden.
  act(() => { mocks.hide?.(); mocks.show?.() })
  expect(mocks.query).toHaveBeenCalledTimes(2)
  expect(mocks.context.fillRect).toHaveBeenCalledWith(0, 0, width / 2, height / 2)
  expect(container.querySelector('canvas')).toBe(canvas)
  const cellStart = vi.fn()
  const cellEnd = vi.fn()
  const intercept = vi.fn(() => true)
  act(() => root.render(<CanvasPanel {...props} activeCodes={[]} onRawPatternTouch={intercept} onPatternCellTouchStart={cellStart} onPatternCellTouchEnd={cellEnd} />))
  act(() => {
    Simulate.touchStart(canvas!, { touches: [{ x: 1, y: 1 }] } as any)
    Simulate.touchEnd(canvas!, { touches: [] } as any)
  })
  expect(intercept.mock.calls.map(call => call[0])).toEqual(['start', 'end'])
  expect(cellStart).not.toHaveBeenCalled()
  expect(cellEnd).not.toHaveBeenCalled()
  act(() => root.unmount())
})

it('zooms inside a fixed viewport instead of enlarging the native canvas element', () => {
  const context = { ...mocks.context, setTransform: vi.fn(), clearRect: vi.fn() }
  const node = { width: 0, height: 0, getContext: () => context }
  mocks.query.mockReturnValue({ select: vi.fn().mockReturnThis(), fields: vi.fn().mockReturnThis(), exec: (cb: (results: unknown[]) => void) => cb([{ node, left: 0, top: 0 }]) })
  const container = document.createElement('div')
  const root = createRoot(container)
  const props = { showUploadGuide: false, uploadAreaMode: 'upload' as const, uploadAreaClassName: '', uploadAreaIcon: '', uploadAreaText: '', uploadAreaHint: '', pixelMatrix: [['A', 'A'], ['A', 'A']], colorLookup: { A: '#ff0000' }, displayMaxPatternDim: 200 }
  act(() => root.render(<CanvasPanel {...props} viewTransform={{ width: 300, height: 200, scale: 1, x: 50, y: 0 }} />))
  act(() => root.render(<CanvasPanel {...props} viewTransform={{ width: 300, height: 200, scale: 2, x: -50, y: -100 }} />))
  expect(container.querySelector('canvas')?.style.width).toBe('300px')
  expect(container.querySelector('canvas')?.style.height).toBe('200px')
  expect(node.width).toBe(600)
  expect(node.height).toBe(400)
  expect(context.setTransform).toHaveBeenLastCalledWith(1.25, 0, 0, 1.25, -100, -200)
  expect(props.pixelMatrix).toEqual([['A', 'A'], ['A', 'A']])
  act(() => root.unmount())
})

it('resets the canvas transform on every viewport draw when setTransform is unavailable', () => {
  const context = { ...mocks.context, scale: vi.fn(), translate: vi.fn(), clearRect: vi.fn() }
  const widthWrite = vi.fn()
  let width = 0
  const node = {
    get width() { return width }, set width(value: number) { width = value; widthWrite(value) },
    height: 0, getContext: () => context
  }
  mocks.query.mockReturnValue({ select: vi.fn().mockReturnThis(), fields: vi.fn().mockReturnThis(), exec: (cb: (results: unknown[]) => void) => cb([{ node, left: 0, top: 0 }]) })
  const container = document.createElement('div')
  const root = createRoot(container)
  const cellStart = vi.fn()
  const intercept = vi.fn(() => true)
  const props = { showUploadGuide: false, uploadAreaMode: 'upload' as const, uploadAreaClassName: '', uploadAreaIcon: '', uploadAreaText: '', uploadAreaHint: '', pixelMatrix: [['A']], colorLookup: { A: '#ff0000' }, displayMaxPatternDim: 200, onRawPatternTouch: intercept, onPatternCellTouchStart: cellStart }
  for (const scale of [1, 2, 1]) {
    act(() => root.render(<CanvasPanel {...props} viewTransform={{ width: 300, height: 200, scale, x: 10, y: 0 }} />))
  }
  expect(widthWrite.mock.calls).toEqual([[600], [600], [600]])
  expect(context.scale.mock.calls.filter(args => args[0] === 2)).toHaveLength(3)
  act(() => Simulate.touchStart(container.querySelector('canvas')!, { touches: [{ clientX: 100, clientY: 100 }] } as any))
  expect(intercept).toHaveBeenCalledOnce()
  expect(cellStart).not.toHaveBeenCalled()
  act(() => root.unmount())
})
