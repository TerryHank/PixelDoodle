import { rgbToRgb565 } from '@/utils/ble-packet'
import type { BlePatternInput } from './types'
import { buildBleV14HighlightFrames, buildBleV14RealtimePatchFrames } from '@/protocols/bead-screen-ble-v1_4'

export interface DeviceProjection {
  width: number
  height: number
  image: Uint8Array
  codes: Array<string | null>
}

export function renderDeviceProjection(input: BlePatternInput, width: number, height: number): DeviceProjection {
  const sourceHeight = input.pixelMatrix.length
  const sourceWidth = input.pixelMatrix[0]?.length ?? 0
  const image = new Uint8Array(width * height * 3)
  const codes = Array<string | null>(width * height).fill(null)
  if (!sourceWidth || !sourceHeight) return { width, height, image, codes }
  const scale = Math.min(1, width / sourceWidth, height / sourceHeight)
  const drawWidth = Math.max(1, Math.floor(sourceWidth * scale))
  const drawHeight = Math.max(1, Math.floor(sourceHeight * scale))
  const left = Math.floor((width - drawWidth) / 2)
  const top = Math.floor((height - drawHeight) / 2)
  const muted = new Set(input.mutedCodes)
  for (let y = 0; y < drawHeight; y += 1) for (let x = 0; x < drawWidth; x += 1) {
    const code = input.pixelMatrix[Math.floor(y * sourceHeight / drawHeight)]?.[Math.floor(x * sourceWidth / drawWidth)] ?? null
    if (!code || muted.has(code)) continue
    const index = (top + y) * width + left + x
    codes[index] = code
    image.set(input.palette[code]?.rgb ?? [255, 255, 255], index * 3)
  }
  return { width, height, image, codes }
}

export function renderDevicePattern(input: BlePatternInput, width: number, height: number) {
  return renderDeviceProjection(input, width, height).image
}

export function buildDeviceProjectionFrames(projection: DeviceProjection) {
  const groups = new Map<string, { rgb: [number, number, number]; points: Array<{ column: number; row: number }> }>()
  projection.codes.forEach((code, index) => {
    const key = code ?? '__empty__'
    const group = groups.get(key) ?? { rgb: [0, 0, 0], points: [] }
    if (code) group.rgb = [projection.image[index * 3], projection.image[index * 3 + 1], projection.image[index * 3 + 2]]
    group.points.push({ column: index % projection.width, row: Math.floor(index / projection.width) })
    groups.set(key, group)
  })
  const frames: Uint8Array[] = []
  for (const group of groups.values()) frames.push(...buildBleV14HighlightFrames({ ...group, continuation: frames.length > 0 }))
  return frames
}

export function buildDeviceHighlightFramesByCode(projection: DeviceProjection, code: string) {
  const points: Array<{ column: number; row: number }> = []
  let rgb: [number, number, number] = [0, 0, 0]
  projection.codes.forEach((item, index) => {
    if (item !== code) return
    if (!points.length) rgb = [projection.image[index * 3], projection.image[index * 3 + 1], projection.image[index * 3 + 2]]
    points.push({ column: index % projection.width, row: Math.floor(index / projection.width) })
  })
  if (!points.length) return []
  const darkest = Math.min(...rgb)
  const brightest = Math.max(...rgb)
  const hardwareRgb: [number, number, number] = brightest <= 64 && brightest - darkest <= 12
    ? [255 - rgb[0], 255 - rgb[1], 255 - rgb[2]]
    : rgb
  return buildBleV14HighlightFrames({ rgb: hardwareRgb, points })
}

// Full highlight projections use one start packet across all colours.
export function buildDeviceDisplayFrames(image: Uint8Array, width: number, previous?: Uint8Array) {
  const groups = new Map<string, { rgb: [number, number, number]; points: Array<{ column: number; row: number }> }>()
  for (let offset = 0; offset < image.length; offset += 3) {
    if (previous && image[offset] === previous[offset] && image[offset + 1] === previous[offset + 1] && image[offset + 2] === previous[offset + 2]) continue
    const rgb: [number, number, number] = [image[offset], image[offset + 1], image[offset + 2]]
    const key = rgb.join(',')
    const group = groups.get(key) ?? { rgb, points: [] }
    const pixel = offset / 3
    group.points.push({ column: pixel % width, row: Math.floor(pixel / width) })
    groups.set(key, group)
  }
  const frames: Uint8Array[] = []
  for (const group of groups.values()) {
    if (previous) frames.push(...buildBleV14RealtimePatchFrames({ effect: 0, ...group }))
    else frames.push(...buildBleV14HighlightFrames({ ...group, continuation: frames.length > 0 }))
  }
  return frames
}

export function decodeRgb565(value: number): [number, number, number] {
  if (value === 0x0001) {
    return [0, 0, 0]
  }
  return [
    Math.round(((value >> 11) & 0x1f) * 255 / 31),
    Math.round(((value >> 5) & 0x3f) * 255 / 63),
    Math.round((value & 0x1f) * 255 / 31)
  ]
}

export function normalizeRgb565Color(color: [number, number, number]) {
  return decodeRgb565(rgbToRgb565(color))
}

export function rgb565PayloadToRgb888(
  payload: Uint8Array,
  targetWidth: number,
  targetHeight: number
) {
  const sourcePixels = payload.length / 2
  const sourceSize = Math.sqrt(sourcePixels)
  if (!Number.isInteger(sourceSize)) {
    throw new Error('待发送图案不是有效的方形 RGB565 数据')
  }

  const output = new Uint8Array(targetWidth * targetHeight * 3)
  for (let row = 0; row < targetHeight; row += 1) {
    const sourceRow = Math.min(sourceSize - 1, Math.floor(row * sourceSize / targetHeight))
    for (let column = 0; column < targetWidth; column += 1) {
      const sourceColumn = Math.min(
        sourceSize - 1,
        Math.floor(column * sourceSize / targetWidth)
      )
      const sourceOffset = (sourceRow * sourceSize + sourceColumn) * 2
      const value = payload[sourceOffset] | (payload[sourceOffset + 1] << 8)
      const outputOffset = (row * targetWidth + column) * 3
      output.set(decodeRgb565(value), outputOffset)
    }
  }
  return output
}

export function getV14HighlightPoints(
  image: Uint8Array,
  width: number,
  height: number,
  color: [number, number, number]
) {
  const points: Array<{ column: number; row: number }> = []
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const offset = (row * width + column) * 3
      if (
        image[offset] === color[0] &&
        image[offset + 1] === color[1] &&
        image[offset + 2] === color[2]
      ) {
        points.push({ column, row })
      }
    }
  }
  return points
}
