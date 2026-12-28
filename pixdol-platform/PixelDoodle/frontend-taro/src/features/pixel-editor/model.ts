import type {
  ColorSummaryItem,
  PaletteColor,
  PalettePresetMap,
  PixelMatrix
} from '@/types/api'

export interface BoardSizeOption {
  id: string
  label: string
  width: number
  height: number
}

export const BOARD_SIZE_OPTIONS: BoardSizeOption[] = [
  { id: '29x29', label: '29 × 29', width: 29, height: 29 },
  { id: '32x32', label: '32 × 32', width: 32, height: 32 },
  { id: '52x52', label: '52 × 52', width: 52, height: 52 },
  { id: '78x78', label: '78 × 78', width: 78, height: 78 },
  { id: '104x104', label: '104 × 104', width: 104, height: 104 },
  { id: '104x74', label: '104 × 74', width: 104, height: 74 }
]

const EDITOR_CANVAS_HORIZONTAL_INSET = 72

export function resolveWeappEditorCanvasMaxDim(windowWidth: number) {
  if (!Number.isFinite(windowWidth) || windowWidth <= 0) {
    return 280
  }
  return Math.max(160, Math.floor(windowWidth - EDITOR_CANVAS_HORIZONTAL_INSET))
}

export function getDefaultEditorPartitionSize(
  matrixOrWidth: PixelMatrix | number,
  height = 0
) {
  const maxDimension = typeof matrixOrWidth === 'number'
    ? Math.max(matrixOrWidth, height)
    : Math.max(matrixOrWidth[0]?.length ?? 0, matrixOrWidth.length)
  if (maxDimension > 104) {
    return 29
  }
  return [29, 32, 52, 78, 104].find((size) => size >= maxDimension) ?? 104
}

export function getBoardSize(id: string) {
  return BOARD_SIZE_OPTIONS.find((option) => option.id === id) ?? BOARD_SIZE_OPTIONS[0]
}

export function createEmptyPixelMatrix(width: number, height: number): PixelMatrix {
  return Array.from({ length: Math.max(1, Math.round(height)) }, () =>
    Array.from({ length: Math.max(1, Math.round(width)) }, () => null)
  )
}

export function clonePixelMatrix(matrix: PixelMatrix): PixelMatrix {
  return matrix.map((row) => [...row])
}

export function mirrorPixelMatrixHorizontally(matrix: PixelMatrix): PixelMatrix {
  return matrix.map((row) => [...row].reverse())
}

export function rotatePixelMatrixClockwise(matrix: PixelMatrix): PixelMatrix {
  const height = matrix.length
  const width = matrix[0]?.length ?? 0
  if (height === 0 || width === 0 || matrix.some((row) => row.length !== width)) {
    return clonePixelMatrix(matrix)
  }

  return Array.from({ length: width }, (_, y) =>
    Array.from({ length: height }, (_, x) => matrix[height - 1 - x][y])
  )
}

export function matricesEqual(left: PixelMatrix, right: PixelMatrix) {
  if (left.length !== right.length) {
    return false
  }

  for (let y = 0; y < left.length; y += 1) {
    if (left[y] === right[y]) continue
    if (left[y].length !== right[y].length) {
      return false
    }

    for (let x = 0; x < left[y].length; x += 1) {
      if (left[y][x] !== right[y][x]) {
        return false
      }
    }
  }

  return true
}

// The draft is private to the pointer gesture until commit. Detach each touched row once.
export function paintStrokeCell(
  original: PixelMatrix,
  draft: PixelMatrix,
  x: number,
  y: number,
  code: string | null
) {
  if (draft[y]?.[x] === undefined || draft[y][x] === code) return draft
  const next = draft === original ? original.slice() : draft
  if (next[y] === original[y]) next[y] = original[y].slice()
  next[y][x] = code
  return next
}

export function setPixelCell(
  matrix: PixelMatrix,
  x: number,
  y: number,
  code: string | null
) {
  return paintStrokeCell(matrix, matrix, x, y, code)
}

/** Copy just the changed rows once per edit. Older history entries stay immutable. */
export function replaceSelectedCells(
  matrix: PixelMatrix,
  selected: ReadonlySet<string>,
  code: string | null
) {
  let result = matrix
  for (const key of selected) {
    const separator = key.indexOf(':')
    const x = Number(key.slice(0, separator))
    const y = Number(key.slice(separator + 1))
    result = paintStrokeCell(matrix, result, x, y, code)
  }
  return result
}

export function rasterizeGridLine(
  start: { x: number; y: number },
  end: { x: number; y: number }
) {
  const cells: Array<{ x: number; y: number }> = []
  let x = start.x
  let y = start.y
  const deltaX = Math.abs(end.x - start.x)
  const deltaY = Math.abs(end.y - start.y)
  const stepX = start.x < end.x ? 1 : -1
  const stepY = start.y < end.y ? 1 : -1
  let error = deltaX - deltaY

  while (true) {
    cells.push({ x, y })
    if (x === end.x && y === end.y) break
    const doubledError = error * 2
    if (doubledError > -deltaY) {
      error -= deltaY
      x += stepX
    }
    if (doubledError < deltaX) {
      error += deltaX
      y += stepY
    }
  }

  return cells
}

