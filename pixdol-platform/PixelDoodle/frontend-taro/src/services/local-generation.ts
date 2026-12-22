import type {
  GeneratePatternResponse,
  PaletteColor,
  PalettePresetMap
} from '@/types/api'
import { getRuntimeEnv } from '@/utils/runtime-env'

import {
  generatePatternLocalJs,
  resolveLocalGridSize
} from './local-generation-js'
import { getWeappRasterLoader } from './weapp-raster-loader'
import { normalizeWeappAssetPath } from '@/utils/weapp-upload'

const LOCAL_GENERATION_WORKER_URL = '/static/local-processing/wasm-worker.js'
const LOCAL_GENERATION_TIMEOUT_MS = 60000

export type GenerateTransportMode = 'local-wasm' | 'local-js' | 'server-http'

export interface LocalPaletteData {
  colors: PaletteColor[]
  presets: PalettePresetMap
}

export interface LocalGenerateOptions {
  mode: string
  grid_width: number
  grid_height: number
  led_size: number
  pixel_size: number
  use_dithering: boolean
  palette_preset: string
  max_colors: number
  similarity_threshold: number
  remove_bg: boolean
  contrast: number
  saturation: number
  sharpness: number
  preserve_detail?: boolean
  color_mode?: 'faithful' | 'legacy'
  detail_mode?: 'edges' | 'balanced'
}

interface WorkerRequest {
  id: string
  bytes: ArrayBuffer
  options: LocalGenerateOptions
}

interface WorkerSuccessResponse {
  id: string
  ok: true
  result: Omit<GeneratePatternResponse, 'session_id' | 'palette_preset'>
}

interface WorkerErrorResponse {
  id: string
  ok: false
  error?: string
}

type WorkerResponse = WorkerSuccessResponse | WorkerErrorResponse

interface PendingRequest {
  resolve: (value: GeneratePatternResponse) => void
  reject: (error: Error) => void
  timeoutId: ReturnType<typeof setTimeout>
  options: LocalGenerateOptions
}

let localGenerationWorker: Worker | null = null
const pendingRequests = new Map<string, PendingRequest>()

function disposeLocalGenerationWorker(error: Error) {
  const worker = localGenerationWorker
  localGenerationWorker = null
  worker?.terminate()

  for (const pending of pendingRequests.values()) {
    clearTimeout(pending.timeoutId)
    pending.reject(error)
  }
  pendingRequests.clear()
}

function createSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `local-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function getLocalGenerationUnavailableReason() {
  const runtime = getRuntimeEnv()

  if (runtime === 'weapp') {
    if (!getWeappRasterLoader()) {
      return '当前微信小程序本地生成画布尚未就绪，请稍后重试。'
    }

    return null
  }

  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return '当前浏览器环境不支持本地生成 Worker。'
  }

  if (typeof WebAssembly === 'undefined') {
    return '当前浏览器环境未提供 WebAssembly，本地生成不可用。'
  }

  return null
}

export function isLocalGenerationAvailable() {
  return getLocalGenerationUnavailableReason() == null
}

export function buildLocalGenerateOptions(fields: Record<string, string>): LocalGenerateOptions {
  return {
    mode: fields.mode ?? 'fixed_grid',
    grid_width: Number.parseInt(fields.grid_width ?? '48', 10) || 48,
    grid_height: Number.parseInt(fields.grid_height ?? '48', 10) || 48,
    led_size: Number.parseInt(fields.led_size ?? '64', 10) || 64,
    pixel_size: Number.parseInt(fields.pixel_size ?? '8', 10) || 8,
    use_dithering:
      String(fields.use_dithering ?? 'false').toLowerCase() === 'true',
    palette_preset: fields.palette_preset ?? '221',
    max_colors: Number.parseInt(fields.max_colors ?? '0', 10) || 0,
    similarity_threshold:
      Number.parseInt(fields.similarity_threshold ?? '0', 10) || 0,
    remove_bg: String(fields.remove_bg ?? 'false').toLowerCase() === 'true',
    contrast: Number(fields.contrast ?? '0') || 0,
    saturation: Number(fields.saturation ?? '0') || 0,
    sharpness: Number(fields.sharpness ?? '0') || 0,
    ...(fields.color_mode ? { color_mode: fields.color_mode === 'faithful' ? 'faithful' as const : 'legacy' as const } : {}),
    ...(fields.detail_mode ? { detail_mode: fields.detail_mode === 'edges' ? 'edges' as const : 'balanced' as const } : {}),
    preserve_detail:
      String(fields.preserve_detail ?? 'false').toLowerCase() === 'true'
  }
}

export function normalizeGeneratePatternResponse(
  data: Partial<GeneratePatternResponse> &
    Record<string, unknown>,
  palettePreset: string
): GeneratePatternResponse {
  const colorSummary = Array.isArray(data.color_summary)
    ? data.color_summary.map((entry) => ({
        code: String(entry?.code ?? ''),
        count: Number(entry?.count ?? 0),
        hex: String(entry?.hex ?? ''),
        name: String(entry?.name ?? ''),
        name_zh: String(entry?.name_zh ?? ''),
        rgb:
          Array.isArray(entry?.rgb) && entry.rgb.length === 3
            ? [
                Number(entry.rgb[0] ?? 0),
                Number(entry.rgb[1] ?? 0),
                Number(entry.rgb[2] ?? 0)
              ] as [number, number, number]
            : [0, 0, 0]
      }))
    : []

  return {
    session_id: String(data.session_id || createSessionId()),
    grid_size: {
      width: Number((data.grid_size as { width?: unknown } | undefined)?.width ?? 0),
      height: Number((data.grid_size as { height?: unknown } | undefined)?.height ?? 0)
    },
    pixel_matrix: Array.isArray(data.pixel_matrix)
      ? data.pixel_matrix.map((row) =>
          Array.isArray(row) ? row.map((cell) => (cell == null ? null : String(cell))) : []
        )
      : [],
    color_summary: colorSummary,
    total_beads: Number(data.total_beads ?? 0),
    palette_preset: String(data.palette_preset || palettePreset || '221'),
    preview_image: String(data.preview_image || '')
  }
}

export function validateLocalGenerationGrid(
  response: GeneratePatternResponse,
  options: LocalGenerateOptions
) {
  if (options.mode !== 'fixed_grid') {
    return response
  }

  const expectedWidth = Math.max(1, options.grid_width)
  const expectedHeight = Math.max(1, options.grid_height)
  const hasExpectedMatrixShape =
    response.pixel_matrix.length === expectedHeight &&
    response.pixel_matrix.every((row) => row.length === expectedWidth)
  const hasExpectedGridSize =
    response.grid_size.width === expectedWidth &&
    response.grid_size.height === expectedHeight

  if (!hasExpectedGridSize || !hasExpectedMatrixShape) {
    const matrixWidth = response.pixel_matrix[0]?.length ?? 0
    const matrixHeight = response.pixel_matrix.length
    throw new Error(
      `本地图案尺寸不匹配：期望 ${expectedWidth}×${expectedHeight}，响应 ${response.grid_size.width}×${response.grid_size.height}，矩阵 ${matrixWidth}×${matrixHeight}`
    )
  }

  return response
}

function ensureLocalGenerationWorker() {
  if (!isLocalGenerationAvailable()) {
    throw new Error('Local generation is unavailable')
  }

  if (localGenerationWorker) {
    return localGenerationWorker
  }

  const worker = new Worker(LOCAL_GENERATION_WORKER_URL, { type: 'module' })

  worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const { id } = event.data || {}
    if (!id) {
      return
    }

    const pending = pendingRequests.get(id)
    if (!pending) {
      return
    }

    pendingRequests.delete(id)
    clearTimeout(pending.timeoutId)

    if (!event.data.ok) {
      pending.reject(new Error(event.data.error || 'Local generation failed'))
      return
    }

    try {
      pending.resolve(
        validateLocalGenerationGrid(
          normalizeGeneratePatternResponse(
            event.data.result,
            pending.options.palette_preset
          ),
          pending.options
        )
      )
    } catch (error) {
      pending.reject(error instanceof Error ? error : new Error('本地图案尺寸校验失败'))
    }
  })

  worker.addEventListener('error', (event) => {
    console.error('Local generation worker crashed:', event)
    disposeLocalGenerationWorker(new Error('本地生成 Worker 加载失败'))
  })

  worker.addEventListener('messageerror', () => {
    disposeLocalGenerationWorker(new Error('本地生成 Worker 返回了无效数据'))
  })

  localGenerationWorker = worker
  return worker
}

async function generatePatternLocallyForWeapp(
  filePath: string,
  fields: Record<string, string>,
  paletteData?: LocalPaletteData
) {
  const rasterLoader = getWeappRasterLoader()
  if (!rasterLoader) {
    throw new Error('当前微信小程序本地生成画布尚未就绪，请稍后重试。')
  }

  if (!paletteData || paletteData.colors.length === 0) {
    throw new Error('调色板尚未加载完成，请稍后重试。')
  }

  const Taro = (await import('@tarojs/taro')).default
  if (typeof Taro.getImageInfo !== 'function') {
    throw new Error('当前微信小程序环境不支持本地图像解析')
  }

  const normalizedFilePath = normalizeWeappAssetPath(filePath)
  const imageInfo = await Taro.getImageInfo({
    src: normalizedFilePath
  })
  const options = buildLocalGenerateOptions(fields)
  const grid = resolveLocalGridSize(
    Number(imageInfo.width || 0),
    Number(imageInfo.height || 0),
    options
  )

  const faithfulRaster = options.color_mode === 'faithful'
    ? await rasterLoader.loadRaster(normalizedFilePath, grid.width * 4, grid.height * 4, { smoothing: !options.preserve_detail })
    : null
  const [selectionRaster, midRaster] = faithfulRaster ? [faithfulRaster, faithfulRaster] : await Promise.all([
    rasterLoader.loadRaster(normalizedFilePath, 120, 120),
    rasterLoader.loadRaster(
      normalizedFilePath,
      Math.max(1, grid.width * 4),
      Math.max(1, grid.height * 4)
    )
  ])

  return validateLocalGenerationGrid(
    normalizeGeneratePatternResponse(
      generatePatternLocalJs({
        sourceWidth: Number(imageInfo.width || 0),
        sourceHeight: Number(imageInfo.height || 0),
        selectionRaster,
        midRaster,
        options,
        colors: paletteData.colors,
        presets: paletteData.presets
      }),
      fields.palette_preset ?? '221'
    ),
    options
  )
}

async function generatePatternLocallyForH5(
  filePath: string,
  fields: Record<string, string>
) {
  const response = await fetch(filePath)
  if (!response.ok) {
    throw new Error('图片读取失败')
  }

  const bytes = await response.arrayBuffer()
  const requestId = createSessionId()
  const options = buildLocalGenerateOptions(fields)
  const worker = ensureLocalGenerationWorker()

  return await new Promise<GeneratePatternResponse>((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      disposeLocalGenerationWorker(new Error('本地生成超时，已切换兼容模式'))
    }, LOCAL_GENERATION_TIMEOUT_MS)

    pendingRequests.set(requestId, {
      resolve,
      reject,
      timeoutId,
      options
    })

    const payload: WorkerRequest = {
      id: requestId,
      bytes,
      options
    }

    try {
      worker.postMessage(payload, [payload.bytes])
    } catch {
      disposeLocalGenerationWorker(new Error('本地生成 Worker 启动失败'))
    }
  })
}

function loadBrowserImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('兼容模式无法解码图片'))
    image.src = url
  })
}

function drawImageRaster(
  image: HTMLImageElement,
  width: number,
  height: number,
  smoothing = true
) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    throw new Error('当前浏览器无法读取图片像素')
  }
  context.imageSmoothingEnabled = smoothing
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
  return {
    width: canvas.width,
    height: canvas.height,
    data: imageData.data
  }
}

async function generatePatternLocallyForH5Js(
  filePath: string,
  fields: Record<string, string>,
  paletteData?: LocalPaletteData
) {
  if (!paletteData || paletteData.colors.length === 0) {
    throw new Error('调色板尚未加载完成，无法启用兼容模式')
  }

  // Android WebView can display a blob URL even when fetch(blobUrl) is rejected.
  // Decode the already-local image directly so compatibility mode stays offline.
  const image = await loadBrowserImage(filePath)
  const options = buildLocalGenerateOptions(fields)
  const grid = resolveLocalGridSize(image.width, image.height, options)
  const result = generatePatternLocalJs({
    sourceWidth: image.width,
    sourceHeight: image.height,
    selectionRaster: drawImageRaster(image, 120, 120),
    midRaster: drawImageRaster(image, grid.width * 4, grid.height * 4, options.color_mode === 'faithful' ? !options.preserve_detail : true),
    options,
    colors: paletteData.colors,
    presets: paletteData.presets
  })
  return validateLocalGenerationGrid(
    normalizeGeneratePatternResponse(result, options.palette_preset),
    options
  )
}

export async function generatePatternLocally(
  filePath: string,
  fields: Record<string, string>,
  paletteData?: LocalPaletteData
) {
  if (getRuntimeEnv() === 'weapp') {
    return generatePatternLocallyForWeapp(filePath, fields, paletteData)
  }

  const options = buildLocalGenerateOptions(fields)
  if (options.preserve_detail || options.color_mode === 'faithful') {
    return generatePatternLocallyForH5Js(filePath, fields, paletteData)
  }

  try {
    return await generatePatternLocallyForH5(filePath, fields)
  } catch (error) {
    console.warn('Local WASM worker unavailable; using JS compatibility mode.', error)
    return generatePatternLocallyForH5Js(filePath, fields, paletteData)
  }
}
