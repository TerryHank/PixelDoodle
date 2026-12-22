import type {
  ColorSummaryItem,
  GeneratePatternResponse,
  PaletteColor,
  PalettePresetMap
} from '@/types/api'

import type { LocalGenerateOptions } from './local-generation'
import type { WeappImageRaster } from './weapp-raster-loader'

type Lab = [number, number, number]

interface PaletteState {
  colors: PaletteColor[]
  presets: PalettePresetMap
  labValues: Lab[]
  codeToIndex: Map<string, number>
}

interface GeneratePatternLocalJsInput {
  sourceWidth: number
  sourceHeight: number
  selectionRaster: WeappImageRaster
  midRaster: WeappImageRaster
  options: LocalGenerateOptions
  colors: PaletteColor[]
  presets: PalettePresetMap
}

function linearize(channel: number): number {
  return channel > 0.04045 ? ((channel + 0.055) / 1.055) ** 2.4 : channel / 12.92
}

function xyzToLab([x, y, z]: [number, number, number]): Lab {
  const white: [number, number, number] = [0.95047, 1, 1.08883]
  const delta = 6 / 29
  const delta3 = delta * delta * delta
  const f = (value: number) =>
    value > delta3 ? Math.cbrt(value) : value / (3 * delta * delta) + 4 / 29

  const fx = f(x / white[0])
  const fy = f(y / white[1])
  const fz = f(z / white[2])

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

function rgbToLab(rgb: [number, number, number]): Lab {
  const r = linearize(rgb[0] / 255)
  const g = linearize(rgb[1] / 255)
  const b = linearize(rgb[2] / 255)
  const x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175
  const z = r * 0.0193339 + g * 0.119192 + b * 0.9503041
  return xyzToLab([x, y, z])
}

function labDistance(lhs: Lab, rhs: Lab): number {
  const dl = lhs[0] - rhs[0]
  const da = lhs[1] - rhs[1]
  const db = lhs[2] - rhs[2]
  return Math.sqrt(dl * dl + da * da + db * db)
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function grayscale(rgb: [number, number, number]): number {
  return rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114
}

export function resolveLocalGridSize(
  width: number,
  height: number,
  options: LocalGenerateOptions
) {
  if (options.mode === 'pixel_size') {
    return {
      width: Math.max(16, Math.round(width / Math.max(options.pixel_size || 8, 1))),
      height: Math.max(16, Math.round(height / Math.max(options.pixel_size || 8, 1)))
    }
  }

  return {
    width: Math.max(1, options.grid_width || 48),
    height: Math.max(1, options.grid_height || 48)
  }
}

function cloneRaster(raster: WeappImageRaster): WeappImageRaster {
  return {
    width: raster.width,
    height: raster.height,
    data: new Uint8ClampedArray(raster.data)
  }
}

function applyContrast(raster: WeappImageRaster, amount: number) {
  const { data } = raster
  const histogram = new Array<number>(256).fill(0)
  let accum = 0

  for (let index = 0; index < data.length; index += 4) {
    const gray = clampByte(grayscale([data[index], data[index + 1], data[index + 2]]))
    histogram[gray] += 1
    accum += gray
  }

  const pixelCount = data.length / 4
  const mean = pixelCount ? Math.round(accum / pixelCount) : 127
  let factor = Math.max(0.5, Math.min(1.5, 1 + amount / 100))

  if (amount === 0 && pixelCount) {
    let cumulative = 0
    let p5 = 0
    let p95 = 255
    let foundLow = false
    for (let value = 0; value < histogram.length; value += 1) {
      cumulative += histogram[value]
      if (!foundLow && cumulative >= pixelCount * 0.05) {
        p5 = value
        foundLow = true
      }
      if (cumulative >= pixelCount * 0.95) {
        p95 = value
        break
      }
    }
    const spread = p95 - p5
    factor = spread < 100 ? 1.25 : spread < 160 ? 1.15 : 1.05
  }

  for (let index = 0; index < data.length; index += 4) {
    data[index] = clampByte(mean + (data[index] - mean) * factor)
    data[index + 1] = clampByte(mean + (data[index + 1] - mean) * factor)
    data[index + 2] = clampByte(mean + (data[index + 2] - mean) * factor)
  }
}

function applySaturation(raster: WeappImageRaster, amount: number) {
  const factor = amount === 0
    ? 1.1
    : Math.max(0.5, Math.min(1.5, 1 + amount / 100))
  const { data } = raster

  for (let index = 0; index < data.length; index += 4) {
    const gray = grayscale([data[index], data[index + 1], data[index + 2]])
    data[index] = clampByte(gray + (data[index] - gray) * factor)
    data[index + 1] = clampByte(gray + (data[index + 1] - gray) * factor)
    data[index + 2] = clampByte(gray + (data[index + 2] - gray) * factor)
  }
}

function applySharpness(raster: WeappImageRaster, amount: number) {
  const { width, height, data } = raster
  if (width < 3 || height < 3) {
    return
  }

  const source = new Uint8ClampedArray(data)
  const smooth = new Uint8ClampedArray(source)
  const factor = amount === 0
    ? 1.3
    : Math.max(0, Math.min(2, 1 + amount / 50))
  const kernel = [1, 1, 1, 1, 5, 1, 1, 1, 1]

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const offset = (y * width + x) * 4
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = 0
        let kernelIndex = 0
        for (let kernelY = -1; kernelY <= 1; kernelY += 1) {
          for (let kernelX = -1; kernelX <= 1; kernelX += 1) {
            const sampleOffset = ((y + kernelY) * width + x + kernelX) * 4
            sum += source[sampleOffset + channel] * kernel[kernelIndex]
            kernelIndex += 1
          }
        }
        smooth[offset + channel] = clampByte(sum / 13)
      }
    }
  }

  for (let index = 0; index < data.length; index += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      data[index + channel] = clampByte(
        smooth[index + channel] + factor * (source[index + channel] - smooth[index + channel])
      )
    }
  }
}

