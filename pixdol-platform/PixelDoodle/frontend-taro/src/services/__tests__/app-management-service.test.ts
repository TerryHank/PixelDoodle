import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestJson = vi.hoisted(() => vi.fn())
const storage = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../http', () => ({ requestJson }))
vi.mock('@tarojs/taro', () => ({
  default: {
    getStorageSync: (key: string) => storage.get(key),
    setStorageSync: (key: string, value: unknown) => storage.set(key, value)
  }
}))

import {
  activateAppLicense,
  checkFirmware,
  getDeviceRestriction,
  reportAppTelemetry
} from '../app-management-service'

describe('app management API contract', () => {
  beforeEach(() => {
    requestJson.mockReset().mockResolvedValue({})
    storage.clear()
  })

  it('checks license, firmware, device events and reports anonymous telemetry', async () => {
    await activateAppLicense('token-1', 'KEY-12345678')
    await checkFirmware({ cid: 1, pid: 2, currentVersion: '1.4' })
    await getDeviceRestriction(1, 2)
    await reportAppTelemetry('install', { version: '14.3.37' })

    expect(requestJson.mock.calls.map(([path]) => path)).toEqual([
      '/api/app/license',
      '/api/app/firmware/check',
      '/api/app/device-events',
      '/api/app/telemetry'
    ])
    expect(requestJson.mock.calls[0][1].header).toEqual({ authorization: 'Bearer token-1' })
    expect(requestJson.mock.calls[3][1].data.installation_id).toMatch(/^weapp-/)
  })
})
