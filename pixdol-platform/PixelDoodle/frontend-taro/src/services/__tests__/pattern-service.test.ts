import { beforeEach, describe, expect, it, vi } from 'vitest'

const { generatePatternLocallyMock, recognizeGridWithApkModelsMock } = vi.hoisted(() => ({
  generatePatternLocallyMock: vi.fn(),
  recognizeGridWithApkModelsMock: vi.fn()
}))

vi.mock('@tarojs/taro', () => ({
  default: {
    ENV_TYPE: {
      WEB: 'WEB',
      WEAPP: 'WEAPP',
      RN: 'RN'
    },
    getEnv: () => 'WEB'
  }
}))

vi.mock('../local-generation', () => ({
  generatePatternLocally: generatePatternLocallyMock
}))

vi.mock('../apk-recognition-service', () => ({
  recognizeGridWithApkModels: recognizeGridWithApkModelsMock
}))

import {
  buildGenerateFields,
  exportPattern,
  fetchPalette,
  generatePattern
} from '../pattern-service'

const paletteData = {
  colors: [
    {
      code: 'A1',
      name: 'White',
      name_zh: '白色',
      hex: '#FFFFFF',
      rgb: [255, 255, 255] as [number, number, number]
    }
  ],
  presets: {}
}

describe('pattern service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('uses faithful matching without calling the recognition server by default', async () => {
    const fields = buildGenerateFields({ gridWidth: 104, gridHeight: 104, palettePreset: '313', styleIndex: 0, colorMode: 'faithful' })
    expect(fields.color_mode).toBe('faithful'); expect(fields.recognition_engine).toBe('quantize')
    generatePatternLocallyMock.mockResolvedValue({ pixel_matrix: [['A1']] })
    const result = await generatePattern('local-photo.png', fields, undefined, paletteData)
    expect(recognizeGridWithApkModelsMock).not.toHaveBeenCalled()
    expect(result.metadata).toEqual({ requestedEngine: 'quantize', actualEngine: 'quantize', fallback: false, colorMode: 'faithful' })
  })

  it('retains the faithful policy on explicit ONNX failure and reports the actual algorithm safely', async () => {
    recognizeGridWithApkModelsMock.mockRejectedValue(new Error('timeout https://private?token=secret'))
    generatePatternLocallyMock.mockResolvedValue({ pixel_matrix: [['A1']] })
    const result = await generatePattern('local-photo.png', { recognition_engine: 'onnx', color_mode: 'faithful' }, undefined, paletteData)
    expect(generatePatternLocallyMock).toHaveBeenCalledWith('local-photo.png', expect.objectContaining({ color_mode: 'faithful', recognition_engine: 'quantize' }), paletteData)
    expect(result.metadata).toEqual({ requestedEngine: 'onnx', actualEngine: 'quantize', fallback: true, fallbackReason: 'timeout', colorMode: 'faithful' })
    expect(JSON.stringify(result.metadata)).not.toContain('secret')
  })

  it('keeps explicitly selected successful ONNX results and records their actual engine', async () => {
    const response = { pixel_matrix: [['A1']] }
    recognizeGridWithApkModelsMock.mockResolvedValue(response)
    const result = await generatePattern('local.png', { recognition_engine: 'onnx', color_mode: 'faithful' }, undefined, paletteData)
    expect(generatePatternLocallyMock).not.toHaveBeenCalled()
    expect(result.response).toBe(response)
    expect(result.metadata).toEqual({ requestedEngine: 'onnx', actualEngine: 'onnx', fallback: false })
  })

  it('serializes local-only generate options without cloud AI fields', () => {
    const fields = buildGenerateFields({
      gridWidth: 48,
      gridHeight: 48,
      palettePreset: '221',
      styleIndex: 32
    })

    expect(fields.grid_width).toBe('48')
    expect(fields.grid_height).toBe('48')
    expect(fields.palette_preset).toBe('221')
    expect(fields.style_index).toBe('32')
    expect(fields.style_transfer).toBeUndefined()
    expect(fields.prompt).toBeUndefined()
    expect(fields.reference_image_url).toBeUndefined()
  })

  it('loads the Artkal palette without requesting a backend', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    const response = await fetchPalette()

    expect(response.colors.length).toBeGreaterThan(200)
    expect(response.presets['221']).toBeDefined()
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockRestore()
  })

  it('bypasses style conversion and generates H5 patterns locally', async () => {
    const generatedPattern = {
      session_id: 'local-session',
      grid_size: { width: 48, height: 48 },
      pixel_matrix: [['A1']],
      color_summary: [],
      total_beads: 1,
      palette_preset: '221',
      preview_image: ''
    }
    generatePatternLocallyMock.mockResolvedValue(generatedPattern)
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    await expect(
      generatePattern(
        'blob:uploaded-image',
        { grid_width: '48', style_index: '34' },
        'image.png',
        paletteData
      )
    ).resolves.toEqual({
      mode: 'local-wasm',
      metadata: { requestedEngine: 'quantize', actualEngine: 'quantize', fallback: false, colorMode: 'legacy' },
      response: generatedPattern
    })

    expect(generatePatternLocallyMock).toHaveBeenCalledWith(
      'blob:uploaded-image',
      { grid_width: '48', style_index: '34' },
      paletteData
    )
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockRestore()
  })

  it('falls back to local quantization when APK recognition returns an empty board', async () => {
    recognizeGridWithApkModelsMock.mockResolvedValue({
      session_id: 'apk-empty',
      grid_size: { width: 29, height: 29 },
      pixel_matrix: Array.from({ length: 29 }, () => Array(29).fill(null)),
      color_summary: [],
      total_beads: 0,
      palette_preset: '221',
      preview_image: ''
    })
    const fallback = {
      session_id: 'local-fallback',
      grid_size: { width: 29, height: 29 },
      pixel_matrix: [['A1']],
      color_summary: [{ code: 'A1', count: 1 }],
      total_beads: 1,
      palette_preset: '221',
      preview_image: ''
    }
    generatePatternLocallyMock.mockResolvedValue(fallback)

    await expect(generatePattern(
      'blob:uploaded-image',
      {
        grid_width: '29',
        grid_height: '29',
        palette_preset: '221',
        recognition_engine: 'onnx'
      },
      'image.png',
      paletteData
    )).resolves.toEqual({ mode: 'local-wasm', response: fallback, metadata: { requestedEngine: 'onnx', actualEngine: 'quantize', fallback: true, fallbackReason: 'empty-result', colorMode: 'legacy' } })

    expect(generatePatternLocallyMock).toHaveBeenCalledWith(
      'blob:uploaded-image',
      expect.objectContaining({ recognition_engine: 'quantize' }),
      paletteData
    )
  })

  it('falls back to local quantization when APK recognition fails', async () => {
    recognizeGridWithApkModelsMock.mockRejectedValue(new Error('network timeout'))
    const fallback = {
      session_id: 'local-after-error',
      grid_size: { width: 29, height: 29 },
      pixel_matrix: [['A1']],
      color_summary: [{ code: 'A1', count: 1 }],
      total_beads: 1,
      palette_preset: '221',
      preview_image: ''
    }
    generatePatternLocallyMock.mockResolvedValue(fallback)

    await expect(generatePattern(
      'blob:uploaded-image',
      {
        grid_width: '29',
        grid_height: '29',
        palette_preset: '221',
        recognition_engine: 'onnx'
      },
      'image.png',
      paletteData
    )).resolves.toEqual({ mode: 'local-wasm', response: fallback, metadata: { requestedEngine: 'onnx', actualEngine: 'quantize', fallback: true, fallbackReason: 'timeout', colorMode: 'legacy' } })

    expect(generatePatternLocallyMock).toHaveBeenCalledWith(
      'blob:uploaded-image',
      expect.objectContaining({ recognition_engine: 'quantize' }),
      paletteData
    )
  })

  it('exports JSON locally without requesting a backend', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    const result = await exportPattern('json', {
      pixel_matrix: [['A1']],
      color_summary: [{ code: 'A1', count: 1 }]
    })
    const parsed = JSON.parse(new TextDecoder().decode(result))

    expect(parsed.pixel_matrix).toEqual([['A1']])
    expect(parsed.color_summary).toEqual([{ code: 'A1', count: 1 }])
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockRestore()
  })
})
