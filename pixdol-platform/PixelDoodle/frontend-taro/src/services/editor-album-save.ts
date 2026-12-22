import { fileAdapter } from '@/adapters/file'
import { exportPattern } from '@/services/pattern-service'
import type { ColorSummaryItem, PaletteColor, PixelMatrix } from '@/types/api'
import { buildColorHexMap, getExportFileName, getExportMimeType } from '@/utils/export'

export interface EditorAlbumPattern {
  sessionId: string | null
  pixelMatrix: PixelMatrix
  colorSummary: ColorSummaryItem[]
  fullPalette: Record<string, PaletteColor>
  palettePreset: string
}

export async function saveEditorPatternToAlbum(pattern: EditorAlbumPattern) {
  const data = await exportPattern('png', {
    session_id: pattern.sessionId,
    pixel_matrix: pattern.pixelMatrix,
    color_summary: pattern.colorSummary,
    palette_preset: pattern.palettePreset,
    color_data: buildColorHexMap(pattern.pixelMatrix, pattern.colorSummary, pattern.fullPalette),
    cell_size: 20,
    show_grid: true,
    show_codes_in_cells: true,
    show_coordinates: true
  })
  await fileAdapter.saveBinaryFile(
    getExportFileName('png', pattern.sessionId),
    getExportMimeType('png'),
    data
  )
}

export function isPhotoAlbumPermissionError(error: unknown) {
  const message = String((error as { errMsg?: string; message?: string })?.errMsg || (error as Error)?.message || error || '')
  return /auth deny|authorize|permission|scope\.writePhotosAlbum|privacy|用户拒绝/i.test(message)
}
