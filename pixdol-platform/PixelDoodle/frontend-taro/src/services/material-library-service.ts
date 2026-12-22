import Taro from '@tarojs/taro'
import { APK_MATERIAL_GALLERY } from '@/generated/apk-material-gallery'
import { getRuntimeEnv } from '@/utils/runtime-env'
import type {
  MaterialGalleryDetailResponse,
  MaterialGalleryFilters,
  MaterialGalleryListResponse,
  MaterialGalleryWork
} from '@/types/material-library'

type GalleryApiGlobal = typeof globalThis & {
  __PIXELDOODLE_GALLERY_API_BASE_URL__?: string
  process?: { env?: Record<string, string | undefined> }
}

const DEFAULT_WEAPP_GALLERY_API_BASE_URL = 'https://pixelbean.cvalab.top/gallery-api'

interface OfflineMaterialGalleryPackage {
  schemaVersion: 1 | 2
  archiveTotal: number
  bundledTotal: number
  works: MaterialGalleryListResponse['works']
}

let h5OfflineGalleryPromise: Promise<OfflineMaterialGalleryPackage> | null = null
const REMOTE_GALLERY_CACHE_TTL_MS = 5 * 60 * 1000
const REMOTE_GALLERY_CACHE_MAX_ENTRIES = 48
export const MATERIAL_GALLERY_PAGE_SIZE = 21
const GALLERY_STORAGE_KEY = 'pixeldoodle:gallery-pages:v1'
const PERSISTED_PAGE_LIMIT = 8
const PERSISTED_CHAR_LIMIT = 350_000
const STALE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
let persistentCacheLoaded = false
const remoteGalleryCache = new Map<
  string,
  { response: MaterialGalleryListResponse; expiresAt: number }
>()
const remoteGalleryInFlight = new Map<
  string,
  Promise<MaterialGalleryListResponse | Awaited<ReturnType<typeof listOfflineMaterialGallery>>>
>()

function hydrateGalleryCache() {
  if (persistentCacheLoaded) return
  persistentCacheLoaded = true
  try {
    const saved = Taro.getStorageSync(GALLERY_STORAGE_KEY)
    if (!Array.isArray(saved) || saved.length > PERSISTED_PAGE_LIMIT) return
    for (const entry of saved) {
      if (typeof entry?.key !== 'string' || !Number.isFinite(entry.expiresAt) ||
        Date.now() - entry.expiresAt > STALE_CACHE_MAX_AGE_MS) continue
      try {
        const response = validateRemoteListResponse(entry.response, {}, getGalleryApiBaseUrl())
        remoteGalleryCache.set(entry.key, { response, expiresAt: entry.expiresAt })
      } catch { /* Discard an invalid cache entry; other pages can still be used. */ }
    }
  } catch { /* Storage is optional; networking remains available. */ }
}

function persistGalleryCache() {
  const entries: Array<{ key: string; response: MaterialGalleryListResponse; expiresAt: number }> = []
  let characters = 2
  for (const [key, value] of [...remoteGalleryCache].reverse()) {
    const entry = { key, ...value }
    const length = JSON.stringify(entry).length + 1
    if (characters + length > PERSISTED_CHAR_LIMIT) continue
    entries.unshift(entry)
    characters += length
    if (entries.length === PERSISTED_PAGE_LIMIT) break
  }
  try { Taro.setStorageSync(GALLERY_STORAGE_KEY, entries) } catch { /* Do not block the page if storage is full. */ }
}

export function getCachedMaterialGallery(filters: MaterialGalleryFilters = {}) {
  hydrateGalleryCache()
  const entry = remoteGalleryCache.get(`${getGalleryApiBaseUrl()}${buildMaterialGalleryListPath(filters)}`)
  if (!entry || Date.now() - entry.expiresAt > STALE_CACHE_MAX_AGE_MS) return undefined
  return entry.response
}

const thumbnailPaths = new Map<string, string>()
const thumbnailPending = new Set<string>()
const thumbnailQueue: string[] = []
let thumbnailActive = 0

export function getMaterialThumbnailSrc(url: string) {
  return thumbnailPaths.get(url) || url
}

function drainThumbnailQueue() {
  while (thumbnailActive < 3 && thumbnailQueue.length) {
    const url = thumbnailQueue.shift()!
    thumbnailActive += 1
    void Promise.resolve().then(() => Taro.getImageInfo({ src: url })).then((image) => {
      thumbnailPaths.set(url, image.path)
      while (thumbnailPaths.size > 63) thumbnailPaths.delete(thumbnailPaths.keys().next().value!)
    }).catch(() => undefined).finally(() => {
      thumbnailPending.delete(url)
      thumbnailActive -= 1
      drainThumbnailQueue()
    })
  }
}