function consolidateExtremes(raster: WeappImageRaster) {
  const { data } = raster
  const darkLimit = 80
  const lightLimit = 210

  for (let index = 0; index < data.length; index += 4) {
    const rgb: [number, number, number] = [
      data[index],
      data[index + 1],
      data[index + 2]
    ]
    const luma = grayscale(rgb)
    let factor = 1
    if (luma < darkLimit) {
      factor = luma / darkLimit
    } else if (luma > lightLimit) {
      factor = (255 - luma) / (255 - lightLimit)
    } else {
      continue
    }

    for (let channel = 0; channel < 3; channel += 1) {
      data[index + channel] = clampByte(
        luma + factor * (rgb[channel] - luma)
      )
    }
  }
}

function rasterToPixels(raster: WeappImageRaster): [number, number, number][] {
  const pixels: [number, number, number][] = []

  for (let index = 0; index < raster.data.length; index += 4) {
    if (raster.data[index + 3] === 0) continue
    pixels.push([
      raster.data[index],
      raster.data[index + 1],
      raster.data[index + 2]
    ])
  }

  return pixels
}

function estimateColorCount(
  pixels: [number, number, number][],
  width: number,
  height: number
) {
  if (pixels.length === 0) {
    return 12
  }

  const means = [0, 0, 0]
  for (const rgb of pixels) {
    means[0] += rgb[0]
    means[1] += rgb[1]
    means[2] += rgb[2]
  }

  means[0] /= pixels.length
  means[1] /= pixels.length
  means[2] /= pixels.length

  let totalVariance = 0
  for (const rgb of pixels) {
    totalVariance +=
      ((rgb[0] - means[0]) ** 2 +
        (rgb[1] - means[1]) ** 2 +
        (rgb[2] - means[2]) ** 2) /
      pixels.length
  }

  let count = Math.round(12 + ((totalVariance - 500) * 28) / 3500)
  count = Math.max(12, Math.min(40, count))

  const area = width * height
  if (area > 48 * 48) {
    count = Math.min(40, count + 5)
  }
  if (area < 29 * 29) {
    count = Math.max(12, count - 3)
  }

  return count
}

function buildPaletteState(colors: PaletteColor[], presets: PalettePresetMap): PaletteState {
  return {
    colors,
    presets,
    labValues: colors.map((item) => rgbToLab(item.rgb)),
    codeToIndex: new Map(colors.map((item, index) => [item.code, index]))
  }
}

