// @vitest-environment jsdom
import { act, Simulate } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

const { listGallery, cachedGallery, prefetchGallery } = vi.hoisted(() => ({ listGallery: vi.fn(), cachedGallery: vi.fn(), prefetchGallery: vi.fn() }))
vi.mock('@tarojs/taro', () => ({ default: { navigateBack: vi.fn(), nextTick: (callback: () => void) => callback() }, useDidShow: vi.fn() }))
vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) => ({ children, mode: _mode, scrollY: _scrollY, range: _range, onConfirm: _onConfirm, placeholderStyle: _placeholderStyle, ...props }: { children?: ReactNode } & Record<string, unknown>) => createElement(tag, props, children)
  return { View: component('div'), Text: component('span'), Image: component('img'), Input: component('input'), Picker: component('select'), ScrollView: component('div') }
})
vi.mock('@/components/page-header', () => ({ PageHeader: ({ title, onBack }: { title: ReactNode; onBack: () => void }) => <header><button aria-label='返回' onClick={onBack} />{title}</header> }))
vi.mock('@/components/v14-size-range', () => ({ V14SizeRange: () => null }))
vi.mock('@/services/material-library-service', () => ({ listMaterialGallery: listGallery, getCachedMaterialGallery: cachedGallery, prefetchMaterialGallery: prefetchGallery, prefetchMaterialThumbnails: vi.fn(), getMaterialThumbnailSrc: (url: string) => url, MATERIAL_GALLERY_PAGE_SIZE: 21, clearMaterialGalleryCache: vi.fn(), getMaterialGalleryWork: vi.fn() }))
vi.mock('@/services/material-pattern-import', () => ({ applyMaterialPatternImport: vi.fn(), savePendingMaterialImport: vi.fn() }))
vi.mock('@/utils/weapp-upload', () => ({ resolveWeappUploadablePath: vi.fn() }))
vi.mock('@/store/pattern-store', () => ({ usePatternStore: { getState: () => ({ boardSize: { width: 29, height: 29 } }) } }))
vi.mock('@/store/history-store', () => ({ useHistoryStore: { getState: vi.fn() } }))

import MaterialsPage from './index'
import { MaterialLibrary } from '@/features/material-library/view.weapp'
import { MATERIAL_CATEGORY_OPTIONS } from '@/features/material-library/model'

