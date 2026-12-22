import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { request, storage, getImageInfo } = vi.hoisted(() => ({ request: vi.fn(), storage: new Map<string, unknown>(), getImageInfo: vi.fn() }))
vi.mock('@tarojs/taro', () => ({ default: {
  getEnv: () => 'WEAPP', request, getImageInfo,
  getStorageSync: (key: string) => storage.get(key),
  setStorageSync: (key: string, value: unknown) => storage.set(key, JSON.parse(JSON.stringify(value))),
  removeStorageSync: (key: string) => storage.delete(key)
} }))

const filters = { page: 1, perPage: 21 }
const work = { v: 2, access: 'public', id: 1, title: '测试图纸', width: 1, height: 1, palette: ['#ffffff'], keys: ['white'], grid: '00', createdAt: '2026-09-14', source: 'test', category: '动物', tags: [] }
const response = { works: [work], total: 42, page: 1, perPage: 21, hasMore: true }
beforeEach(() => {
  vi.resetModules()
  request.mockReset().mockResolvedValue({ statusCode: 200, data: response })
  getImageInfo.mockReset().mockImplementation(({ src }) => Promise.resolve({ path: `tmp/${src.split('/').pop()}` }))
  storage.clear()
})
afterEach(() => { vi.useRealTimers() })

it('restores a cached page after a new application session without a network wait', async () => {
  const first = await import('../material-library-service')
  await first.listMaterialGallery(filters)
  vi.resetModules()
  const restarted = await import('../material-library-service')
  expect(restarted.getCachedMaterialGallery(filters)?.works[0].title).toBe('测试图纸')
  await restarted.listMaterialGallery(filters)
  expect(request).toHaveBeenCalledTimes(1)
})

it('keeps stale online content if refreshing fails instead of replacing it with the bundled library', async () => {
  vi.useFakeTimers()
  const service = await import('../material-library-service')
  await service.listMaterialGallery(filters)
  vi.advanceTimersByTime(6 * 60 * 1000)
  request.mockRejectedValueOnce(new Error('network unavailable'))
  expect(service.getCachedMaterialGallery(filters)?.total).toBe(42)
  expect((await service.listMaterialGallery(filters)).delivery).toBe('remote')
  expect(service.getCachedMaterialGallery(filters)?.total).toBe(42)
})

it('isolates keyword/category/page caches and shares concurrent prefetch requests', async () => {
  const service = await import('../material-library-service')
  await Promise.all([service.prefetchMaterialGallery(), service.listMaterialGallery(filters)])
  expect(request).toHaveBeenCalledTimes(1)
  expect(service.getCachedMaterialGallery({ ...filters, category: '动物' })).toBeUndefined()
  await service.listMaterialGallery({ ...filters, query: '熊', category: '动物', page: 2 })
  expect(request.mock.calls[1][0].url).toContain('page=2&per_page=21&q=%E7%86%8A&category=%E5%8A%A8%E7%89%A9')
  expect(service.getCachedMaterialGallery(filters)?.page).toBe(1)
})

it('bounds saved page data and ignores corrupt storage', async () => {
  storage.set('pixeldoodle:gallery-pages:v1', [{ key: 'bad', expiresAt: Date.now(), response: null }])
  const service = await import('../material-library-service')
  expect(service.getCachedMaterialGallery(filters)).toBeUndefined()
  for (let page = 1; page <= 12; page++) await service.listMaterialGallery({ ...filters, page })
  const saved = storage.get('pixeldoodle:gallery-pages:v1') as unknown[]
  expect(saved.length).toBeLessThanOrEqual(8)
  expect(JSON.stringify(saved).length).toBeLessThanOrEqual(350000)
})

it('limits thumbnail downloads to three and reuses the downloaded local path', async () => {
  const service = await import('../material-library-service')
  const finish: Array<() => void> = []
  getImageInfo.mockImplementation(({ src }) => new Promise((resolve) => finish.push(() => resolve({ path: `tmp/${src.split('/').pop()}` }))))
  const works = Array.from({ length: 5 }, (_, id) => ({ ...work, id: id + 1, imageUrl: `https://images.example/${id}.png` }))
  service.prefetchMaterialThumbnails(works as any)
  service.prefetchMaterialThumbnails(works as any)
  await Promise.resolve()
  expect(getImageInfo).toHaveBeenCalledTimes(3)
  finish.splice(0).forEach((resolve) => resolve())
  for (let i = 0; i < 8; i++) await Promise.resolve()
  expect(getImageInfo).toHaveBeenCalledTimes(5)
  expect(service.getMaterialThumbnailSrc(works[0].imageUrl)).toBe('tmp/0.png')
  finish.splice(0).forEach((resolve) => resolve())
  for (let i = 0; i < 8; i++) await Promise.resolve()
})
