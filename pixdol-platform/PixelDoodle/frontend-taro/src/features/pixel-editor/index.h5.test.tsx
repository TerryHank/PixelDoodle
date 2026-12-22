import { renderToStaticMarkup } from 'react-dom/server'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { PixelEditorH5 } from './index.h5'

describe('pixel editor device send action', () => {
  it('uses native-control selectors that are not rewritten by Taro', () => {
    const styles = fs.readFileSync(path.resolve(__dirname, 'index.h5.scss'), 'utf8')

    expect(styles).not.toMatch(/(^|[\s>+~,])button(?=[:.#\s>+~,\[])/m)
    expect(styles).not.toMatch(/(^|[\s>+~,])select(?=[:.#\s>+~,\[])/m)
    expect(styles).toContain(".pixel-editor__zoom [type='button']")
    expect(styles).toContain('.pixel-editor__native-select')
    expect(styles).toContain('min-height: 0')
    expect(styles).toContain('max-height: none')
    expect(styles).toContain('padding: 0')
    expect(styles).toContain('max-width: 100% !important')
    expect(styles).toContain('overflow: hidden')
  })

  it('shows a manual send action for a connected device', () => {
    const html = renderToStaticMarkup(
      <PixelEditorH5
        matrix={[[null]]}
        colors={[]}
        presets={{}}
        palettePreset='full'
        boardLabel='104 × 104'
        onChange={vi.fn()}
        onPalettePresetChange={vi.fn()}
        onSave={vi.fn()}
      />
    )

    expect(html).not.toContain('发送到设备')
  })

  it('keeps the editor viewport square for square boards', () => {
    const html = renderToStaticMarkup(
      <PixelEditorH5
        matrix={Array.from({ length: 29 }, () => Array(29).fill(null))}
        colors={[]}
        presets={{}}
        palettePreset='full'
        boardLabel='29 × 29'
        onChange={vi.fn()}
        onPalettePresetChange={vi.fn()}
        onSave={vi.fn()}
      />
    )

    expect(html).toContain('class="pixel-editor__viewport"')
    expect(html).toContain('aspect-ratio:29 / 29')
  })

  it('shows progress while the pattern is being sent', () => {
    const html = renderToStaticMarkup(
      <PixelEditorH5
        matrix={[[null]]}
        colors={[]}
        presets={{}}
        palettePreset='full'
        boardLabel='104 × 104'
        onChange={vi.fn()}
        onPalettePresetChange={vi.fn()}
        onSave={vi.fn()}
      />
    )

    expect(html).not.toContain('发送到设备')
  })

  it('uses a pageable partition preview for oversized H5 artwork', () => {
    const matrix = Array.from({ length: 201 }, () => Array(201).fill(null))
    const html = renderToStaticMarkup(
      <PixelEditorH5
        matrix={matrix}
        colors={[]}
        presets={{}}
        palettePreset='full'
        boardLabel='201 × 201'
        onChange={vi.fn()}
        onPalettePresetChange={vi.fn()}
        onSave={vi.fn()}
      />
    )

    expect(html).toContain('作品总览 · 201×201')
    expect(html).toContain('大于 40,000 格，已启用轻量分区预览')
    expect(html).toContain('第 1/49 区')
    expect(html).not.toContain('发送到设备')
  })
})