function allowedPaletteIndices(
  state: PaletteState,
  presetKey: string
): number[] | null {
  const preset = state.presets[presetKey]
  if (!preset || !preset.codes) {
    return null
  }

  return preset.codes
    .map((code) => state.codeToIndex.get(code))
    .filter((index): index is number => typeof index === 'number')
    .sort((lhs, rhs) => lhs - rhs)
}

function closestPaletteIndex(
  rgb: [number, number, number],
  state: PaletteState,
  allowed: number[] | null
) {
  const lab = rgbToLab(rgb)
  const candidates = allowed ?? state.colors.map((_, index) => index)
  let bestIndex = candidates[0] ?? 0
  let bestDistance = Number.POSITIVE_INFINITY

  for (const index of candidates) {
    const distance = labDistance(lab, state.labValues[index])
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = index
    }
  }

  return bestIndex
}

function selectTopColors(
  pixels: [number, number, number][],
  state: PaletteState,
  allowed: number[] | null,
  limit: number
) {
  const counts = new Map<number, number>()

  for (const pixel of pixels) {
    const index = closestPaletteIndex(pixel, state, allowed)
    counts.set(index, (counts.get(index) ?? 0) + 1)
  }

  return [...counts.entries()]
    .sort((lhs, rhs) => rhs[1] - lhs[1] || rhs[0] - lhs[0])
    .slice(0, limit)
    .map(([index]) => index)
    .sort((lhs, rhs) => lhs - rhs)
}

function packRgbKey(rgb: [number, number, number]) {
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]
}

function reduceRgbForPaletteLookup(
  rgb: [number, number, number]
): [number, number, number] {
  return [rgb[0] & ~0b11, rgb[1] & ~0b11, rgb[2] & ~0b11]
}

function rgbDistanceSquared(
  lhs: [number, number, number],
  rhs: [number, number, number]
) {
  const dr = lhs[0] - rhs[0]
  const dg = lhs[1] - rhs[1]
  const db = lhs[2] - rhs[2]
  return dr * dr + dg * dg + db * db
}

function createSubPaletteMatcher(colors: PaletteColor[]) {
  const cache = new Map<number, number>()

  return (rgb: [number, number, number]) => {
    const reduced = reduceRgbForPaletteLookup(rgb)
    const key = packRgbKey(reduced)
    const cached = cache.get(key)
    if (typeof cached === 'number') {
      return cached
    }

    let bestIndex = 0
    let bestDistance = Number.POSITIVE_INFINITY

    for (let index = 0; index < colors.length; index += 1) {
      const distance = rgbDistanceSquared(reduced, colors[index].rgb)
      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = index
      }
    }

    cache.set(key, bestIndex)
    return bestIndex
  }
}

function quantizePixels(
  raster: WeappImageRaster,
  subPalette: PaletteColor[],
  dithering: boolean,
  matcher?: (rgb: [number, number, number]) => number
) {
  const { width, height, data } = raster
  const working = new Float64Array(width * height * 3)
  const alpha = new Uint8Array(width * height)
  const closestSubpaletteIndex = matcher ?? createSubPaletteMatcher(subPalette)

  for (let rgbaIndex = 0, rgbIndex = 0; rgbaIndex < data.length; rgbaIndex += 4, rgbIndex += 3) {
    working[rgbIndex] = data[rgbaIndex]
    working[rgbIndex + 1] = data[rgbaIndex + 1]
    working[rgbIndex + 2] = data[rgbaIndex + 2]
    alpha[rgbIndex / 3] = data[rgbaIndex + 3]
  }

  const result = new Array<number>(width * height)

  const diffuse = (
    x: number,
    y: number,
    error: [number, number, number],
    weight: number
  ) => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return
    }
    if (alpha[y * width + x] === 0) return

    const offset = (y * width + x) * 3
    working[offset] += error[0] * weight
    working[offset + 1] += error[1] * weight
    working[offset + 2] += error[2] * weight
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[y * width + x] === 0) {
        result[y * width + x] = -1
        continue
      }
      const offset = (y * width + x) * 3
      const oldPixel: [number, number, number] = [
        clampByte(working[offset]),
        clampByte(working[offset + 1]),
        clampByte(working[offset + 2])
      ]
      const localIndex = closestSubpaletteIndex(oldPixel)
      result[y * width + x] = localIndex

      if (!dithering) {
        continue
      }

      const nextRgb = subPalette[localIndex].rgb
      const error: [number, number, number] = [
        oldPixel[0] - nextRgb[0],
        oldPixel[1] - nextRgb[1],
        oldPixel[2] - nextRgb[2]
      ]

      diffuse(x + 1, y, error, 7 / 16)
      diffuse(x - 1, y + 1, error, 3 / 16)
      diffuse(x, y + 1, error, 5 / 16)
      diffuse(x + 1, y + 1, error, 1 / 16)
    }
  }

  return result
}

