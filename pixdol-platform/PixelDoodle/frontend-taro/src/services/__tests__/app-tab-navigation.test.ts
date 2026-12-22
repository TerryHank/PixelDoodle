import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  pages: vi.fn(), back: vi.fn(), push: vi.fn(), redirect: vi.fn(), env: vi.fn()
}))
vi.mock('@tarojs/taro', () => ({ default: {
  getCurrentPages: mocks.pages, navigateBack: mocks.back,
  navigateTo: mocks.push, redirectTo: mocks.redirect
} }))
vi.mock('@/utils/runtime-env', () => ({ getRuntimeEnv: mocks.env }))
import { navigateAppTab } from '../app-tab-navigation'

describe('bottom navigation page lifecycle', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.env.mockReturnValue('weapp')
    mocks.pages.mockReturnValue([{ route: 'pages/home/index' }])
  })
  it('preserves home when visiting another tab then returns to that same page', async () => {
    await navigateAppTab('/pages/profile/index')
    expect(mocks.push).toHaveBeenCalledWith({ url: '/pages/profile/index' })
    mocks.pages.mockReturnValue([{ route: 'pages/home/index' }, { route: 'pages/profile/index' }])
    await navigateAppTab('/pages/home/index')
    expect(mocks.back).toHaveBeenCalledWith({ delta: 1 })
    expect(mocks.redirect).not.toHaveBeenCalled()
  })
  it('returns through multiple tabs without duplicating the home route', async () => {
    mocks.pages.mockReturnValue(['home', 'local-gallery', 'warehouse', 'profile'].map(p => ({ route: `pages/${p}/index` })))
    await navigateAppTab('/pages/home/index')
    expect(mocks.back).toHaveBeenCalledWith({ delta: 3 })
    expect(mocks.push).not.toHaveBeenCalled()
  })
  it.each(['home', 'tool'])('returns to the existing %s entry instead of pushing a second home', async entry => {
    mocks.pages.mockReturnValue([entry, 'local-gallery'].map(p => ({ route: `pages/${p}/index` })))
    await navigateAppTab('/pages/home/index')
    expect(mocks.back).toHaveBeenCalledWith({ delta: 1 })
    expect(mocks.push).not.toHaveBeenCalled()
  })
  it('treats a current legacy tool entry as already on home', async () => {
    mocks.pages.mockReturnValue([{ route: 'pages/tool/index' }])
    await navigateAppTab('/pages/home/index')
    expect(mocks.back).not.toHaveBeenCalled(); expect(mocks.push).not.toHaveBeenCalled()
  })
  it('uses canonical home for a legacy target when no home exists, preserving its query', async () => {
    mocks.pages.mockReturnValue([{ route: 'pages/profile/index' }])
    await navigateAppTab('/pages/tool/index?openConnection=1')
    expect(mocks.push).toHaveBeenCalledWith({ url: '/pages/home/index?openConnection=1' })
  })
  it('returns to the original home if both aliases already exist in the stack', async () => {
    mocks.pages.mockReturnValue(['tool', 'local-gallery', 'home', 'warehouse'].map(p => ({ route: `pages/${p}/index` })))
    await navigateAppTab('/pages/home/index')
    expect(mocks.back).toHaveBeenCalledWith({ delta: 3 })
    expect(mocks.push).not.toHaveBeenCalled()
  })
  it('ignores repeated taps until the in-flight navigation finishes', async () => {
    let resolve!: () => void
    mocks.push.mockReturnValue(new Promise<void>(done => { resolve = done }))
    const first = navigateAppTab('/pages/profile/index')
    await navigateAppTab('/pages/warehouse/index')
    expect(mocks.push).toHaveBeenCalledTimes(1)
    resolve()
    await first
  })
  it('propagates failure and unlocks navigation for retry', async () => {
    mocks.push.mockRejectedValueOnce(new Error('navigateTo:fail'))
    await expect(navigateAppTab('/pages/profile/index')).rejects.toThrow('navigateTo:fail')
    await navigateAppTab('/pages/profile/index')
    expect(mocks.push).toHaveBeenCalledTimes(2)
  })
  it('keeps the existing H5 navigation', async () => {
    mocks.env.mockReturnValue('h5')
    await navigateAppTab('/pages/profile/index')
    expect(mocks.redirect).toHaveBeenCalledWith({ url: '/pages/profile/index' })
  })
})
