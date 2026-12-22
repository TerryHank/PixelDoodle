import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { requestMock, getEnvMock } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  getEnvMock: vi.fn()
}))

vi.mock('@tarojs/taro', () => ({
  default: {
    getEnv: getEnvMock,
    request: requestMock
  }
}))

import {
  buildMaterialGalleryListPath,
  clearMaterialGalleryCache,
  getGalleryApiBaseUrl,
  getMaterialGalleryWork,
  listMaterialGallery
} from '../material-library-service'

function galleryWork(overrides: Record<string, unknown> = {}) {
  return {
    v: 2 as const,
    access: 'public' as const,
    id: 7,
    title: '皮卡丘头像',
    width: 29,
    height: 29,
    palette: ['#ffdd00'],
    keys: ['yellow'],
    grid: '00'.repeat(29 * 29),
    createdAt: '2026-08-23T00:00:00.000Z',
    source: 'kandipad',
    category: '宝可梦',
    tags: ['皮卡丘', 'Pokemon'],
    ...overrides
  }
}

describe('material library service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearMaterialGalleryCache()
    getEnvMock.mockReturnValue('WEAPP')
    ;(globalThis as typeof globalThis & {
      __PIXELDOODLE_GALLERY_API_BASE_URL__?: string
    }).__PIXELDOODLE_GALLERY_API_BASE_URL__ = 'https://gallery.example.com/'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    ;(globalThis as typeof globalThis & {
      __PIXELDOODLE_GALLERY_API_BASE_URL__?: string
    }).__PIXELDOODLE_GALLERY_API_BASE_URL__ = 'https://gallery.example.com/'
  })

  it('serializes search, source, category and target board filters', () => {
    expect(
      buildMaterialGalleryListPath({
        page: 2,
        perPage: 24,
        query: '  小兔 可爱  ',
        source: 'pindou-fun',
        category: '动物',
        boardSize: { width: 104, height: 74 }
      })
    ).toBe(
      '/api/gallery/list?page=2&per_page=24&q=%E5%B0%8F%E5%85%94%20%E5%8F%AF%E7%88%B1&source=pindou-fun&category=%E5%8A%A8%E7%89%A9&max_width=104&max_height=74'
    )
  })

  it('serializes a two-dimensional size range before server pagination', () => {
    expect(buildMaterialGalleryListPath({
      page: 1,
      sizeRange: { min: 52 }
    })).toBe('/api/gallery/list?page=1&per_page=20&min_width=52&min_height=52')
    expect(buildMaterialGalleryListPath({
      page: 2,
      sizeRange: { min: 32, max: 78 }
    })).toBe('/api/gallery/list?page=2&per_page=20&min_width=32&min_height=32&max_width=78&max_height=78')
    expect(buildMaterialGalleryListPath({
      sizeRange: { min: 52, max: 52 }
    })).toBe('/api/gallery/list?page=1&per_page=20&max_width=52&max_height=52')
  })

  it('loads a filtered page without packaging gallery JSON in the client bundle', async () => {
    const payload = {
      works: [],
      hasMore: false,
      total: 0,
      page: 1,
      perPage: 20
    }
    requestMock.mockResolvedValue({ statusCode: 200, data: payload })

    await expect(
      listMaterialGallery({ boardSize: { width: 29, height: 29 } })
    ).resolves.toEqual({ ...payload, delivery: 'remote' })
    expect(requestMock).toHaveBeenCalledWith({
      url: 'https://gallery.example.com/api/gallery/list?page=1&per_page=20&max_width=29&max_height=29'
    })
  })

  it('caches each remote page and deduplicates concurrent reads', async () => {
    const payload = {
      works: [galleryWork({ id: 21 })],
      hasMore: true,
      total: 64268,
      page: 2,
      perPage: 20
    }
    requestMock.mockResolvedValue({ statusCode: 200, data: payload })

    const firstRead = listMaterialGallery({ page: 2 })
    const secondRead = listMaterialGallery({ page: 2 })
    await expect(Promise.all([firstRead, secondRead])).resolves.toEqual([
      { ...payload, delivery: 'remote' },
      { ...payload, delivery: 'remote' }
    ])
    await expect(listMaterialGallery({ page: 2 })).resolves.toEqual({
      ...payload,
      delivery: 'remote'
    })
    expect(requestMock).toHaveBeenCalledTimes(1)

    await expect(listMaterialGallery({ page: 3 })).resolves.toEqual({
      ...payload,
      delivery: 'remote'
    })
    expect(requestMock).toHaveBeenCalledTimes(2)

    clearMaterialGalleryCache()
    await expect(listMaterialGallery({ page: 2 })).resolves.toEqual({
      ...payload,
      delivery: 'remote'
    })
    expect(requestMock).toHaveBeenCalledTimes(3)
  })

  it('loads canonical detail JSON only when a material is selected', async () => {
    const work = galleryWork({ id: 1655 })
    requestMock.mockResolvedValue({
      statusCode: 200,
      data: { work }
    })

    await expect(getMaterialGalleryWork(1655)).resolves.toEqual({ work })
    expect(requestMock).toHaveBeenCalledWith({
      url: 'https://gallery.example.com/api/gallery/list?id=1655'
    })
  })

  it('uses the current H5 origin for the full gallery API by default', async () => {
    delete (globalThis as typeof globalThis & {
      __PIXELDOODLE_GALLERY_API_BASE_URL__?: string
    }).__PIXELDOODLE_GALLERY_API_BASE_URL__
    getEnvMock.mockReturnValue('WEB')
    vi.stubGlobal('location', { origin: 'http://127.0.0.1:8765' })
    requestMock.mockResolvedValue({
      statusCode: 200,
      data: {
        works: [galleryWork()],
        hasMore: true,
        total: 64268,
        page: 1,
        perPage: 20
      }
    })

    expect(getGalleryApiBaseUrl()).toBe('http://127.0.0.1:8765')
    await expect(listMaterialGallery()).resolves.toMatchObject({
      delivery: 'remote',
      total: 64268
    })
    expect(requestMock).toHaveBeenCalledWith({
      url: 'http://127.0.0.1:8765/api/gallery/list?page=1&per_page=20'
    })
  })

  it('falls back to the 1200-work H5 package when the same-origin API is unavailable', async () => {
    delete (globalThis as typeof globalThis & {
      __PIXELDOODLE_GALLERY_API_BASE_URL__?: string
    }).__PIXELDOODLE_GALLERY_API_BASE_URL__
    getEnvMock.mockReturnValue('WEB')
    vi.stubGlobal('location', { origin: 'http://127.0.0.1:8765' })
    const works = Array.from({ length: 1200 }, (_, index) =>
      galleryWork({
        id: index + 1,
        title: `离线素材 ${index + 1}`,
        width: 1,
        height: 1,
        palette: ['#ffdd00'],
        keys: ['yellow'],
        grid: '00'
      })
    )
    requestMock
      .mockResolvedValueOnce({
        statusCode: 503,
        data: { error: '同源素材服务不可用' }
      })
      .mockResolvedValueOnce({
        statusCode: 200,
        data: {
          schemaVersion: 1,
          archiveTotal: 64268,
          bundledTotal: 1200,
          works
        }
      })

    await expect(listMaterialGallery()).resolves.toMatchObject({
      delivery: 'offline',
      total: 1200,
      archiveTotal: 64268,
      bundledTotal: 1200,
      fallbackReason: '同源素材服务不可用'
    })
    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: 'http://127.0.0.1:8765/api/gallery/list?page=1&per_page=20'
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, {
      url: '/static/gallery/offline-materials-v1.json'
    })
  })

  it('returns an empty optional archive in the public mini-program fallback', async () => {
    requestMock
      .mockResolvedValueOnce({
        statusCode: 503,
        data: { error: '画廊数据读取失败' }
      })

    await expect(
      listMaterialGallery({
        query: '蛋壳 小企鹅',
        category: 'PixDotDot',
        boardSize: { width: 29, height: 29 }
      })
    ).resolves.toMatchObject({
      hasMore: false,
      total: 0,
      page: 1,
      perPage: 20,
      delivery: 'offline',
      archiveTotal: 0,
      bundledTotal: 0,
      fallbackReason: '画廊数据读取失败'
    })
    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: 'https://gallery.example.com/api/gallery/list?page=1&per_page=20&q=%E8%9B%8B%E5%A3%B3%20%E5%B0%8F%E4%BC%81%E9%B9%85&category=PixDotDot&max_width=29&max_height=29'
    })

    requestMock.mockResolvedValueOnce({
      statusCode: 200,
      data: '<!doctype html>'
    })
    await expect(listMaterialGallery()).resolves.toMatchObject({
      delivery: 'offline',
      fallbackReason: '在线素材库返回的数据格式无效'
    })

    ;(globalThis as typeof globalThis & {
      __PIXELDOODLE_GALLERY_API_BASE_URL__?: string
    }).__PIXELDOODLE_GALLERY_API_BASE_URL__ = 'https://gallery.example.com/'
    requestMock.mockResolvedValueOnce({
      statusCode: 503,
      data: { error: '画廊数据读取失败' }
    })
    await expect(
      listMaterialGallery({ query: '小章鱼', boardSize: { width: 29, height: 29 } })
    ).resolves.toMatchObject({
      delivery: 'offline',
      total: 0
    })
    await expect(getMaterialGalleryWork(56476)).rejects.toThrow()
    expect(requestMock).toHaveBeenCalledTimes(4)
  })
})
