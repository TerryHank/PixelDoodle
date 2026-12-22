import { requestJson } from './http'
import { getApiBaseUrl } from './env'

export const EXTERNAL_IMAGE_IMPORT_STORAGE_KEY = 'pixeldoodle:external-image-import'

export interface XiaohongshuParseResult {
  success: true
  source_url: string
  title: string
  images: string[]
}

export interface QueuedExternalImageImport {
  imageUrl: string
  title: string
}

export function parseXiaohongshuShare(token: string) {
  return requestJson<XiaohongshuParseResult>('/api/xiaohongshu/parse', {
    method: 'POST',
    data: { token }
  })
}

export function getXiaohongshuImageUrl(imageUrl: string) {
  return `${getApiBaseUrl()}/api/xiaohongshu/image?url=${encodeURIComponent(imageUrl)}`
}

export function getExternalImageImportErrorMessage(error: unknown): string {
  const detail = error && typeof error === 'object'
    ? error as { errMsg?: string; message?: string }
    : {}
  const message = detail.errMsg || detail.message || (typeof error === 'string' ? error : '')
  if (/url not in domain list|domain.*not.*list|不在.*合法域名/i.test(message)) {
    return '图片下载域名未配置，请联系开发者补充下载域名后，重新进入小程序再试。'
  }
  if (/privacy|authorize|auth deny|授权|隐私/i.test(message)) {
    return '图片导入所需授权未完成，请在小程序设置中检查授权后重试。'
  }
  if (/timeout|timed out|超时/i.test(message)) {
    return '图片导入超时，请检查网络后重新选择图片。'
  }
  return message || '外部图片导入失败，请重新选择图片。'
}