function poolToMatrix(
  quantized: number[],
  subPaletteIndices: number[],
  gridWidth: number,
  gridHeight: number
) {
  const matrix: (number | null)[][] = []
  const pooledWidth = gridWidth * 4

  for (let y = 0; y < gridHeight; y += 1) {
    const row: (number | null)[] = []

    for (let x = 0; x < gridWidth; x += 1) {
      const counts = new Map<number, number>()

      for (let sampleY = 0; sampleY < 4; sampleY += 1) {
        for (let sampleX = 0; sampleX < 4; sampleX += 1) {
          const pooledIndex = (y * 4 + sampleY) * pooledWidth + (x * 4 + sampleX)
          const localIndex = quantized[pooledIndex]
          if (localIndex < 0) continue
          counts.set(localIndex, (counts.get(localIndex) ?? 0) + 1)
        }
      }

      const winner = [...counts.entries()].sort(
        (lhs, rhs) => rhs[1] - lhs[1] || lhs[0] - rhs[0]
      )[0]

      row.push(winner ? subPaletteIndices[winner[0]] : null)
    }

    matrix.push(row)
  }

  return matrix
}

function applyRemap(
  matrix: (number | null)[][],
  remap: Map<number, number>
) {
  if (remap.size === 0) {
    return
  }

  for (const row of matrix) {
    for (let index = 0; index < row.length; index += 1) {
      const value = row[index]
      if (value === null) {
        continue
      }
      const next = remap.get(value)
      if (typeof next === 'number') {
        row[index] = next
      }
    }
  }
}

function collectNeighbors(
  matrix: (number | null)[][],
  x: number,
  y: number
) {
  const neighbors: number[] = []
  const height = matrix.length
  const width = matrix[0]?.length ?? 0

  if (y > 0 && matrix[y - 1][x] !== null) {
    neighbors.push(matrix[y - 1][x] as number)
  }
  if (y + 1 < height && matrix[y + 1][x] !== null) {
    neighbors.push(matrix[y + 1][x] as number)
  }
  if (x > 0 && matrix[y][x - 1] !== null) {
    neighbors.push(matrix[y][x - 1] as number)
  }
  if (x + 1 < width && matrix[y][x + 1] !== null) {
    neighbors.push(matrix[y][x + 1] as number)
  }

  return neighbors
}

function mostCommonNeighbor(values: number[]) {
  const counts = new Map<number, number>()
  const firstSeen = new Map<number, number>()

  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]
    counts.set(value, (counts.get(value) ?? 0) + 1)
    if (!firstSeen.has(value)) {
      firstSeen.set(value, index)
    }
  }

  return [...counts.entries()]
    .sort((lhs, rhs) => {
      const countDelta = rhs[1] - lhs[1]
      if (countDelta !== 0) {
        return countDelta
      }

      return (
        (firstSeen.get(lhs[0]) ?? Number.MAX_SAFE_INTEGER) -
        (firstSeen.get(rhs[0]) ?? Number.MAX_SAFE_INTEGER)
      )
    })[0]?.[0] ?? values[0]
}

function cleanupRareColors(
  matrix: (number | null)[][],
  state: PaletteState,
  totalPixels: number,
  minRatio: number
) {
  const frequencies = new Map<number, number>()

  for (const row of matrix) {
    for (const value of row) {
      if (value !== null) {
        frequencies.set(value, (frequencies.get(value) ?? 0) + 1)
      }
    }
  }

  const minCount = Math.max(2, Math.floor(totalPixels * minRatio))
  const kept = [...frequencies.entries()]
    .filter(([, count]) => count >= minCount)
    .map(([value]) => value)

  if (kept.length === 0) {
    return
  }

  const keptSet = new Set(kept)
  const remap = new Map<number, number>()

  for (const rare of frequencies.keys()) {
    if (keptSet.has(rare)) {
      continue
    }

    let replacement = kept[0]
    let bestDistance = Number.POSITIVE_INFINITY

    for (const candidate of kept) {
      const distance = labDistance(state.labValues[rare], state.labValues[candidate])
      if (distance < bestDistance) {
        bestDistance = distance
        replacement = candidate
      }
    }

    remap.set(rare, replacement)
  }

  applyRemap(matrix, remap)
}

