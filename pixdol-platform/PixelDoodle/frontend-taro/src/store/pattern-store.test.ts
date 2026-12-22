import { beforeEach, describe, expect, it, vi } from 'vitest'

const { buildGenerateFieldsMock, generatePatternMock } = vi.hoisted(() => ({
  buildGenerateFieldsMock: vi.fn((input) => input),
  generatePatternMock: vi.fn()
}))

vi.mock('../services/pattern-service', () => ({
  fetchPalette: vi.fn(),
  generatePattern: generatePatternMock,
  buildGenerateFields: buildGenerateFieldsMock
}))

import { usePatternStore } from './pattern-store'

describe('pattern store defaults', () => {
  it('passes the faithful policy through and clears stale generation metadata', async () => {
    buildGenerateFieldsMock.mockClear()
    const response = { pixel_matrix: [['A1']], grid_size: { width: 1, height: 1 }, color_summary: [], total_beads: 1, palette_preset: '313', preview_image: '', session_id: 'test' }
    const metadata = { requestedEngine: 'quantize' as const, actualEngine: 'quantize' as const, fallback: false, colorMode: 'faithful' as const }
    generatePatternMock.mockResolvedValue({ mode: 'local-js', response, metadata })
    await usePatternStore.getState().generateFromFile('local.png', { colorMode: 'faithful', preserveDetail: true, gridWidth: 1, gridHeight: 1 })
    expect(buildGenerateFieldsMock).toHaveBeenCalledWith(expect.objectContaining({ colorMode: 'faithful', preserveDetail: true }))
    expect(usePatternStore.getState().lastGenerationMetadata).toEqual(metadata)
    usePatternStore.getState().clear()
    expect(usePatternStore.getState().lastGenerationMetadata).toBeNull()
  })
  beforeEach(() => {
    vi.clearAllMocks()
    usePatternStore.setState({
      difficulty: 0.25,
      ledSize: 64,
      boardSize: { width: 29, height: 29 },
      originalImage: null,
      generatedImage: null,
      previewImage: null,
      sessionId: null,
      pixelMatrix: [],
      colorSummary: [],
      gridSize: { width: 0, height: 0 },
      totalBeads: 0,
      isGenerating: false
    })
  })

  it('keeps background removal disabled by default', () => {
    expect(usePatternStore.getState().removeBackground).toBe(false)
  })

  it('defaults image generation to the Japanese-anime-world style', () => {
    expect(usePatternStore.getState().styleIndex).toBe(34)
  })

  it('defaults image generation to hard difficulty', () => {
    expect(usePatternStore.getState().difficulty).toBe(0.25)
  })

  it('keeps the creative board independent from the device matrix size', () => {
    usePatternStore.getState().setBoardSize({ width: 104, height: 74 })
    usePatternStore.getState().setLedSize(32)

    expect(usePatternStore.getState().boardSize).toEqual({ width: 104, height: 74 })
    expect(usePatternStore.getState().ledSize).toBe(32)
  })

  it('keeps uploaded and generated images in separate state fields', () => {
    expect(usePatternStore.getState().originalImage).toBeNull()
    expect(usePatternStore.getState().generatedImage).toBeNull()
  })

  it('passes rectangular board dimensions independently from the device size', async () => {
    generatePatternMock.mockResolvedValue({
      mode: 'local-wasm',
      response: {
        session_id: 'local-test',
        grid_size: { width: 104, height: 74 },
        pixel_matrix: [['A1']],
        color_summary: [{ code: 'A1', count: 1 }],
        total_beads: 1,
        palette_preset: '221',
        preview_image: ''
      }
    })
    usePatternStore.getState().setBoardSize({ width: 104, height: 74 })

    await usePatternStore.getState().generateFromFile('blob:test-image')

    expect(buildGenerateFieldsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        gridWidth: 104,
        gridHeight: 74,
        ledSize: 64
      })
    )
  })

  it('keeps generation fields local-only in V14', async () => {
    generatePatternMock.mockResolvedValue({
      mode: 'local-wasm',
      response: {
        session_id: 'local-test',
        grid_size: { width: 29, height: 29 },
        pixel_matrix: [['A1']],
        color_summary: [{ code: 'A1', count: 1 }],
        total_beads: 1,
        palette_preset: '221',
        preview_image: ''
      }
    })

    await usePatternStore.getState().generateFromFile('blob:test-image')

    expect(buildGenerateFieldsMock).toHaveBeenCalledWith(
      expect.not.objectContaining({ styleTransfer: expect.anything() })
    )
  })

  it('rejects an empty recognition result instead of showing a blank board', async () => {
    generatePatternMock.mockResolvedValue({
      mode: 'server-http',
      response: {
        session_id: 'empty-result',
        grid_size: { width: 29, height: 29 },
        pixel_matrix: Array.from({ length: 29 }, () => Array(29).fill(null)),
        color_summary: [],
        total_beads: 0,
        palette_preset: '221',
        preview_image: ''
      }
    })

    await expect(
      usePatternStore.getState().generateFromFile('blob:empty-image')
    ).rejects.toThrow('未识别到有效图案')
    expect(usePatternStore.getState().isGenerating).toBe(false)
  })

  it('clears the previous artwork as soon as a new image starts generating', async () => {
    let finish!: (value: unknown) => void
    generatePatternMock.mockReturnValue(new Promise(resolve => { finish = resolve }))
    usePatternStore.setState({
      generatedImage: 'old-generated.png',
      previewImage: 'old-preview.png',
      sessionId: 'old-session',
      pixelMatrix: [['OLD']],
      colorSummary: [{ code: 'OLD', count: 1 }],
      gridSize: { width: 1, height: 1 },
      totalBeads: 1
    })

    const generating = usePatternStore.getState().generateFromFile('new-image.png')
    expect(usePatternStore.getState()).toMatchObject({
      originalImage: 'new-image.png',
      generatedImage: null,
      previewImage: null,
      sessionId: null,
      pixelMatrix: [],
      colorSummary: [],
      gridSize: { width: 0, height: 0 },
      totalBeads: 0,
      isGenerating: true
    })

    finish({
      mode: 'local-js',
      response: {
        session_id: 'new-session',
        grid_size: { width: 1, height: 1 },
        pixel_matrix: [['NEW']],
        color_summary: [{ code: 'NEW', count: 1 }],
        total_beads: 1,
        palette_preset: '221',
        preview_image: 'new-preview.png'
      }
    })
    await generating
    expect(usePatternStore.getState().pixelMatrix).toEqual([['NEW']])
  })

  it('does not let an older image result overwrite a newer import', async () => {
    let finishFirst!: (value: unknown) => void
    let finishSecond!: (value: unknown) => void
    generatePatternMock
      .mockReturnValueOnce(new Promise(resolve => { finishFirst = resolve }))
      .mockReturnValueOnce(new Promise(resolve => { finishSecond = resolve }))

    const first = usePatternStore.getState().generateFromFile('first.png')
    const second = usePatternStore.getState().generateFromFile('second.png')
    finishSecond({
      mode: 'local-js',
      response: {
        session_id: 'second', grid_size: { width: 1, height: 1 },
        pixel_matrix: [['SECOND']], color_summary: [{ code: 'SECOND', count: 1 }],
        total_beads: 1, palette_preset: '221', preview_image: ''
      }
    })
    await second
    finishFirst({
      mode: 'local-js',
      response: {
        session_id: 'first', grid_size: { width: 1, height: 1 },
        pixel_matrix: [['FIRST']], color_summary: [{ code: 'FIRST', count: 1 }],
        total_beads: 1, palette_preset: '221', preview_image: ''
      }
    })
    await expect(first).rejects.toThrow('已被新的导入替换')
    expect(usePatternStore.getState().pixelMatrix).toEqual([['SECOND']])
  })
})
