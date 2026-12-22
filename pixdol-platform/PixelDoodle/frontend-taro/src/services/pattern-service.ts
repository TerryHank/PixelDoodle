import type { GeneratePatternResponse } from '../types/api'
import { getRuntimeEnv } from '@/utils/runtime-env'
import {
  generatePatternLocally,
  type GenerateTransportMode,
  type LocalPaletteData
} from './local-generation'
import { exportPatternLocally } from './local-export'
import { getLocalPalette } from './local-palette'
import {
  recognizeGridWithApkModels,
  type ApkRecognitionEngine
} from './apk-recognition-service'

export type ExportKind = 'png' | 'pdf' | 'json'

export interface GeneratePatternOutcome {
  mode: GenerateTransportMode
  response: GeneratePatternResponse
  metadata?: { requestedEngine: 'quantize' | ApkRecognitionEngine; actualEngine: 'quantize' | ApkRecognitionEngine; fallback: boolean; fallbackReason?: 'timeout' | 'empty-result' | 'recognition-failed'; colorMode?: 'faithful' | 'legacy'; detailMode?: 'edges' | 'balanced' }
}

export interface GeneratePatternInput {
  gridWidth: number
  gridHeight: number
  palettePreset: string
  styleIndex: number
  mode?: 'fixed_grid' | 'pixel_size'
  ledSize?: number
  pixelSize?: number
  useDithering?: boolean
  maxColors?: number
  similarityThreshold?: number
  removeBackground?: boolean
  contrast?: number
  saturation?: number
  sharpness?: number
  preserveDetail?: boolean
  colorMode?: 'faithful' | 'legacy'
  detailMode?: 'edges' | 'balanced'
  recognitionEngine?: 'quantize' | ApkRecognitionEngine
}

const APK_RECOGNITION_TIMEOUT_MS = 15_000

function normalizeGenerationError(error: unknown) {
  if (error instanceof Error) {
    if (error.message.toLowerCase().includes('timeout')) {
      return new Error('图片生成超时，请稍后重试')
    }
    return error
  }

  return new Error('本地图案生成失败')
}

function containsPlacedPixels(response: GeneratePatternResponse) {
  return response.pixel_matrix.some((row) =>
    row.some((code) => typeof code === 'string' && code.trim().length > 0)
  )
}

function withRecognitionTimeout<T>(promise: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('APK recognition timeout')),
        APK_RECOGNITION_TIMEOUT_MS
      )
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

export function buildGenerateFields(input: GeneratePatternInput) {
  const fields: Record<string, string> = {
    mode: input.mode ?? 'fixed_grid',
    grid_width: String(input.gridWidth),
    grid_height: String(input.gridHeight),
    led_size: String(input.ledSize ?? 64),
    pixel_size: String(input.pixelSize ?? 8),
    use_dithering: String(Boolean(input.useDithering)),
    palette_preset: input.palettePreset,
    style_index: String(input.styleIndex),
    max_colors: String(input.maxColors ?? 0),
    similarity_threshold: String(input.similarityThreshold ?? 0),
    remove_bg: String(Boolean(input.removeBackground)),
    contrast: String(input.contrast ?? 0),
    saturation: String(input.saturation ?? 0),
    sharpness: String(input.sharpness ?? 0),
    preserve_detail: String(Boolean(input.preserveDetail)),
    recognition_engine: input.recognitionEngine ?? 'quantize'
  }

  if (input.colorMode) fields.color_mode = input.colorMode
  if (input.detailMode) fields.detail_mode = input.detailMode
  return fields
}

export async function fetchPalette() {
  return getLocalPalette()
}

export async function generatePattern(
  filePath: string,
  fields: Record<string, string>,
  fileName?: string,
  paletteData?: LocalPaletteData
): Promise<GeneratePatternOutcome> {
  try {
    const resolvedPalette = paletteData ?? getLocalPalette()
    const recognitionEngine = fields.recognition_engine
    if (recognitionEngine === 'onnx' || recognitionEngine === 'paddleocr') {
      let recognitionError: Error | null = null
      try {
        const recognized = await withRecognitionTimeout(
          recognizeGridWithApkModels(filePath, {
            rows: Number(fields.grid_height),
            cols: Number(fields.grid_width),
            palettePreset: fields.palette_preset,
            engine: recognitionEngine
          })
        )
        if (containsPlacedPixels(recognized)) {
          return {
            mode: 'server-http',
            metadata: { requestedEngine: recognitionEngine, actualEngine: recognitionEngine, fallback: false },
            response: recognized
          }
        }
      } catch (error) {
        recognitionError = error instanceof Error ? error : new Error('高精度识别请求失败')
      }

      let fallback: GeneratePatternResponse
      try {
        fallback = await generatePatternLocally(filePath, { ...fields, recognition_engine: 'quantize' }, resolvedPalette)
      } catch (error) {
        const localError = error instanceof Error ? error.message : '普通量化失败'
        throw new Error(`${recognitionError?.message ?? '高精度识别失败'}；普通量化也失败：${localError}`)
      }
      return {
        mode: getRuntimeEnv() === 'weapp' || fields.color_mode === 'faithful' ? 'local-js' : 'local-wasm',
        metadata: { requestedEngine: recognitionEngine, actualEngine: 'quantize', fallback: true, fallbackReason: !recognitionError ? 'empty-result' : /timeout/i.test(recognitionError.message) ? 'timeout' : 'recognition-failed', colorMode: fields.color_mode === 'faithful' ? 'faithful' : 'legacy', ...(fields.detail_mode ? { detailMode: fields.detail_mode === 'edges' ? 'edges' as const : 'balanced' as const } : {}) },
        response: fallback
      }
    }
    const response = await generatePatternLocally(
      filePath,
      fields,
      resolvedPalette
    )

    return {
      mode: getRuntimeEnv() === 'weapp' || fields.color_mode === 'faithful' ? 'local-js' : 'local-wasm',
      metadata: { requestedEngine: 'quantize', actualEngine: 'quantize', fallback: false, colorMode: fields.color_mode === 'faithful' ? 'faithful' : 'legacy', ...(fields.detail_mode ? { detailMode: fields.detail_mode === 'edges' ? 'edges' as const : 'balanced' as const } : {}) },
      response
    }
  } catch (error) {
    throw normalizeGenerationError(error)
  }
}

export async function exportPattern(kind: ExportKind, payload: unknown) {
  return exportPatternLocally(kind, payload)
}
