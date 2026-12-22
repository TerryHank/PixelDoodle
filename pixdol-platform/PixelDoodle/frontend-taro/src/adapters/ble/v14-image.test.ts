import { expect, it } from 'vitest'
import { buildDeviceDisplayFrames, buildDeviceHighlightFramesByCode, renderDeviceProjection, renderDevicePattern } from './v14-image'
const palette = { R: { code: 'R', name: 'red', name_zh: '红', rgb: [255, 0, 0] as [number, number, number], hex: '#ff0000' } }

it('preserves rectangular artwork and artwork larger than the obsolete 64 pixel buffer', () => {
  for (const [width, height] of [[29, 29], [29, 12], [78, 78], [104, 74], [104, 104]]) {
    const image = renderDevicePattern({ pixelMatrix: Array.from({ length: height }, () => Array(width).fill('R')), palette }, 104, 104)
    expect(image).toHaveLength(104 * 104 * 3)
    expect(image.filter(value => value === 255)).toHaveLength(width * height)
  }
})

it('only downsizes oversized artwork with equal scale on both axes', () => {
  const image = renderDevicePattern({ pixelMatrix: Array.from({ length: 52 }, () => Array(104).fill('R')), palette }, 52, 52)
  expect(image.filter(value => value === 255)).toHaveLength(52 * 26)
})

it('clears old pixels when replacing a large drawing with a small one', () => {
  const previous = renderDevicePattern({ pixelMatrix: Array.from({ length: 78 }, () => Array(78).fill('R')), palette }, 104, 104)
  const next = renderDevicePattern({ pixelMatrix: [['R']], palette }, 104, 104)
  const frames = buildDeviceDisplayFrames(next, 104, previous)
  const physical = previous.slice()
  for (const frame of frames) {
    expect(frame.length - 8).toBeLessThanOrEqual(4096)
    for (let i = 8; i < frame.length; i += 2) physical.set(frame.slice(5, 8), (frame[i + 1] * 104 + frame[i]) * 3)
  }
  expect(physical).toEqual(next)
  expect(physical.filter(value => value === 255)).toHaveLength(1)
})

it('uses the inverse colour when a neutral black code is highlighted on hardware', () => {
  const blackPalette = {
    H6: { code: 'H6', name: 'black', name_zh: '黑', rgb: [44, 44, 44] as [number, number, number], hex: '#2c2c2c' }
  }
  const projection = renderDeviceProjection({ pixelMatrix: [['H6']], palette: blackPalette }, 1, 1)
  const frames = buildDeviceHighlightFramesByCode(projection, 'H6')
  expect(Array.from(frames[0].slice(5, 8))).toEqual([211, 211, 211])
  expect(Array.from(frames[0].slice(8))).toEqual([0, 0])
  expect(Array.from(projection.image)).toEqual([44, 44, 44])
})

it('keeps chromatic dark colours and ordinary colours unchanged during hardware highlight', () => {
  const darkGreenPalette = {
    B22: { code: 'B22', name: 'dark green', name_zh: '深绿', rgb: [10, 66, 65] as [number, number, number], hex: '#0a4241' }
  }
  const projection = renderDeviceProjection({ pixelMatrix: [['B22']], palette: darkGreenPalette }, 1, 1)
  const frames = buildDeviceHighlightFramesByCode(projection, 'B22')
  expect(Array.from(frames[0].slice(5, 8))).toEqual([10, 66, 65])
})
