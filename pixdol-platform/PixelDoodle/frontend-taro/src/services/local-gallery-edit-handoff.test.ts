import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ storage: new Map<string, unknown>(), setPattern: vi.fn() }))
vi.mock('@tarojs/taro', () => ({ default: {
  setStorageSync: (key: string, value: unknown) => mocks.storage.set(key, value),
  getStorageSync: (key: string) => mocks.storage.get(key),
  removeStorageSync: (key: string) => mocks.storage.delete(key)
} }))
vi.mock('@/store/pattern-store', () => ({ usePatternStore: { setState: mocks.setPattern } }))
import { LOCAL_GALLERY_EDIT_HANDOFF_KEY, prepareLocalGalleryEdit, restoreLocalGalleryEditHandoff } from './local-gallery-edit-handoff'
const entry = { id:'one',title:'作品',createdAt:'now',sourceLabel:'local',gridSize:{width:1,height:1},totalBeads:1,palettePreset:'313',pixelMatrix:[['A1']],colorSummary:[{code:'A1',count:1,hex:'#fff'}] }

beforeEach(() => { mocks.storage.clear(); mocks.setPattern.mockClear() })

it('restores the exact selected work once across page module reloads', () => {
  prepareLocalGalleryEdit(entry as never)
  expect(mocks.storage.get(LOCAL_GALLERY_EDIT_HANDOFF_KEY)).toBe(entry)
  mocks.setPattern.mockClear()
  expect(restoreLocalGalleryEditHandoff()).toBe(true)
  expect(mocks.setPattern).toHaveBeenCalledWith(expect.objectContaining({ pixelMatrix:[['A1']], sessionId:'history-one' }))
  expect(mocks.storage.has(LOCAL_GALLERY_EDIT_HANDOFF_KEY)).toBe(false)
  expect(restoreLocalGalleryEditHandoff()).toBe(false)
})

it.each([null,{}, {id:'x',gridSize:{width:0,height:1},pixelMatrix:[],colorSummary:[]}])('rejects invalid handoff %o', value => {
  mocks.storage.set(LOCAL_GALLERY_EDIT_HANDOFF_KEY,value)
  expect(restoreLocalGalleryEditHandoff()).toBe(false)
  expect(mocks.setPattern).not.toHaveBeenCalled()
  expect(mocks.storage.has(LOCAL_GALLERY_EDIT_HANDOFF_KEY)).toBe(false)
})