export function floodFillPixelMatrix(
  matrix: PixelMatrix,
  startX: number,
  startY: number,
  replacement: string | null
) {
  const target = matrix[startY]?.[startX]
  if (target === undefined || target === replacement) {
    return matrix
  }

  const next = clonePixelMatrix(matrix)
  // Fill horizontal spans and queue just one seed per neighbouring span.
  const seeds = [startX, startY]
  while (seeds.length) {
    const y = seeds.pop()!
    const x = seeds.pop()!
    const row = next[y]
    if (row[x] !== target) continue
    let left = x
    let right = x + 1
    while (left > 0 && row[left - 1] === target) left--
    while (right < row.length && row[right] === target) right++
    row.fill(replacement, left, right)
    for (const adjacent of [y - 1, y + 1]) {
      const neighbour = next[adjacent]
      if (!neighbour) continue
      for (let i = left; i < right; i++) {
        if (neighbour[i] === target && (i === left || neighbour[i - 1] !== target)) {
          seeds.push(i, adjacent)
        }
      }
    }
  }

  return next
}

function colorDistance(left: PaletteColor, right: PaletteColor) {
  const red = left.rgb[0] - right.rgb[0]
  const green = left.rgb[1] - right.rgb[1]
  const blue = left.rgb[2] - right.rgb[2]
  return red * red + green * green + blue * blue
}

export function getPresetColors(
  colors: PaletteColor[],
  presets: PalettePresetMap,
  presetKey: string
) {
  const allowedCodes = presets[presetKey]?.codes
  if (!allowedCodes) {
    return colors
  }

  const allowed = new Set(allowedCodes)
  return colors.filter((color) => allowed.has(color.code))
}

export function applyPaletteToPixelMatrix(
  matrix: PixelMatrix,
  colors: PaletteColor[],
  presets: PalettePresetMap,
  presetKey: string
) {
  const paletteByCode = new Map(colors.map((color) => [color.code, color]))
  const candidates = getPresetColors(colors, presets, presetKey)
  const candidateCodes = new Set(candidates.map((color) => color.code))
  const replacements = new Map<string, string>()

  if (candidates.length === 0) {
    return clonePixelMatrix(matrix)
  }

  return matrix.map((row) =>
    row.map((code) => {
      if (!code || candidateCodes.has(code)) {
        return code
      }

      const cached = replacements.get(code)
      if (cached) {
        return cached
      }

      const source = paletteByCode.get(code)
      if (!source) {
        return code
      }

      let closest = candidates[0]
      let closestDistance = colorDistance(source, closest)

      for (let index = 1; index < candidates.length; index += 1) {
        const distance = colorDistance(source, candidates[index])
        if (distance < closestDistance) {
          closest = candidates[index]
          closestDistance = distance
        }
      }

      replacements.set(code, closest.code)
      return closest.code
    })
  )
}

export function resizePixelMatrix(
  matrix: PixelMatrix,
  width: number,
  height: number
) {
  const next = createEmptyPixelMatrix(width, height)
  const sourceWidth = matrix[0]?.length ?? 0
  const sourceHeight = matrix.length
  const copyWidth = Math.min(sourceWidth, width)
  const copyHeight = Math.min(sourceHeight, height)
  const sourceX = Math.max(0, Math.floor((sourceWidth - copyWidth) / 2))
  const sourceY = Math.max(0, Math.floor((sourceHeight - copyHeight) / 2))
  const targetX = Math.max(0, Math.floor((width - copyWidth) / 2))
  const targetY = Math.max(0, Math.floor((height - copyHeight) / 2))

  for (let y = 0; y < copyHeight; y += 1) {
    for (let x = 0; x < copyWidth; x += 1) {
      next[targetY + y][targetX + x] = matrix[sourceY + y][sourceX + x]
    }
  }

  return next
}

export function buildPixelColorSummary(
  matrix: PixelMatrix,
  colors: PaletteColor[]
) {
  return createEditSummary(colors)(matrix).colorSummary
}

/** Editor snapshots share unchanged rows. Keep the histogram local to this document. */
export function createEditSummary(colors: PaletteColor[]) {
  const byCode = new Map(colors.map(color => [color.code, color]))
  const counts = new Map<string, number>()
  let previous: PixelMatrix = []
  let totalBeads = 0

  function adjust(row: PixelMatrix[number], delta: number) {
    for (const code of row) {
      if (code === null) continue
      totalBeads += delta
      const count = (counts.get(code) ?? 0) + delta
      if (count) counts.set(code, count)
      else counts.delete(code)
    }
  }

  return (matrix: PixelMatrix) => {
    const height = Math.max(matrix.length, previous.length)
    for (let y = 0; y < height; y++) {
      if (previous[y] === matrix[y]) continue
      if (previous[y]) adjust(previous[y], -1)
      if (matrix[y]) adjust(matrix[y], 1)
    }
    previous = matrix
    const colorSummary: ColorSummaryItem[] = []
    counts.forEach((count, code) => {
      const color = byCode.get(code)
      if (color && code) colorSummary.push({ ...color, count })
    })
    colorSummary.sort((left, right) => right.count - left.count || left.code.localeCompare(right.code))
    return { colorSummary, totalBeads }
  }
}

export function countPlacedBeads(matrix: PixelMatrix) {
  let count = 0
  for (const row of matrix) {
    for (const code of row) if (code !== null) count++
  }
  return count
}

/** Display-only hardware mask; never overwrite the editable artwork. */
export function maskMutedColors(matrix: PixelMatrix, mutedCodes: readonly string[]): PixelMatrix {
  if (!mutedCodes.length) return matrix
  const muted = new Set(mutedCodes)
  return matrix.map((row) => row.map((code) => code && muted.has(code) ? null : code))
}
