import { afterEach, expect, it, vi } from 'vitest'
import { getWeappRasterLoader, registerWeappRasterLoader } from './weapp-raster-loader'

afterEach(() => { registerWeappRasterLoader(null) })

it('unloading an old home page cannot unregister the current page image loader', () => {
  const first = { loadRaster: vi.fn() }
  const second = { loadRaster: vi.fn() }
  const releaseFirst = registerWeappRasterLoader(first)
  registerWeappRasterLoader(second)
  releaseFirst()
  expect(getWeappRasterLoader()).toBe(second)
})

it('returning to a cached page restores its loader even if the outgoing page unmounts afterwards', () => {
  const home = { loadRaster: vi.fn() }
  const other = { loadRaster: vi.fn() }
  registerWeappRasterLoader(home)
  const releaseOther = registerWeappRasterLoader(other)
  registerWeappRasterLoader(home)
  releaseOther()
  expect(getWeappRasterLoader()).toBe(home)
})
