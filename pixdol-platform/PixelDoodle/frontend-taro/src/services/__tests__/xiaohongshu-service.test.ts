import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestJson = vi.hoisted(() => vi.fn())
vi.mock('../http', () => ({ requestJson }))
vi.mock('../env', () => ({ getApiBaseUrl: () => 'https://pixelbean.cvalab.top/gallery-api' }))

import { getExternalImageImportErrorMessage, getXiaohongshuImageUrl, parseXiaohongshuShare } from '../xiaohongshu-service'

describe('xiaohongshu import API contract', () => {
  beforeEach(() => requestJson.mockReset().mockResolvedValue({ images: [] }))

  it('explains the release-only download domain error returned as a plain WeChat object', () => {
    expect(getExternalImageImportErrorMessage({ errMsg: 'downloadFile:fail url not in domain list' }))
      .toContain('图片下载域名未配置')
    expect(getExternalImageImportErrorMessage({ errMsg: 'downloadFile:fail timeout' }))
      .toContain('超时')
  })

  it('keeps the content safety verdict and other real errors visible', () => {
    expect(getExternalImageImportErrorMessage(new Error('所发布内容含违规信息')))
      .toBe('所发布内容含违规信息')
    expect(getExternalImageImportErrorMessage({ errMsg: 'downloadFile:fail interrupted' }))
      .toBe('downloadFile:fail interrupted')
  })

  it('sends pasted share text to the first-party parser', async () => {
    await parseXiaohongshuShare('复制 https://xhslink.com/a/abc')
    expect(requestJson).toHaveBeenCalledWith('/api/xiaohongshu/parse', {
      method: 'POST',
      data: { token: '复制 https://xhslink.com/a/abc' }
    })
  })

  it('uses the first-party download domain and preserves signed image query parameters', () => {
    const source = 'https://sns-webpic-qc.xhscdn.com/a!jpg?token=a%3D&width=1080'
    const proxy = new URL(getXiaohongshuImageUrl(source))
    expect(proxy.origin).toBe('https://pixelbean.cvalab.top')
    expect(proxy.pathname).toBe('/gallery-api/api/xiaohongshu/image')
    expect(proxy.searchParams.get('url')).toBe(source)
  })
})
