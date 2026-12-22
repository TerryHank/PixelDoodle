import Taro from '@tarojs/taro'
import type { GeneratePatternResponse } from '@/types/api'
import { getApiBaseUrl } from './env'

export type ApkRecognitionEngine = 'onnx' | 'paddleocr'

interface ApkRecognitionResponse {
  engine: ApkRecognitionEngine
  grid_size: GeneratePatternResponse['grid_size']
  pixel_matrix: GeneratePatternResponse['pixel_matrix']
  color_summary: GeneratePatternResponse['color_summary']
  total_beads: number
  palette_preset: string
  recognition_ms: number
}

function responseError(statusCode: number, data: unknown) {
  if (data && typeof data === 'object' && 'detail' in data) {
    return String((data as { detail: unknown }).detail)
  }
  return `识别请求失败（${statusCode}）`
}

export async function recognizeGridWithApkModels(
  filePath: string,
  input: {
    rows: number
    cols: number
    palettePreset: string
    engine: ApkRecognitionEngine
  }
): Promise<GeneratePatternResponse> {
  if (typeof window !== 'undefined' && filePath.startsWith('blob:')) {
    const source = await fetch(filePath)
    if (!source.ok) throw new Error('无法读取裁剪后的图片')
    const formData = new FormData()
    formData.append('file', await source.blob(), 'grid-image.png')
    formData.append('rows', String(input.rows))
    formData.append('cols', String(input.cols))
    formData.append('palette_preset', input.palettePreset)
    formData.append('engine', input.engine)
    const response = await fetch(`${getApiBaseUrl()}/api/recognize-grid`, {
      method: 'POST',
      body: formData
    })
    const data = await response.json().catch(() => null) as ApkRecognitionResponse | { detail?: string } | null
    if (!response.ok || !data) throw new Error(responseError(response.status, data))
    const result = data as ApkRecognitionResponse
    return {
      session_id: `apk-${input.engine}-${Date.now()}`,
      grid_size: result.grid_size,
      pixel_matrix: result.pixel_matrix,
      color_summary: result.color_summary,
      total_beads: result.total_beads,
      palette_preset: result.palette_preset,
      preview_image: ''
    }
  }
  const response = await Taro.uploadFile({
    url: `${getApiBaseUrl()}/api/recognize-grid`,
    filePath,
    name: 'file',
    formData: {
      rows: String(input.rows),
      cols: String(input.cols),
      palette_preset: input.palettePreset,
      engine: input.engine
    }
  })
  if (!response.data) {
    throw new Error(`识别服务没有返回数据（HTTP ${response.statusCode || 0}）`)
  }
  let data: ApkRecognitionResponse | { detail?: string }
  try {
    data = JSON.parse(response.data)
  } catch {
    throw new Error('识别服务返回了无效数据')
  }
  if (response.statusCode >= 400) {
    throw new Error(responseError(response.statusCode, data))
  }
  const result = data as ApkRecognitionResponse
  return {
    session_id: `apk-${input.engine}-${Date.now()}`,
    grid_size: result.grid_size,
    pixel_matrix: result.pixel_matrix,
    color_summary: result.color_summary,
    total_beads: result.total_beads,
    palette_preset: result.palette_preset,
    preview_image: ''
  }
}
