import { describe, expect, it } from 'vitest'
import { buildWeappCalibrationLayout } from './weapp-calibration'

describe('weapp calibration layout', () => {
  it('centers and contains the source image on the selected board', () => {
    const layout = buildWeappCalibrationLayout({
      sourceWidth: 100,
      sourceHeight: 50,
      boardWidth: 29,
      boardHeight: 29,
      zoom: 1,
      offsetX: 0,
      offsetY: 0
    })

    expect(layout.outputWidth).toBe(232)
    expect(layout.outputHeight).toBe(232)
    expect(layout.drawWidth).toBeCloseTo(232)
    expect(layout.drawHeight).toBeCloseTo(116)
    expect(layout.drawX).toBeCloseTo(0)
    expect(layout.drawY).toBeCloseTo(58)
  })

  it('keeps the board raster fixed while changing the grid mapping', () => {
    const layout = buildWeappCalibrationLayout({
      sourceWidth: 100,
      sourceHeight: 100,
      boardWidth: 29,
      boardHeight: 29,
      zoom: 1.5,
      offsetX: 2,
      offsetY: -1
    })

    expect(layout.outputWidth).toBe(232)
    expect(layout.outputHeight).toBe(232)
    expect(layout.gridCellSize).toBeCloseTo((100 / 29) * 1.5)
    expect(layout.drawWidth).toBeCloseTo(100 * 8 / ((100 / 29) * 1.5))
    expect(layout.drawHeight).toBeCloseTo(layout.drawWidth)
    expect(layout.gridOriginX).toBeCloseTo(-25 + (100 / 29) * 1.5 * 2)
    expect(layout.gridOriginY).toBeCloseTo(-25 - (100 / 29) * 1.5)
  })

  it('keeps the source image placement unchanged when the grid is at its base size', () => {
    const base = buildWeappCalibrationLayout({
      sourceWidth: 100,
      sourceHeight: 50,
      boardWidth: 29,
      boardHeight: 29,
      zoom: 1,
      offsetX: 0,
      offsetY: 0
    })
    const movedGrid = buildWeappCalibrationLayout({
      sourceWidth: 100,
      sourceHeight: 50,
      boardWidth: 29,
      boardHeight: 29,
      zoom: 1.5,
      offsetX: 0,
      offsetY: 0
    })

    expect(base.drawWidth).toBeCloseTo(232)
    expect(base.drawHeight).toBeCloseTo(116)
    expect(movedGrid.drawWidth).toBeLessThan(base.drawWidth)
    expect(movedGrid.drawHeight).toBeLessThan(base.drawHeight)
  })

  it.each([
    { sourceWidth: 1286, sourceHeight: 842, boardWidth: 104, boardHeight: 104 },
    { sourceWidth: 1600, sourceHeight: 900, boardWidth: 29, boardHeight: 29 },
    { sourceWidth: 900, sourceHeight: 1600, boardWidth: 29, boardHeight: 29 },
    { sourceWidth: 1200, sourceHeight: 800, boardWidth: 104, boardHeight: 74 }
  ])('keeps every source edge inside the default board canvas', (input) => {
    const layout = buildWeappCalibrationLayout({
      ...input,
      zoom: 1,
      offsetX: 0,
      offsetY: 0
    })

    expect(layout.drawX).toBeGreaterThanOrEqual(0)
    expect(layout.drawY).toBeGreaterThanOrEqual(0)
    expect(layout.drawX + layout.drawWidth).toBeLessThanOrEqual(layout.outputWidth + 1e-6)
    expect(layout.drawY + layout.drawHeight).toBeLessThanOrEqual(layout.outputHeight + 1e-6)
  })
})