function mergeSimilarColors(
  matrix: (number | null)[][],
  state: PaletteState,
  threshold: number
) {
  const frequencies = new Map<number, number>()

  for (const row of matrix) {
    for (const value of row) {
      if (value !== null) {
        frequencies.set(value, (frequencies.get(value) ?? 0) + 1)
      }
    }
  }

  const ordered = [...frequencies.entries()]
    .sort((lhs, rhs) => rhs[1] - lhs[1] || lhs[0] - rhs[0])
    .map(([value]) => value)

  const replaced = new Set<number>()
  const remap = new Map<number, number>()

  for (let index = 0; index < ordered.length; index += 1) {
    const current = ordered[index]
    if (replaced.has(current)) {
      continue
    }

    for (let lowerIndex = index + 1; lowerIndex < ordered.length; lowerIndex += 1) {
      const lower = ordered[lowerIndex]
      if (replaced.has(lower)) {
        continue
      }

      if (labDistance(state.labValues[current], state.labValues[lower]) < threshold) {
        replaced.add(lower)
        remap.set(lower, current)
      }
    }
  }

  applyRemap(matrix, remap)
}

function capMaxColors(
  matrix: (number | null)[][],
  state: PaletteState,
  maxColors: number
) {
  const frequencies = new Map<number, number>()

  for (const row of matrix) {
    for (const value of row) {
      if (value !== null) {
        frequencies.set(value, (frequencies.get(value) ?? 0) + 1)
      }
    }
  }

  if (frequencies.size <= maxColors) {
    return
  }

  const ranked = [...frequencies.entries()].sort(
    (lhs, rhs) => rhs[1] - lhs[1] || lhs[0] - rhs[0]
  )
  const kept = ranked.slice(0, maxColors).map(([value]) => value)
  const remap = new Map<number, number>()

  for (const [removed] of ranked.slice(maxColors)) {
    let replacement = kept[0]
    let bestDistance = Number.POSITIVE_INFINITY

    for (const candidate of kept) {
      const distance = labDistance(state.labValues[removed], state.labValues[candidate])
      if (distance < bestDistance) {
        bestDistance = distance
        replacement = candidate
      }
    }

    remap.set(removed, replacement)
  }

  applyRemap(matrix, remap)
}

function smoothEdges(matrix: (number | null)[][], state: PaletteState) {
  const snapshot = matrix.map((row) => [...row])
  const height = snapshot.length
  const width = snapshot[0]?.length ?? 0

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const current = snapshot[y][x]
      if (current === null) {
        continue
      }

      const neighbors = collectNeighbors(snapshot, x, y)
      if (neighbors.length === 0 || neighbors.some((value) => value === current)) {
        continue
      }

      const replacement = mostCommonNeighbor(neighbors)
      if (labDistance(state.labValues[current], state.labValues[replacement]) > 30) {
        continue
      }

      matrix[y][x] = replacement
    }
  }
}

function removeBackground(matrix: (number | null)[][]) {
  const height = matrix.length
  const width = matrix[0]?.length ?? 0
  if (!height || !width) {
    return
  }

  const border: number[] = []
  for (let x = 0; x < width; x += 1) {
    if (matrix[0][x] !== null) {
      border.push(matrix[0][x] as number)
    }
    if (height > 1 && matrix[height - 1][x] !== null) {
      border.push(matrix[height - 1][x] as number)
    }
  }
  for (let y = 1; y < height - 1; y += 1) {
    if (matrix[y][0] !== null) {
      border.push(matrix[y][0] as number)
    }
    if (width > 1 && matrix[y][width - 1] !== null) {
      border.push(matrix[y][width - 1] as number)
    }
  }

  if (!border.length) {
    return
  }

  const background = mostCommonNeighbor(border)

  if (typeof background !== 'number') {
    return
  }

  const queue: Array<[number, number]> = []
  const visited = new Set<string>()

  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return
    }

    const key = `${x},${y}`
    if (visited.has(key) || matrix[y][x] !== background) {
      return
    }

    visited.add(key)
    queue.push([x, y])
  }

  for (let x = 0; x < width; x += 1) {
    push(x, 0)
    push(x, height - 1)
  }

  for (let y = 0; y < height; y += 1) {
    push(0, y)
    push(width - 1, y)
  }

  while (queue.length) {
    const [x, y] = queue.shift()!
    matrix[y][x] = null
    push(x + 1, y)
    push(x - 1, y)
    push(x, y + 1)
    push(x, y - 1)
  }
}

