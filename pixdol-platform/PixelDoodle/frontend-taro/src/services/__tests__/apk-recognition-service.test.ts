import { beforeEach, describe, expect, it, vi } from 'vitest'

const uploadFile = vi.hoisted(() => vi.fn())
vi.mock('@tarojs/taro', () => ({ default: { uploadFile } }))
vi.mock('../env', () => ({ getApiBaseUrl: () => 'https://api.example.com' }))

import { recognizeGridWithApkModels } from '../apk-recognition-service'

describe('APK model recognition API', () => {
  beforeEach(() => uploadFile.mockReset())

  it('uploads the cropped grid with engine and dimensions', async () => {
    uploadFile.mockResolvedValue({
      statusCode: 200,
      data: JSON.stringify({
        engine: 'onnx',
        grid_size: { width: 29, height: 29 },
        pixel_matrix: [[null]],
        color_summary: [],
        total_beads: 0,
        palette_preset: '313'
      })
    })
    const result = await recognizeGridWithApkModels('wxfile://crop.png', {
      rows: 29,
      cols: 29,
      palettePreset: '313',
      engine: 'onnx'
    })
    expect(result.palette_preset).toBe('313')
    expect(uploadFile).toHaveBeenCalledWith({
      url: 'https://api.example.com/api/recognize-grid',
      filePath: 'wxfile://crop.png',
      name: 'file',
      formData: {
        rows: '29',
        cols: '29',
        palette_preset: '313',
        engine: 'onnx'
      }
    })
  })
})
