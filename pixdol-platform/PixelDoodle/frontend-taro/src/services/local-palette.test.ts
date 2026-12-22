import { describe, expect, it } from 'vitest'
import { getLocalPalette } from './local-palette'

describe('APK MARD palette packages', () => {
  it('ships the nine source-backed color packages with exact counts', () => {
    const palette = getLocalPalette()
    const expectedCounts: Record<string, number> = {
      '313': 313,
      '221': 221,
      '168': 168,
      '144': 144,
      '120': 120,
      '96': 96,
      '72': 72,
      '48': 48,
      '24': 24
    }

    expect(palette.colors).toHaveLength(313)
    expect(Object.keys(palette.presets)).toEqual(Object.keys(expectedCounts))
    const availableCodes = new Set(palette.colors.map((color) => color.code))
    Object.entries(expectedCounts).forEach(([id, count]) => {
      expect(palette.presets[id].codes?.length ?? palette.colors.length).toBe(count)
      expect(palette.presets[id].codes?.every((code) => availableCodes.has(code)) ?? true).toBe(true)
    })
  })

  it('uses the APK color values for the expanded package', () => {
    const palette = getLocalPalette()
    const colors = Object.fromEntries(palette.colors.map((color) => [color.code, color.hex]))

    expect(colors.A4).toBe('#F7EC5C')
    expect(colors.P14).toBe('#337BAD')
    expect(colors.ZG8).toBe('#AB91C0')
  })
})