function renderMatrixAndSummary(
  matrix: (number | null)[][],
  colors: PaletteColor[]
): Pick<
  GeneratePatternResponse,
  'pixel_matrix' | 'color_summary' | 'total_beads'
> {
  const counts = new Map<string, number>()
  const firstSeen = new Map<string, number>()
  const order: string[] = []
  let totalBeads = 0

  const pixelMatrix = matrix.map((row) =>
    row.map((index) => {
      if (index === null) {
        return null
      }

      const color = colors[index]
      if (!counts.has(color.code)) {
        firstSeen.set(color.code, order.length)
        order.push(color.code)
      }

      counts.set(color.code, (counts.get(color.code) ?? 0) + 1)
      totalBeads += 1
      return color.code
    })
  )

  const colorSummary: ColorSummaryItem[] = [...counts.entries()]
    .sort(
      (lhs, rhs) =>
        rhs[1] - lhs[1] ||
        (firstSeen.get(lhs[0]) ?? 0) - (firstSeen.get(rhs[0]) ?? 0)
    )
    .map(([code, count]) => {
      const color = colors.find((item) => item.code === code)!
      return {
        code,
        name: color.name,
        name_zh: color.name_zh,
        hex: color.hex,
        rgb: color.rgb,
        count
      }
    })

  return {
    pixel_matrix: pixelMatrix,
    color_summary: colorSummary,
    total_beads: totalBeads
  }
}

// Sample first, then map colour: no frequency filter or palette voting in faithful mode.
export function sampleFaithfulRaster(raster: WeappImageRaster, width: number, height: number, pixelArt: boolean): WeappImageRaster {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      if (pixelArt) {
        for (let channel = 0; channel < 4; channel++) {
          data[offset + channel] = raster.data[((y * 4 + 2) * raster.width + x * 4 + 2) * 4 + channel]
        }
        continue
      }
      let alphaSum = 0
      const weightedRgb = [0, 0, 0]
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
        const sample = ((y * 4 + sy) * raster.width + x * 4 + sx) * 4
        const sampleAlpha = raster.data[sample + 3]
        alphaSum += sampleAlpha
        for (let channel = 0; channel < 3; channel++) {
          weightedRgb[channel] += raster.data[sample + channel] * sampleAlpha
        }
      }
      if (alphaSum > 0) {
        for (let channel = 0; channel < 3; channel++) {
          data[offset + channel] = Math.round(weightedRgb[channel] / alphaSum)
        }
      }
      data[offset + 3] = Math.round(alphaSum / 16)
    }
  }
  return { width, height, data }
}

function faithfulMatrix(raster: WeappImageRaster, grid: { width: number; height: number }, options: LocalGenerateOptions, state: PaletteState) {
  const adjusted = cloneRaster(raster)
  if (options.contrast !== 0) applyContrast(adjusted, options.contrast)
  if (options.saturation !== 0) applySaturation(adjusted, options.saturation)
  if (options.sharpness !== 0) applySharpness(adjusted, options.sharpness)
  const allowed = allowedPaletteIndices(state, options.palette_preset) ?? state.colors.map((_, index) => index)
  if (!allowed.length) throw new Error('所选颜色套餐没有可用颜色')
  const cache = new Map<number, number>()
  const matcher = (rgb: [number, number, number]) => {
    const key = packRgbKey(rgb)
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    const lab = rgbToLab(rgb)
    let best = 0, distance = Infinity
    allowed.forEach((index, localIndex) => {
      const candidate = labDistance(lab, state.labValues[index])
      if (candidate < distance) { distance = candidate; best = localIndex }
    })
    cache.set(key, best)
    return best
  }
  const edges = options.detail_mode === 'edges' && !options.preserve_detail
  const samples = edges ? sampleEdgePreservingRaster(adjusted, grid.width, grid.height) : sampleFaithfulRaster(adjusted, grid.width, grid.height, Boolean(options.preserve_detail))
  const mapped = quantizePixels(samples, allowed.map(index => state.colors[index]), options.use_dithering, matcher)
  const labels = mapped.map(index => index < 0 ? null : allowed[index] ?? null)
  if (edges && !options.use_dithering) refineEdgeColors(samples, labels, allowed, state)
  return Array.from({ length: grid.height }, (_, y) => labels.slice(y * grid.width, (y + 1) * grid.width))
}