describe('mini-program automatic material search', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  beforeEach(async () => {
    vi.useFakeTimers()
    cachedGallery.mockReset()
    prefetchGallery.mockReset()
    listGallery.mockReset().mockResolvedValue({ works: [], total: 50, hasMore: true, delivery: 'remote' })
    container = document.createElement('div')
    root = createRoot(container)
    await act(async () => root.render(<MaterialsPage />))
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
  })
  async function input(value: string) {
    await act(async () => Simulate.input(container.querySelector('input')!, { detail: { value } } as any))
  }
  async function category(value: number) {
    await act(async () => Simulate.change(container.querySelector('select')!, { detail: { value } } as any))
  }

  it('keeps navigation and skeleton cards visible while a cold request is pending', async () => {
    await act(async () => root.unmount())
    listGallery.mockImplementation(() => new Promise(() => undefined))
    const onClose = vi.fn()
    root = createRoot(container)
    await act(async () => root.render(<MaterialLibrary onClose={onClose} />))
    expect(container.querySelector('header')).not.toBeNull()
    expect(container.querySelector('input')).not.toBeNull()
    expect(container.querySelectorAll('.materials-weapp-placeholder')).toHaveLength(9)
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="返回"]')!.click())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('replaces the title with feed tabs and searches within the selected category', async () => {
    expect(prefetchGallery).toHaveBeenCalledWith(expect.objectContaining({ page: 2, perPage: 21, category: '', query: '' }))
    expect(container.querySelector('header')?.textContent).toBe('推荐最近')
    expect(container.textContent).not.toContain('搜索历史')
    expect(container.textContent).not.toContain('搜索素材')
    expect(container.querySelector('.materials-weapp-page__search-row select')).not.toBeNull()
    await input('熊')
    await act(async () => { vi.advanceTimersByTime(299) })
    expect(listGallery).toHaveBeenCalledTimes(1)
    await act(async () => { vi.advanceTimersByTime(1) })
    expect(listGallery).toHaveBeenLastCalledWith(expect.objectContaining({ query: '熊', category: '', page: 1 }), expect.any(Object))
    await category(1)
    expect(listGallery).toHaveBeenLastCalledWith(expect.objectContaining({ query: '熊', category: MATERIAL_CATEGORY_OPTIONS[0], page: 1 }), expect.any(Object))
    expect(prefetchGallery).toHaveBeenLastCalledWith(expect.objectContaining({ query: '熊', category: MATERIAL_CATEGORY_OPTIONS[0], page: 2 }))
    await input('')
    expect(listGallery).toHaveBeenLastCalledWith(expect.objectContaining({ query: '', category: MATERIAL_CATEGORY_OPTIONS[0] }), expect.any(Object))
  })

  it('puts the total in the placeholder, uses complete three-column pages and shows page/total', async () => {
    expect(container.querySelector('input')?.placeholder).toBe('总共50张素材点击搜索')
    expect(container.querySelector('.materials-weapp-summary')).toBeNull()
    expect(listGallery).toHaveBeenLastCalledWith(expect.objectContaining({ perPage: 21 }), expect.any(Object))
    expect(container.querySelector('.materials-weapp-pagination')?.textContent).toBe('上一页1/3下一页')
    await act(async () => container.querySelector<HTMLElement>('.materials-weapp-pagination > div:last-child')!.click())
    expect(container.querySelector('.materials-weapp-pagination')?.textContent).toBe('上一页2/3下一页')
  })

  it('shows zero pages for an empty search result', async () => {
    listGallery.mockResolvedValueOnce({ works: [], total: 0, hasMore: false })
    await input('不存在的图案')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(container.querySelector('input')?.placeholder).toBe('总共0张素材点击搜索')
    expect(container.querySelector('.materials-weapp-pagination')?.textContent).toBe('上一页0/0下一页')
  })

  it('resets pagination and commits the current input immediately on category selection without a trailing duplicate', async () => {
    await act(async () => container.querySelector<HTMLElement>('.materials-weapp-pagination > div:last-child')!.click())
    expect(listGallery).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.any(Object))
    await input('熊')
    await input('熊猫')
    await category(2)
    expect(listGallery).toHaveBeenLastCalledWith(expect.objectContaining({ query: '熊猫', category: MATERIAL_CATEGORY_OPTIONS[1], page: 1 }), expect.any(Object))
    const count = listGallery.mock.calls.length
    await act(async () => { vi.advanceTimersByTime(500) })
    expect(listGallery).toHaveBeenCalledTimes(count)
  })

  it('shows cached cards immediately and preserves them during a failed background refresh', async () => {
    await act(async () => root.unmount())
    const cached = { works: [{ id: 1, source: 'test', title: '缓存图纸', width: 1, height: 1, category: '动物', palette: ['#ffffff'], keys: ['白'], grid: '00', v: 2, tags: [] }], total: 21, hasMore: false, delivery: 'remote' }
    cachedGallery.mockReturnValue(cached)
    let rejectRefresh!: (error: Error) => void
    listGallery.mockImplementation(() => new Promise((_resolve, reject) => { rejectRefresh = reject }))
    root = createRoot(container)
    await act(async () => root.render(<MaterialsPage />))
    expect(container.querySelectorAll('.materials-weapp-card')).toHaveLength(1)
    expect(container.querySelector('.materials-weapp-page__state')).toBeNull()
    await act(async () => rejectRefresh(new Error('断网')))
    expect(container.querySelectorAll('.materials-weapp-card')).toHaveLength(1)
    expect(container.querySelector('.materials-weapp-page__state')).toBeNull()
    expect(container.querySelector('input')?.placeholder).toBe('总共21张素材点击搜索')
  })
})
