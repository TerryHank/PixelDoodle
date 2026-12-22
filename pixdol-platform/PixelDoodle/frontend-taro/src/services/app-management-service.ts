import Taro from '@tarojs/taro'
import { requestJson } from './http'

const INSTALLATION_ID_KEY = 'pixeldoodle:installation-id:v1'
const INSTALL_REPORTED_KEY = 'pixeldoodle:install-reported:v1'

export interface FirmwareInfo {
  available: boolean
  version?: string
  download_url?: string
  sha256?: string
  release_notes?: string
  mandatory?: boolean
}

export interface DeviceRestrictionEvent {
  disabled: boolean
  message?: string
  event_id?: string
}

export function getInstallationId() {
  const existing = String(Taro.getStorageSync(INSTALLATION_ID_KEY) || '').trim()
  if (existing) return existing
  const created = `weapp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  Taro.setStorageSync(INSTALLATION_ID_KEY, created)
  return created
}

export function activateAppLicense(accessToken: string, key: string) {
  return requestJson<{ success: true; activated: true; label: string }>('/api/app/license', {
    method: 'POST',
    header: { authorization: `Bearer ${accessToken}` },
    data: { key }
  })
}

export function checkFirmware(input: { cid: number; pid: number; currentVersion?: string }) {
  return requestJson<FirmwareInfo>('/api/app/firmware/check', {
    method: 'POST',
    data: {
      cid: input.cid,
      pid: input.pid,
      current_version: input.currentVersion || ''
    }
  })
}

export function getDeviceRestriction(cid: number, pid: number) {
  return requestJson<DeviceRestrictionEvent>('/api/app/device-events', {
    method: 'POST',
    data: { cid, pid }
  })
}

export function reportAppTelemetry(
  eventType: 'install' | 'crash' | 'device_disabled_hit',
  payload: Record<string, unknown>
) {
  return requestJson<{ success: true }>('/api/app/telemetry', {
    method: 'POST',
    data: {
      event_type: eventType,
      installation_id: getInstallationId(),
      payload
    }
  })
}

export async function reportInstallationOnce(payload: Record<string, unknown>) {
  if (Taro.getStorageSync(INSTALL_REPORTED_KEY)) return false
  await reportAppTelemetry('install', payload)
  Taro.setStorageSync(INSTALL_REPORTED_KEY, true)
  return true
}
