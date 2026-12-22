import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('warehouse H5 native controls', () => {
  it('assigns the compatibility class to every native control', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'index.h5.tsx'), 'utf8')
    const nativeControls = source.match(/<(?:button|input|select)\b[^>]*>/g) ?? []

    expect(nativeControls.length).toBeGreaterThan(0)
    nativeControls.forEach((control) => {
      expect(control).toContain('warehouse-native-control')
    })
  })
})
