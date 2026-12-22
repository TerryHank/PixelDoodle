import type { PixelMatrix } from '@/types/api'

export interface PartitionLayout {
  columns: number
  rows: number
  total: number
}

export function getPartitionLayout(matrix: PixelMatrix, size: number): PartitionLayout {
  const safeSize = Math.max(1, Math.floor(size))
  const width = matrix[0]?.length ?? 0
  const height = matrix.length
  const columns = Math.max(1, Math.ceil(width / safeSize))
  const rows = Math.max(1, Math.ceil(height / safeSize))
  return { columns, rows, total: columns * rows }
}

export function getPartitionOrigin(index: number, layout: PartitionLayout, size: number) {
  const safeIndex = Math.max(0, Math.min(layout.total - 1, Math.floor(index)))
  return {
    x: (safeIndex % layout.columns) * size,
    y: Math.floor(safeIndex / layout.columns) * size
  }
}

export function slicePartition(matrix: PixelMatrix, size: number, index: number): PixelMatrix {
  const layout = getPartitionLayout(matrix, size)
  const origin = getPartitionOrigin(index, layout, size)
  return Array.from({ length: size }, (_, localY) =>
    Array.from({ length: size }, (_, localX) =>
      matrix[origin.y + localY]?.[origin.x + localX] ?? null
    )
  )
}
