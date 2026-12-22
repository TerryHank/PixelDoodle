export interface WeappCalibrationLayoutInput {
  sourceWidth: number
  sourceHeight: number
  boardWidth: number
  boardHeight: number
  zoom: number
  offsetX: number
  offsetY: number
  cellSize?: number
}

export interface WeappCalibrationLayout {
  outputWidth: number
  outputHeight: number
  drawX: number
  drawY: number
  drawWidth: number
  drawHeight: number
  /** Output pixels used to represent one board cell. */
  cellSize: number
  /** Source-image pixels covered by one calibration grid cell. */
  gridCellSize: number
  /** Calibration grid origin in source-image pixels. */
  gridOriginX: number
  gridOriginY: number
}

export function buildWeappCalibrationLayout({
  sourceWidth,
  sourceHeight,
  boardWidth,
  boardHeight,
  zoom,
  offsetX,
  offsetY,
  cellSize = 8
}: WeappCalibrationLayoutInput): WeappCalibrationLayout {
  const safeSourceWidth = Math.max(1, Number.isFinite(sourceWidth) ? sourceWidth : 1)
  const safeSourceHeight = Math.max(1, Number.isFinite(sourceHeight) ? sourceHeight : 1)
  const safeBoardWidth = Math.max(1, Math.round(Number.isFinite(boardWidth) ? boardWidth : 1))
  const safeBoardHeight = Math.max(1, Math.round(Number.isFinite(boardHeight) ? boardHeight : 1))
  const safeSampleScale = Math.max(1, Math.round(Number.isFinite(cellSize) ? cellSize : 8))
  const safeZoom = Math.min(3, Math.max(0.5, Number.isFinite(zoom) ? zoom : 1))
  const safeOffsetX = Number.isFinite(offsetX) ? offsetX : 0
  const safeOffsetY = Number.isFinite(offsetY) ? offsetY : 0

  const outputWidth = safeBoardWidth * safeSampleScale
  const outputHeight = safeBoardHeight * safeSampleScale

  // Keep the source image in its original coordinate system. Calibration
  // changes the grid cell size/origin, while the image itself is never scaled
  // in the calibration preview. The export is the equivalent inverse mapping
  // from that grid back into a fixed board-sized raster.
  const baseGridCellSize = Math.max(
    safeSourceWidth / safeBoardWidth,
    safeSourceHeight / safeBoardHeight
  )
  const gridCellSize = baseGridCellSize * safeZoom
  const gridOriginX =
    safeSourceWidth / 2 - (safeBoardWidth * gridCellSize) / 2 + safeOffsetX * gridCellSize
  const gridOriginY =
    safeSourceHeight / 2 - (safeBoardHeight * gridCellSize) / 2 + safeOffsetY * gridCellSize
  const renderScale = safeSampleScale / gridCellSize
  const drawWidth = safeSourceWidth * renderScale
  const drawHeight = safeSourceHeight * renderScale

  return {
    outputWidth,
    outputHeight,
    drawWidth,
    drawHeight,
    drawX: -gridOriginX * renderScale,
    drawY: -gridOriginY * renderScale,
    cellSize: safeSampleScale,
    gridCellSize,
    gridOriginX,
    gridOriginY
  }
}
