import { describe, expect, it } from 'vitest'
import { constrainView, fitCanvas, pinchView, pointToCell } from './viewport'

describe('editor view geometry', () => {
  it.each([[104, 104, 300, 300], [104, 52, 300, 150], [52, 104, 150, 300]])('fits %s by %s without distortion', (columns, rows, width, height) => {
    const fitted = fitCanvas({ width: 300, height: 300 }, columns, rows)
    expect(fitted.width).toBe(width)
    expect(fitted.height).toBe(height)
    const view = constrainView({ scale: 1, x: 0, y: 0 }, { width: 300, height: 300 }, fitted)
    expect(view).toEqual({ scale: 1, x: (300 - width) / 2, y: (300 - height) / 2 })
  })
  it('anchors the pinch centre and bounds zoom and translation', () => {
    const size = { width: 300, height: 300 }
    expect(pinchView({ scale: 1, x: 0, y: 0 }, { x: 150, y: 150 }, { x: 150, y: 150 }, 2, size, size))
      .toEqual({ scale: 2, x: -150, y: -150 })
    expect(constrainView({ scale: 9, x: -9999, y: 9999 }, size, size)).toEqual({ scale: 4, x: -900, y: 0 })
    expect(constrainView({ scale: .2, x: -100, y: 100 }, size, size)).toEqual({ scale: 1, x: 0, y: 0 })
  })
  it('maps touches through the current transform and ignores outside coordinates', () => {
    const view = { scale: 2, x: -100, y: -50 }
    const canvas = { width: 200, height: 100 }
    expect(pointToCell({ x: 100, y: 50 }, view, canvas, 20, 10)).toEqual({ x: 10, y: 5 })
    expect(pointToCell({ x: 300, y: 50 }, view, canvas, 20, 10)).toBeNull()
  })
})
