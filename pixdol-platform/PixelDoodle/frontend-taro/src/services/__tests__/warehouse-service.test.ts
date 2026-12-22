import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestJson = vi.hoisted(() => vi.fn())
vi.mock('../http', () => ({ requestJson }))

import {
  adjustWarehouseCloud,
  enableWarehouseCloud,
  getWarehouseCloudState,
  resetWarehouseCloud,
  updateWarehouseCloudSettings
} from '../warehouse-service'

describe('warehouse cloud API contract', () => {
  beforeEach(() => requestJson.mockReset().mockResolvedValue({ items: [] }))

  it('authenticates reads, enable, settings, adjustments and reset', async () => {
    await getWarehouseCloudState('token-1')
    await enableWarehouseCloud('token-1')
    await updateWarehouseCloudSettings('token-1', {
      beads_per_gram: 100,
      low_threshold: 80
    })
    await adjustWarehouseCloud('token-1', [{
      color_code: 'A1',
      operation: 'in',
      amount: 2,
      unit: 'gram'
    }])
    await resetWarehouseCloud('token-1')

    expect(requestJson.mock.calls.map(([path]) => path)).toEqual([
      '/api/bean-warehouse/user-colors',
      '/api/bean-warehouse/enable',
      '/api/bean-warehouse/settings',
      '/api/bean-warehouse/inventory/adjustments',
      '/api/bean-warehouse/reset'
    ])
    requestJson.mock.calls.forEach(([, options]) => {
      expect(options.header).toEqual({ authorization: 'Bearer token-1' })
    })
    expect(requestJson.mock.calls[3][1].data).toEqual({
      adjustments: [{ color_code: 'A1', operation: 'in', amount: 2, unit: 'gram' }],
      allow_negative: false
    })
  })
})