export function sampleEdgePreservingRaster(raster: WeappImageRaster, width: number, height: number): WeappImageRaster {
  const result = sampleFaithfulRaster(raster, width, height, false)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (result.data[(y * width + x) * 4 + 3] === 0) continue
    const guide = [0, 0, 0]
    let guideWeight = 0
    for (let sy = 1; sy <= 2; sy++) for (let sx = 1; sx <= 2; sx++) {
      const p = ((y * 4 + sy) * raster.width + x * 4 + sx) * 4
      const weight = raster.data[p + 3] / 255
      guideWeight += weight
      for (let c = 0; c < 3; c++) guide[c] += raster.data[p + c] * weight
    }
    if (guideWeight === 0) continue
    for (let c = 0; c < 3; c++) guide[c] /= guideWeight
    let total = 0
    const sum = [0, 0, 0]
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const p = ((y * 4 + sy) * raster.width + x * 4 + sx) * 4
      if (raster.data[p + 3] === 0) continue
      const distance = (raster.data[p] - guide[0]) ** 2 + (raster.data[p + 1] - guide[1]) ** 2 + (raster.data[p + 2] - guide[2]) ** 2
      const weight = Math.exp(-((sx - 1.5) ** 2 + (sy - 1.5) ** 2) / 1.8 - distance / (2 * 48 * 48)) * raster.data[p + 3] / 255
      total += weight
      for (let c = 0; c < 3; c++) sum[c] += weight * raster.data[p + c]
    }
    // Convex blend: retain anti-aliasing, without sharpening overshoot or invented RGB extrema.
    for (let c = 0; c < 3; c++) {
      const p = (y * width + x) * 4 + c
      result.data[p] = Math.round(.35 * result.data[p] + .65 * sum[c] / total)
    }
  }
  return result
}

function refineEdgeColors(samples: WeappImageRaster, labels: (number | null)[], allowed: number[], state: PaletteState) {
  const { width, height, data } = samples
  const targets = labels.map((_, i) => rgbToLab([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]))
  const neighbours = (i: number) => labels[i] === null ? [] : [i % width > 0 ? i - 1 : -1, i % width < width - 1 ? i + 1 : -1, i >= width ? i - width : -1, i < width * (height - 1) ? i + width : -1].filter(j => j >= 0 && labels[j] !== null && Math.abs(targets[i][0] - targets[j][0]) >= 4)
  const edges = labels.map((_, i) => neighbours(i))
  const cache = new Map<number, Array<{ index: number; distance: number }>>()
  const candidates = labels.map((_, i) => {
    if (labels[i] === null || !edges[i].length) return []
    const key = packRgbKey([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]])
    const cached = cache.get(key)
    if (cached) return cached
    const best: Array<{ index: number; distance: number }> = []
    for (const index of allowed) {
      const distance = labDistance(targets[i], state.labValues[index])
      if (best.length === 8 && distance >= best[7].distance) continue
      const position = best.findIndex(item => distance < item.distance)
      best.splice(position < 0 ? best.length : position, 0, { index, distance })
      if (best.length > 8) best.pop()
    }
    const bounded = best.filter(item => item.distance <= best[0].distance + 4)
    cache.set(key, bounded)
    return bounded
  })
  for (let pass = 0; pass < 3; pass++) {
    let changed = false
    for (let parity = 0; parity < 2; parity++) for (let i = 0; i < labels.length; i++) {
      if ((i % width + Math.floor(i / width)) % 2 !== parity || !candidates[i].length) continue
      let score = Infinity, best = labels[i]
      for (const candidate of candidates[i]) {
        let energy = candidate.distance ** 2
        for (const j of edges[i]) {
          const neighbour = labels[j]
          if (neighbour === null) continue
          energy += .8 * ((state.labValues[candidate.index][0] - state.labValues[neighbour][0]) - (targets[i][0] - targets[j][0])) ** 2
        }
        if (energy < score) { score = energy; best = candidate.index }
      }
      if (labels[i] !== best) { labels[i] = best; changed = true }
    }
    if (!changed) break
  }
}

