import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ export: vi.fn(), save: vi.fn() }))
vi.mock('@/services/pattern-service', () => ({ exportPattern: mocks.export }))
vi.mock('@/adapters/file', () => ({ fileAdapter: { saveBinaryFile: mocks.save } }))
import { isPhotoAlbumPermissionError, saveEditorPatternToAlbum } from './editor-album-save'

beforeEach(() => vi.clearAllMocks())

it('exports the current pattern as a complete PNG and saves it to the photo album adapter', async () => {
  const png = new Uint8Array([1, 2, 3]).buffer
  mocks.export.mockResolvedValue(png)
  const pattern = {
    sessionId: 'session', pixelMatrix: [['A1']],
    colorSummary: [{ code: 'A1', count: 1, hex: '#112233' }],
    fullPalette: {}, palettePreset: '313'
  }
  await saveEditorPatternToAlbum(pattern as never)
  expect(mocks.export).toHaveBeenCalledWith('png', expect.objectContaining({
    pixel_matrix: pattern.pixelMatrix, color_data: { A1: '#112233' },
    show_grid: true, show_codes_in_cells: true, show_coordinates: true
  }))
  expect(mocks.save).toHaveBeenCalledWith('beadcraft_pattern_session.png', 'image/png', png)
})

it.each(['saveImageToPhotosAlbum:fail auth deny', 'scope.writePhotosAlbum permission denied', 'privacy authorize fail', '用户拒绝'])('recognizes album permission failure: %s', message => {
  expect(isPhotoAlbumPermissionError({ errMsg: message })).toBe(true)
})

it('does not mislabel storage or encoding errors as permission failures', () => {
  expect(isPhotoAlbumPermissionError(new Error('write file failed: no space'))).toBe(false)
})
