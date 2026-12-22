import { inStore } from '@/services/pixdol'
import type { BleAdapter } from './types'
import { isTauri } from '@tauri-apps/api/core'
import { resolveAdapterRuntime } from '@/adapters/runtime'
import { getRuntimeEnv } from '@/utils/runtime-env'
import { h5BleAdapter } from './h5'
import { rnBleAdapter } from './rn'
import { tauriBleAdapter } from './tauri'
import { weappBleAdapter } from './weapp'

const runtime = resolveAdapterRuntime(getRuntimeEnv())

// In a managed installation only the order-aware gateway owns the BLE link.
const managedDevice = async ():Promise<never> => {
  throw new Error('请从门店设备入口扫码，付款后投屏')
}
const managedAdapter: BleAdapter = {
  connectTargetDevice:managedDevice,
  activateDevice:managedDevice,
  sendImage:managedDevice,
  sendHighlight:managedDevice,
  scanWifiNetworks:managedDevice,
  connectWifiNetwork:managedDevice
}

export const bleAdapter = inStore ? managedAdapter :
  runtime === 'rn'
    ? rnBleAdapter
    : runtime === 'weapp'
      ? weappBleAdapter
      : isTauri()
        ? tauriBleAdapter
        : h5BleAdapter
