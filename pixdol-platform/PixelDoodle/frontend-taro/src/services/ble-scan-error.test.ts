import { describe, expect, it } from 'vitest'
import { getBleScanErrorMessage } from './ble-scan-error'

describe('Bluetooth scan errors', () => {
  it('preserves a WeChat plain-object privacy failure', () => {
    const message = getBleScanErrorMessage({
      errMsg: 'openBluetoothAdapter:fail api scope is not declared in the privacy agreement',
      errCode: 112
    })
    expect(message).toContain('访问你的蓝牙')
    expect(message).toContain('api scope is not declared')
    expect(message).toContain('112')
  })

  it('distinguishes user denial, location errors and adapter unavailability', () => {
    expect(getBleScanErrorMessage({ errMsg: 'openBluetoothAdapter:fail auth deny' }))
      .toContain('蓝牙授权被拒绝')
    expect(getBleScanErrorMessage({ errMsg: 'startBluetoothDevicesDiscovery:fail location permission denied' }))
      .toContain('定位开关')
    expect(getBleScanErrorMessage({ errCode: 10001, errMsg: 'not available' }))
      .toContain('手机蓝牙不可用')
  })

  it('does not mislabel unknown errors as permission failures', () => {
    expect(getBleScanErrorMessage(new Error('adapter busy'))).toContain('adapter busy')
    expect(getBleScanErrorMessage(null)).toContain('未知蓝牙错误')
    expect(getBleScanErrorMessage(new Error('adapter busy'))).not.toContain('授权被拒绝')
  })
})