export function prefetchMaterialThumbnails(works: MaterialGalleryWork[]) {
  if (getRuntimeEnv() !== 'weapp' || typeof Taro.getImageInfo !== 'function') return
  for (const work of works) {
    const url = work.imageUrl
    if (!url || thumbnailPaths.has(url) || thumbnailPending.has(url) || thumbnailQueue.length >= 63) continue
    thumbnailPending.add(url)
    thumbnailQueue.push(url)
  }
  drainThumbnailQueue()
}

export async function prefetchMaterialGallery(filters: MaterialGalleryFilters = { page: 1, perPage: MATERIAL_GALLERY_PAGE_SIZE }) {
  const cached = getCachedMaterialGallery(filters)
  if (cached) prefetchMaterialThumbnails(cached.works)
  try {
    const response = await listMaterialGallery(filters)
    prefetchMaterialThumbnails(response.works)
  } catch { /* Preloading must not interrupt navigation. */ }
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '')
}

function isWeappGalleryRuntime() {
  if (getRuntimeEnv() === 'weapp') return true
  return typeof globalThis !== 'undefined' && typeof (
    globalThis as { wx?: unknown }
  ).wx !== 'undefined'
}

export function getGalleryApiBaseUrl() {
  const globalValue = (globalThis as GalleryApiGlobal)
    .__PIXELDOODLE_GALLERY_API_BASE_URL__
  const processValue = (globalThis as GalleryApiGlobal).process?.env
    ?.TARO_APP_GALLERY_API_BASE_URL
  const configured = trimTrailingSlash((globalValue || processValue || '').trim())
  if (configured) return configured

  if (isWeappGalleryRuntime()) return DEFAULT_WEAPP_GALLERY_API_BASE_URL

  if (getRuntimeEnv() === 'h5') {
    const origin = typeof location !== 'undefined' ? location.origin : ''
    if (/^https?:\/\//i.test(origin)) return trimTrailingSlash(origin)
  }

  return ''
}

function getErrorMessage(statusCode: number, data: unknown) {
  if (data && typeof data === 'object') {
    const errorData = data as { error?: unknown; detail?: unknown; message?: unknown }
    const message = errorData.error ?? errorData.detail ?? errorData.message
    if (typeof message === 'string' && message.trim()) {
      return message.trim()
    }
  }
  return `素材库请求失败（${statusCode}）`
}

async function requestGalleryJson<T>(baseUrl: string, path: string) {
  const response = await Taro.request<T>({
    url: `${baseUrl}${path}`
  })
  if (response.statusCode >= 400) {
    throw new Error(getErrorMessage(response.statusCode, response.data))
  }
  return response.data
}

function isMaterialGalleryWork(value: unknown): value is MaterialGalleryWork {
  if (!value || typeof value !== 'object') return false
  const work = value as Partial<MaterialGalleryWork>
  const baseValid = Boolean(
    (work.v === 1 || work.v === 2) &&
      work.access === 'public' &&
      Number.isInteger(work.id) &&
      Number(work.id) > 0 &&
      typeof work.title === 'string' &&
      Number.isInteger(work.width) &&
      Number(work.width) > 0 &&
      Number.isInteger(work.height) &&
      Number(work.height) > 0 &&
      typeof work.createdAt === 'string' &&
      typeof work.source === 'string' &&
      typeof work.category === 'string' &&
      Array.isArray(work.tags) &&
      work.tags.every((tag) => typeof tag === 'string')
  )
  if (!baseValid || !Array.isArray(work.palette) || !Array.isArray(work.keys)) {
    return false
  }
  if (typeof work.imageUrl === 'string' && work.imageUrl) {
    return work.palette.length === 0 && work.keys.length === 0 && work.grid === ''
  }
  return Boolean(
    work.palette.length > 0 &&
      work.palette.every((color) => /^#[0-9a-f]{6}$/i.test(color)) &&
      work.keys.length === work.palette.length &&
      work.keys.every((key) => typeof key === 'string') &&
      typeof work.grid === 'string' &&
      work.grid.length === Number(work.width) * Number(work.height) * 2 &&
      /^(?:[0-9a-f]{2})+$/i.test(work.grid)
  )
}

function validateRemoteListResponse(
  value: unknown,
  filters: MaterialGalleryFilters,
  baseUrl: string
): MaterialGalleryListResponse {
  if (!value || typeof value !== 'object') {
    throw new Error('在线素材库返回的数据格式无效')
  }
  const response = value as Partial<MaterialGalleryListResponse>
  if (
    !Array.isArray(response.works) ||
    !response.works.every(isMaterialGalleryWork) ||
    typeof response.hasMore !== 'boolean'
  ) {
    throw new Error('在线素材库返回的数据格式无效')
  }
  const normalized = normalizedFilters(filters)
  return {
    works: response.works.map((work) => normalizeRemoteAssetUrls(work, baseUrl)),
    hasMore: response.hasMore,
    total: Number.isInteger(response.total)
      ? Number(response.total)
      : response.works.length,
    page: Number.isInteger(response.page) ? Number(response.page) : normalized.page,
    perPage: Number.isInteger(response.perPage)
      ? Number(response.perPage)
      : normalized.perPage,
    delivery: 'remote'
  }
}

function normalizeRemoteAssetUrls(work: MaterialGalleryWork, baseUrl: string) {
  if (!work.imageUrl || /^https?:\/\//i.test(work.imageUrl)) return work
  try {
    const url = new URL(work.imageUrl, baseUrl)
    url.searchParams.set('v', '1')
    return { ...work, imageUrl: url.toString() }
  } catch {
    return work
  }
}

function validateOfflineGallery(value: OfflineMaterialGalleryPackage) {
  if (
    ![1, 2].includes(value.schemaVersion) ||
    !Array.isArray(value.works) ||
    value.works.length !== value.bundledTotal ||
    !value.works.every(isMaterialGalleryWork)
  ) {
    throw new Error('内置素材库数据格式无效')
  }
  return value
}

async function loadOfflineGallery() {
  if (getRuntimeEnv() !== 'h5') {
    return validateOfflineGallery(
      APK_MATERIAL_GALLERY as OfflineMaterialGalleryPackage
    )
  }

  if (!h5OfflineGalleryPromise) {
    h5OfflineGalleryPromise = requestGalleryJson<OfflineMaterialGalleryPackage>(
      '',
      '/static/gallery/offline-materials-v1.json'
    )
      .then(validateOfflineGallery)
      .catch((error) => {
        h5OfflineGalleryPromise = null
        throw error
      })
  }
  return h5OfflineGalleryPromise
}

function normalizedFilters(filters: MaterialGalleryFilters) {
  return {
    page: Math.max(1, Math.round(filters.page ?? 1)),
    perPage: Math.min(60, Math.max(1, Math.round(filters.perPage ?? 20))),
    query: filters.query?.trim().toLocaleLowerCase() || '',
    source: filters.source?.trim() || '',
    category: filters.category?.trim() || '',
    boardSize: filters.boardSize,
    sizeRange: filters.sizeRange
  }
}

async function listOfflineMaterialGallery(
  filters: MaterialGalleryFilters,
  fallbackReason?: string
) {
  const payload = await loadOfflineGallery()
  const normalized = normalizedFilters(filters)
  const terms = normalized.query.split(/\s+/).filter(Boolean)
  const filtered = payload.works.filter((work) => {
    if (normalized.source && work.source !== normalized.source) return false
    if (normalized.category && work.category !== normalized.category) return false
    if (
      normalized.boardSize &&
      (work.width > normalized.boardSize.width ||
        work.height > normalized.boardSize.height)
    ) {
      return false
    }
    if (normalized.sizeRange) {
      const min = Math.max(0, Math.round(normalized.sizeRange.min))
      const max = normalized.sizeRange.max
      if (Number.isFinite(max) && min === Math.round(max!)) {
        if (work.width > max! || work.height > max!) return false
      } else {
        if (work.width < min || work.height < min) return false
        if (Number.isFinite(max) && (work.width > max! || work.height > max!)) return false
      }
    }
    if (terms.length) {
      const searchText = [work.title, work.category, work.source, ...work.tags]
        .join(' ')
        .toLocaleLowerCase()
      if (!terms.every((term) => searchText.includes(term))) return false
    }
    return true
  })
  const offset = (normalized.page - 1) * normalized.perPage
  const works = filtered.slice(offset, offset + normalized.perPage)
  return {
    works,
    hasMore: offset + works.length < filtered.length,
    total: filtered.length,
    page: normalized.page,
    perPage: normalized.perPage,
    delivery: 'offline' as const,
    archiveTotal: payload.archiveTotal,
    bundledTotal: payload.bundledTotal,
    ...(fallbackReason ? { fallbackReason } : {})
  }
}

function queryPart(key: string, value: string | number) {
  return `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`
}

export function buildMaterialGalleryListPath(filters: MaterialGalleryFilters = {}) {
  const page = Math.max(1, Math.round(filters.page ?? 1))
  const perPage = Math.min(60, Math.max(1, Math.round(filters.perPage ?? 20)))
  const parts = [queryPart('page', page), queryPart('per_page', perPage)]
  const query = filters.query?.trim()
  const source = filters.source?.trim()
  const category = filters.category?.trim()

  if (query) parts.push(queryPart('q', query))
  if (source) parts.push(queryPart('source', source))
  if (category) parts.push(queryPart('category', category))
  if (filters.boardSize) {
    parts.push(queryPart('max_width', Math.max(1, Math.round(filters.boardSize.width))))
    parts.push(queryPart('max_height', Math.max(1, Math.round(filters.boardSize.height))))
  }
  if (filters.sizeRange) {
    const min = Math.max(0, Math.round(filters.sizeRange.min))
    const max = filters.sizeRange.max
    if (Number.isFinite(max) && min === Math.round(max!)) {
      parts.push(queryPart('max_width', Math.max(1, Math.round(max!))))
      parts.push(queryPart('max_height', Math.max(1, Math.round(max!))))
    } else {
      if (min > 0) {
        parts.push(queryPart('min_width', min))
        parts.push(queryPart('min_height', min))
      }
      if (Number.isFinite(max)) {
        parts.push(queryPart('max_width', Math.max(1, Math.round(max!))))
        parts.push(queryPart('max_height', Math.max(1, Math.round(max!))))
      }
    }
  }

  return `/api/gallery/list?${parts.join('&')}`
}

/** Clear list-page responses so the next read performs a fresh remote request. */
export function clearMaterialGalleryCache() {
  remoteGalleryCache.clear()
  persistentCacheLoaded = true
  try { Taro.removeStorageSync(GALLERY_STORAGE_KEY) } catch { /* Optional storage. */ }
}

export function listMaterialGallery(filters: MaterialGalleryFilters = {}, options: { forceRefresh?: boolean } = {}) {
  hydrateGalleryCache()
  const baseUrl = getGalleryApiBaseUrl()
  if (!baseUrl) {
    return listOfflineMaterialGallery(filters, '在线素材地址未配置')
  }
  const path = buildMaterialGalleryListPath(filters)
  const cacheKey = `${baseUrl}${path}`
  const cached = remoteGalleryCache.get(cacheKey)
  if (cached) {
    if (!options.forceRefresh && cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.response)
    }
  }

  const inFlight = remoteGalleryInFlight.get(cacheKey)
  if (inFlight) return inFlight

  const request = requestGalleryJson<unknown>(baseUrl, path)
    .then((response) => validateRemoteListResponse(response, filters, baseUrl))
    .then((response) => {
      remoteGalleryCache.set(cacheKey, {
        response,
        expiresAt: Date.now() + REMOTE_GALLERY_CACHE_TTL_MS
      })
      while (remoteGalleryCache.size > REMOTE_GALLERY_CACHE_MAX_ENTRIES) {
        const oldestKey = remoteGalleryCache.keys().next().value
        if (!oldestKey) break
        remoteGalleryCache.delete(oldestKey)
      }
      persistGalleryCache()
      return response
    })
    .catch((error) => {
      const reason =
        baseUrl && error instanceof Error ? error.message : undefined
      if (cached && Date.now() - cached.expiresAt <= STALE_CACHE_MAX_AGE_MS) {
        console.warn('在线素材更新失败，保留缓存:', error)
        return cached.response
      }
      console.warn('在线素材库请求失败，已切换内置素材:', error)
      return listOfflineMaterialGallery(filters, reason)
    })
    .finally(() => {
      remoteGalleryInFlight.delete(cacheKey)
    })
  remoteGalleryInFlight.set(cacheKey, request)
  return request
}

function getOfflineMaterialGalleryWork(id: number) {
  return loadOfflineGallery().then((payload) => {
    const work = payload.works.find((item) => item.id === id)
    if (!work) throw new Error('内置素材不存在')
    return { work }
  })
}

export function getMaterialGalleryWork(id: number) {
  if (!Number.isInteger(id) || id <= 0) {
    return Promise.reject(new Error('素材 ID 无效'))
  }
  const baseUrl = getGalleryApiBaseUrl()
  if (!baseUrl) {
    return getOfflineMaterialGalleryWork(id)
  }
  return requestGalleryJson<MaterialGalleryDetailResponse>(
    baseUrl,
    `/api/gallery/list?id=${encodeURIComponent(String(id))}`
  )
    .then((response) => {
      if (!isMaterialGalleryWork(response?.work)) {
        throw new Error('在线素材详情格式无效')
      }
      return { work: normalizeRemoteAssetUrls(response.work, baseUrl) }
    })
    .catch(() => getOfflineMaterialGalleryWork(id))
}