export const __localGenerationJsInternals = {
  rgbToLab,
  labDistance,
  applyContrast,
  applySaturation,
  applySharpness,
  consolidateExtremes,
  buildPaletteState,
  cleanupRareColors,
  mergeSimilarColors,
  capMaxColors,
  smoothEdges,
  removeBackground,
  reduceRgbForPaletteLookup,
  rgbDistanceSquared
}

export function generatePatternLocalJs({
  sourceWidth,
  sourceHeight,
  selectionRaster,
  midRaster,
  options,
  colors,
  presets
}: GeneratePatternLocalJsInput): Pick<
  GeneratePatternResponse,
  'grid_size' | 'pixel_matrix' | 'color_summary' | 'total_beads' | 'preview_image'
> {
  const paletteState = buildPaletteState(colors, presets)
  const grid = resolveLocalGridSize(sourceWidth, sourceHeight, options)

  if (options.color_mode === 'faithful') {
    const matrix = faithfulMatrix(midRaster, grid, options, paletteState)
    if (options.similarity_threshold > 0) mergeSimilarColors(matrix, paletteState, options.similarity_threshold)
    if (options.max_colors > 0) capMaxColors(matrix, paletteState, options.max_colors)
    if (options.remove_bg) removeBackground(matrix)
    const rendered = renderMatrixAndSummary(matrix, colors)
    return { grid_size: grid, ...rendered, preview_image: '' }
  }

  const adjustedSelection = cloneRaster(selectionRaster)
  if (!options.preserve_detail || options.contrast !== 0) {
    applyContrast(adjustedSelection, options.contrast)
  }
  if (!options.preserve_detail || options.saturation !== 0) {
    applySaturation(adjustedSelection, options.saturation)
  }
  if (!options.preserve_detail || options.sharpness !== 0) {
    applySharpness(adjustedSelection, options.sharpness)
  }
  if (!options.preserve_detail) {
    consolidateExtremes(adjustedSelection)
  }

  const selectionPixels = rasterToPixels(adjustedSelection)
  const allowed = allowedPaletteIndices(paletteState, options.palette_preset)
  const paletteLimit =
    options.max_colors > 0
      ? Math.min(options.max_colors, allowed?.length ?? colors.length)
      : estimateColorCount(selectionPixels, grid.width, grid.height)

  const subPaletteIndices = selectTopColors(
    selectionPixels,
    paletteState,
    allowed,
    paletteLimit
  )
  const subPalette = subPaletteIndices.map((index) => colors[index])

  const adjustedMid = cloneRaster(midRaster)
  if (!options.preserve_detail || options.contrast !== 0) {
    applyContrast(adjustedMid, options.contrast)
  }
  if (!options.preserve_detail || options.saturation !== 0) {
    applySaturation(adjustedMid, options.saturation)
  }
  if (!options.preserve_detail || options.sharpness !== 0) {
    applySharpness(adjustedMid, options.sharpness)
  }
  if (!options.preserve_detail) {
    consolidateExtremes(adjustedMid)
  }

  const quantized = quantizePixels(
    adjustedMid,
    subPalette,
    options.use_dithering
  )
  const matrix = poolToMatrix(
    quantized,
    subPaletteIndices,
    grid.width,
    grid.height
  )
  const totalPixels = grid.width * grid.height

  if (!options.preserve_detail) {
    cleanupRareColors(matrix, paletteState, totalPixels, 0.005)
  }

  if (options.similarity_threshold > 0) {
    mergeSimilarColors(matrix, paletteState, options.similarity_threshold)
  }

  if (options.max_colors > 0) {
    capMaxColors(matrix, paletteState, options.max_colors)
  }

  if (!options.preserve_detail) {
    smoothEdges(matrix, paletteState)
  }

  if (options.remove_bg) {
    removeBackground(matrix)
  }

  const rendered = renderMatrixAndSummary(matrix, colors)

  return {
    grid_size: grid,
    pixel_matrix: rendered.pixel_matrix,
    color_summary: rendered.color_summary,
    total_beads: rendered.total_beads,
    preview_image: ''
  }
}
