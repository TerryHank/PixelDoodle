import Taro from '@tarojs/taro'
import { encodePng } from '@/services/local-export'
import {
  BLE_ACK_TIMEOUT_MS,
  BLE_ACTIVATION_NOTIFICATION,
  BLE_ACTIVATION_TIMEOUT_MS,
  BLE_ACTIVATION_UNLOCKED,
  BLE_CHARACTERISTIC_UUID,
  BLE_CHUNK_SIZE,
  BLE_GET_STATUS_PACKET,
  BLE_PREFERRED_MTU,
  BLE_SERVICE_UUID,
  BLE_STATUS_NOTIFICATION,
  BLE_STATUS_TIMEOUT_MS,
  BLE_WIFI_CONNECT_TIMEOUT_MS,
  BLE_WIFI_SCAN_CHARACTERISTIC_UUID,
  BLE_WIFI_CONNECT_PACKET,
  resolveBleChunkSizeForMtu,
  BLE_WIFI_SCAN_BEGIN,
  BLE_WIFI_SCAN_DATA,
  BLE_WIFI_SCAN_END,
  BLE_WIFI_SCAN_ERROR,
  BLE_WIFI_SCAN_PACKET
} from '@/constants/ble'
import {
  buildDeviceActivationPackets,
  buildHighlightPacket,
  buildImagePackets,
  buildWifiConnectPacket,
  decodeUtf8,
  pixelMatrixToRgb565Bytes,
  scaleAndCenterPixelMatrix,
  parseWifiScanResult
} from '@/utils/ble-packet'
import {
  BEAD_SCREEN_BLE_V1_4,
  BLE_V1_4_COMMAND,
  buildBleV14BoardModeFrame,
  buildBleV14BrightnessFrame,
  buildBleV14ClearAllFrame,
  buildBleV14DiyImageFrames,
  buildBleV14GetVersionFrame,
  buildBleV14HighlightFrames,
  buildBleV14RealtimePatchFrames,
  buildBleV14RotationFrame,
  buildBleV14ScreenPowerFrame,
  buildBleV14SyncTimeFrame,
  decodeBleV14DeviceInfo,
  decodeBleV14Frame,
  decodeBleV14Version,
  isBleV14DeviceName,
  sendBleV14Frames,
  type BleV14DeviceInfo,
  type BleV14VersionInfo
} from '@/protocols/bead-screen-ble-v1_4'
import {
  getV14HighlightPoints,
  renderDevicePattern,
  renderDeviceProjection,
  buildDeviceProjectionFrames,
  buildDeviceHighlightFramesByCode,
  buildDeviceDisplayFrames,
  normalizeRgb565Color,
  rgb565PayloadToRgb888
} from './v14-image'
import type { WifiScanResult } from '@/types/device'
import type { BleAdapter, BleDeviceStatus } from './types'

interface WeappBluetoothDeviceLike {
  deviceId?: string
  name?: string
  localName?: string
  RSSI?: number
  rssi?: number
  advertisData?: ArrayBuffer | ArrayBufferView | number[]
  advertisServiceUUIDs?: string[]
  serviceUUIDs?: string[]
}

interface NearbyBleDeviceRecord {
  key: string
  deviceId: string
  name: string
  uuid: string
  rssi: number
}

type BleWriteType = 'write' | 'writeNoResponse'

interface WeappBleCharacteristicProperties {
  write?: boolean
  writeDefault?: boolean
  writeNoResponse?: boolean
}

interface WeappBleCharacteristicLike {
  uuid?: string
  properties?: WeappBleCharacteristicProperties
}

let currentDeviceId = ''
let currentServiceId = ''
let currentImageCharacteristicId = ''
let currentWifiCharacteristicId = ''
let currentV14NotifyCharacteristicId = ''
let currentChunkPayloadSize = BLE_CHUNK_SIZE
let currentImageWriteType: BleWriteType = 'write'
let currentProtocol: 'legacy' | 'v1.4' = 'legacy'
let notificationReady = false
let listenerReady = false
let discoveryListenerReady = false
let discoveryActive = false
let wifiScanBuffer = ''
let wifiScanPendingResult: WifiScanResult[] | null = null
let wifiScanPendingError: Error | null = null
let wifiConnectPendingResult: string | null = null
let wifiConnectPendingError: Error | null = null
const nearbyBleDevices = new Map<string, NearbyBleDeviceRecord>()
let connectedDeviceRecord: NearbyBleDeviceRecord | null = null
let v14DeviceInfo: BleV14DeviceInfo | null = null
let v14VersionInfo: BleV14VersionInfo | null = null
let v14LastImage: Uint8Array | null = null
let v14LastProjectedImage: Uint8Array | null = null
let v14LastProjection: ReturnType<typeof renderDeviceProjection> | null = null
let highlightSendToken = 0
let v14ProjectionMasked = false

interface PendingWaiter<TValue> {
  timer: ReturnType<typeof setTimeout>
  resolve: (value: TValue) => void
  reject: (error: Error) => void
}

interface V14FrameWaiter extends PendingWaiter<Uint8Array> {
  type: number
}

let wifiScanWaiters: PendingWaiter<WifiScanResult[]>[] = []
let wifiConnectWaiters: PendingWaiter<string>[] = []
let activationWaiters: PendingWaiter<number>[] = []
let statusWaiters: PendingWaiter<BleDeviceStatus>[] = []
let v14FrameWaiters: V14FrameWaiter[] = []

const DEVICE_NAME_STORAGE_KEY = 'pixeldoodle:ble-device-names:v1'

function readDeviceNames(): Record<string, string> {
  try {
    const value = Taro.getStorageSync(DEVICE_NAME_STORAGE_KEY) as unknown
    return value && typeof value === 'object' ? value as Record<string, string> : {}
  } catch {
    return {}
  }
}

function displayDeviceName(record: NearbyBleDeviceRecord) {
  return readDeviceNames()[record.key] || record.name
}

function normalizeBleDeviceUuid(name?: string | null) {
  const match = name?.match(/(?:BeadCraft-|PDD_)([0-9A-F]{6,12})/i)
  return match?.[1]?.toUpperCase() || ''
}

function getBleDeviceName(device?: WeappBluetoothDeviceLike | null) {
  return String(device?.name || device?.localName || '').trim()
}

function toBytes(value: ArrayBuffer | ArrayBufferView | number[] | undefined) {
  if (!value) return null
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  if (Array.isArray(value)) return Uint8Array.from(value)
  return null
}

function hasProtocolManufacturerData(device?: WeappBluetoothDeviceLike | null) {
  const bytes = toBytes(device?.advertisData)
  if (!bytes) return false

  for (let offset = 0; offset <= bytes.length - 9; offset += 1) {
    if (
      bytes[offset] === 0x54 &&
      bytes[offset + 1] === 0x52 &&
      bytes[offset + 2] === 0x00 &&
      bytes[offset + 3] === 0x83 &&
      bytes[offset + 7] === 0x00 &&
      bytes[offset + 8] <= 3
    ) {
      return true
    }
  }

  // Windows/Android adapters may strip the two-byte company prefix and expose
  // the payload beginning at 0x00 0x83.
  for (let offset = 0; offset <= bytes.length - 7; offset += 1) {
    if (
      bytes[offset] === 0x00 &&
      bytes[offset + 1] === 0x83 &&
      bytes[offset + 5] === 0x00 &&
      bytes[offset + 6] <= 3
    ) {
      return true
    }
  }

  return false
}

function hasProtocolService(device?: WeappBluetoothDeviceLike | null) {
  const services = [
    ...(device?.advertisServiceUUIDs ?? []),
    ...(device?.serviceUUIDs ?? [])
  ].map((value) => String(value).toLowerCase())
  return services.some((value) =>
    value === BEAD_SCREEN_BLE_V1_4.serviceUuid ||
    value === BLE_SERVICE_UUID.toLowerCase() ||
    value === '00fa' ||
    value === 'fa'
  )
}

function isCompatibleBleDevice(device?: WeappBluetoothDeviceLike | null) {
  const name = getBleDeviceName(device)
  return (
    name.startsWith('BeadCraft-') ||
    isBleV14DeviceName(name) ||
    hasProtocolService(device) ||
    hasProtocolManufacturerData(device)
  )
}

function inferDeviceUuid(device?: WeappBluetoothDeviceLike | null) {
  const nameUuid = normalizeBleDeviceUuid(getBleDeviceName(device))
  if (nameUuid) return nameUuid

  const compactId = String(device?.deviceId || '').replace(/[^0-9a-f]/gi, '')
  return compactId.length >= 6 ? compactId.slice(-6).toUpperCase() : ''
}

function readDeviceRssi(device?: WeappBluetoothDeviceLike | null) {
  const value = device?.RSSI ?? device?.rssi
  return Number.isFinite(value) ? Number(value) : -999
}

function cacheNearbyBleDevice(device?: WeappBluetoothDeviceLike | null) {
  if (!device?.deviceId || !isCompatibleBleDevice(device)) {
    return
  }

  const name = getBleDeviceName(device)
  const uuid = inferDeviceUuid(device)
  const canonicalName =
    name.startsWith('BeadCraft-') || isBleV14DeviceName(name)
      ? name
      : uuid
        ? `PDD_${uuid}`
        : 'PDD 拼豆屏'
  const record: NearbyBleDeviceRecord = {
    key: device.deviceId,
    deviceId: device.deviceId,
    name: canonicalName,
    uuid,
    rssi: readDeviceRssi(device)
  }
  const previous = nearbyBleDevices.get(record.key)

  if (!previous || record.rssi >= previous.rssi) {
    nearbyBleDevices.set(record.key, record)
  }
}

function listNearbyBleDevices() {
  const merged = new Map<string, NearbyBleDeviceRecord>()

  if (connectedDeviceRecord) {
    merged.set(connectedDeviceRecord.key, connectedDeviceRecord)
  }

  nearbyBleDevices.forEach((record) => {
    merged.set(record.key, record)
  })

  return Array.from(merged.values()).sort((left, right) => right.rssi - left.rssi)
}

function toArrayBuffer(bytes: Uint8Array) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

function matchesTargetDevice(name: string, uuid?: string) {
  if (!uuid) {
    return name.startsWith('BeadCraft-') || isBleV14DeviceName(name)
  }

  return normalizeBleDeviceUuid(name) === uuid.trim().toUpperCase()
}

function matchesKnownDevice(record: NearbyBleDeviceRecord, deviceKey: string) {
  const normalizedKey = deviceKey.trim().toUpperCase()
  return (
    record.key === deviceKey ||
    record.uuid.trim().toUpperCase() === normalizedKey ||
    record.name.trim().toUpperCase() === normalizedKey
  )
}

async function wait(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

function clearWaiters<TValue>(
  waiters: PendingWaiter<TValue>[],
  errorMessage: string
) {
  while (waiters.length) {
    const waiter = waiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error(errorMessage))
    }
  }
}

function resetWifiSyncState() {
  wifiScanBuffer = ''
  wifiScanPendingResult = null
  wifiScanPendingError = null
  wifiConnectPendingResult = null
  wifiConnectPendingError = null
  currentChunkPayloadSize = BLE_CHUNK_SIZE
  currentImageWriteType = 'write'
  v14DeviceInfo = null
  v14VersionInfo = null
  v14LastImage = null
  v14LastProjectedImage = null
  v14LastProjection = null
  highlightSendToken += 1
  v14ProjectionMasked = false
  clearWaiters(wifiScanWaiters, '蓝牙连接已断开')
  clearWaiters(wifiConnectWaiters, '蓝牙连接已断开')
  clearWaiters(activationWaiters, '蓝牙连接已断开')
  clearWaiters(statusWaiters, '蓝牙连接已断开')
  clearWaiters(v14FrameWaiters, '蓝牙连接已断开')
}

function normalizeCharacteristicId(value: string) {
  return value.toLowerCase()
}

function readWeappPlatform() {
  if (typeof Taro.getSystemInfoSync !== 'function') {
    return ''
  }

  try {
    return String(Taro.getSystemInfoSync()?.platform || '').toLowerCase()
  } catch {
    return ''
  }
}

function resolvePreferredImageWriteType(
  properties?: WeappBleCharacteristicProperties
): BleWriteType {
  const supportsWriteNoResponse = Boolean(properties?.writeNoResponse)
  const supportsWriteDefault =
    properties?.writeDefault !== false && properties?.write !== false

  if (!supportsWriteNoResponse) {
    return 'write'
  }

  if (!supportsWriteDefault) {
    return 'writeNoResponse'
  }

  return readWeappPlatform() === 'android' ? 'writeNoResponse' : 'write'
}

function getActiveServiceId() {
  if (!currentServiceId) {
    throw new Error('蓝牙服务尚未准备完成')
  }

  return currentServiceId
}

function getActiveImageCharacteristicId() {
  if (!currentImageCharacteristicId) {
    throw new Error('图像写入特征值尚未准备完成')
  }

  return currentImageCharacteristicId
}

function getActiveWifiCharacteristicId() {
  return currentWifiCharacteristicId
}

function ensureBleListener() {
  if (listenerReady) {
    return
  }

  Taro.onBLEConnectionStateChange((result) => {
    if (result.deviceId === currentDeviceId && !result.connected) {
      nearbyBleDevices.delete(currentDeviceId)
      clearConnectedDevice()
    }
  })

  Taro.onBLECharacteristicValueChange((result) => {
    if (result.deviceId !== currentDeviceId) {
      return
    }

    const bytes = new Uint8Array(result.value)
    if (!bytes.length) {
      return
    }

    const characteristicId = normalizeCharacteristicId(result.characteristicId)
    const v14NotifyCharacteristicId = normalizeCharacteristicId(
      currentV14NotifyCharacteristicId || BEAD_SCREEN_BLE_V1_4.notifyUuid
    )
    if (currentProtocol === 'v1.4' && characteristicId === v14NotifyCharacteristicId) {
      let type: number
      try {
        type = decodeBleV14Frame(bytes).type
      } catch (error) {
        console.warn('忽略无法解析的 PDD V1.4 通知:', error)
        return
      }
      const index = v14FrameWaiters.findIndex((waiter) => waiter.type === type)
      if (index >= 0) {
        const [waiter] = v14FrameWaiters.splice(index, 1)
        clearTimeout(waiter.timer)
        waiter.resolve(bytes)
      }
      return
    }

    const imageCharacteristicId = normalizeCharacteristicId(
      currentImageCharacteristicId || BLE_CHARACTERISTIC_UUID
    )
    const code = bytes[0]

    if (
      characteristicId === imageCharacteristicId &&
      code === BLE_ACTIVATION_NOTIFICATION &&
      bytes.length >= 2
    ) {
      const waiter = activationWaiters.shift()
      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.resolve(bytes[1])
      }
      return
    }

    if (
      characteristicId === imageCharacteristicId &&
      code === BLE_STATUS_NOTIFICATION &&
      bytes.length >= 2
    ) {
      const waiter = statusWaiters.shift()
      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.resolve({ brightness: bytes[1], protocol: 'legacy' })
      }
      return
    }

    const wifiCharacteristicId = normalizeCharacteristicId(
      currentWifiCharacteristicId || BLE_WIFI_SCAN_CHARACTERISTIC_UUID
    )
    if (characteristicId !== wifiCharacteristicId) {
      return
    }

    const status = String.fromCharCode(code)
    const payload = decodeUtf8(bytes.slice(1))

    if (code === BLE_WIFI_SCAN_BEGIN) {
      wifiScanBuffer = ''
      return
    }

    if (code === BLE_WIFI_SCAN_DATA) {
      wifiScanBuffer += payload
      return
    }

    if (code === BLE_WIFI_SCAN_END) {
      const results = parseWifiScanResult(wifiScanBuffer)
      const waiter = wifiScanWaiters.shift()

      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.resolve(results)
      } else {
        wifiScanPendingResult = results
      }

      wifiScanBuffer = ''
      return
    }

    if (status === 'D') {
      const results = parseWifiScanResult(payload)
      const waiter = wifiScanWaiters.shift()

      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.resolve(results)
      } else {
        wifiScanPendingResult = results
      }

      wifiScanBuffer = ''
      return
    }

    if (code === BLE_WIFI_SCAN_ERROR || status === 'E') {
      const error = new Error(payload || 'ESP32 WiFi scan failed')
      const waiter = wifiScanWaiters.shift()

      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.reject(error)
      } else {
        wifiScanPendingError = error
      }

      wifiScanBuffer = ''
      return
    }

    if (status === 'C') {
      const waiter = wifiConnectWaiters.shift()

      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.resolve(payload.trim())
      } else {
        wifiConnectPendingResult = payload.trim()
      }

      return
    }

    if (status === 'F') {
      const error = new Error(payload || 'ESP32 WiFi connect failed')
      const waiter = wifiConnectWaiters.shift()

      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.reject(error)
      } else {
        wifiConnectPendingError = error
      }
    }
  })

  listenerReady = true
}

function ensureBleDiscoveryListener() {
  if (discoveryListenerReady) {
    return
  }

  Taro.onBluetoothDeviceFound((result) => {
    if (!discoveryActive) return
    const devices = Array.isArray(result.devices)
      ? result.devices
      : result.devices
        ? [result.devices]
        : []

    devices.forEach((device) => {
      cacheNearbyBleDevice(device)
    })
  })

  discoveryListenerReady = true
}

async function stopBleDiscovery() {
  try {
    await Taro.stopBluetoothDevicesDiscovery()
  } catch {
    // Ignore stop errors from stale or already-stopped scans.
  }
}

async function startBleDiscovery() {
  await Taro.openBluetoothAdapter()
  ensureBleListener()
  ensureBleDiscoveryListener()

  try {
    await Taro.startBluetoothDevicesDiscovery({
      allowDuplicatesKey: true
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!/already/iu.test(message)) {
      throw error
    }
  }
}

async function scanNearbyBeadCraftDevices(timeoutMs = 5000) {
  await stopBleDiscovery()
  nearbyBleDevices.clear()
  discoveryActive = true

  try {
    await startBleDiscovery()
    await wait(timeoutMs)
    return listNearbyBleDevices()
  } finally {
    discoveryActive = false
    await stopBleDiscovery()
  }
}

function waitForWifiScan(timeoutMs: number) {
  return new Promise<WifiScanResult[]>((resolve, reject) => {
    if (wifiScanPendingError) {
      const error = wifiScanPendingError
      wifiScanPendingError = null
      reject(error)
      return
    }

    if (wifiScanPendingResult) {
      const results = wifiScanPendingResult
      wifiScanPendingResult = null
      resolve(results)
      return
    }

    const waiter: PendingWaiter<WifiScanResult[]> = {
      timer: setTimeout(() => {
        const index = wifiScanWaiters.indexOf(waiter)
        if (index >= 0) {
          wifiScanWaiters.splice(index, 1)
        }
        reject(new Error('WiFi scan timeout'))
      }, timeoutMs),
      resolve,
      reject
    }

    wifiScanWaiters.push(waiter)
  })
}

function waitForWifiConnect(timeoutMs: number) {
  return new Promise<string>((resolve, reject) => {
    if (wifiConnectPendingError) {
      const error = wifiConnectPendingError
      wifiConnectPendingError = null
      reject(error)
      return
    }

    if (wifiConnectPendingResult) {
      const result = wifiConnectPendingResult
      wifiConnectPendingResult = null
      resolve(result)
      return
    }

    const waiter: PendingWaiter<string> = {
      timer: setTimeout(() => {
        const index = wifiConnectWaiters.indexOf(waiter)
        if (index >= 0) {
          wifiConnectWaiters.splice(index, 1)
        }
        reject(new Error('WiFi connect timeout'))
      }, timeoutMs),
      resolve,
      reject
    }

    wifiConnectWaiters.push(waiter)
  })
}

function waitForActivation(timeoutMs = BLE_ACTIVATION_TIMEOUT_MS) {
  return new Promise<number>((resolve, reject) => {
    const waiter: PendingWaiter<number> = {
      timer: setTimeout(() => {
        const index = activationWaiters.indexOf(waiter)
        if (index >= 0) {
          activationWaiters.splice(index, 1)
        }
        reject(new Error('设备解锁响应超时'))
      }, timeoutMs),
      resolve,
      reject
    }
    activationWaiters.push(waiter)
  })
}

function waitForStatus(timeoutMs = BLE_STATUS_TIMEOUT_MS) {
  return new Promise<BleDeviceStatus>((resolve, reject) => {
    const waiter: PendingWaiter<BleDeviceStatus> = {
      timer: setTimeout(() => {
        const index = statusWaiters.indexOf(waiter)
        if (index >= 0) statusWaiters.splice(index, 1)
        reject(new Error('BLE status timeout'))
      }, timeoutMs),
      resolve,
      reject
    }
    statusWaiters.push(waiter)
  })
}

function waitForV14Frame(type: number, timeoutMs = BLE_ACK_TIMEOUT_MS) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const waiter: V14FrameWaiter = {
      type,
      timer: setTimeout(() => {
        const index = v14FrameWaiters.indexOf(waiter)
        if (index >= 0) v14FrameWaiters.splice(index, 1)
        reject(new Error(`等待 PDD V1.4 响应 0x${type.toString(16).padStart(4, '0')} 超时`))
      }, timeoutMs),
      resolve,
      reject
    }
    v14FrameWaiters.push(waiter)
  })
}

function rejectLatestV14Waiter(error: Error) {
  const waiter = v14FrameWaiters.pop()
  if (!waiter) return
  clearTimeout(waiter.timer)
  waiter.reject(error)
}

function rejectLatestActivationWaiter(error: Error) {
  const waiter = activationWaiters.pop()
  if (!waiter) return
  clearTimeout(waiter.timer)
  waiter.reject(error)
}

function activationError(status: number) {
  return new Error(
    ({
      0x00: '设备仍处于锁定状态',
      0x02: '设备授权令牌格式错误',
      0x03: '授权令牌不属于当前设备',
      0x04: '设备授权签名校验失败',
      0x05: '设备授权序列已使用或已被更新令牌取代',
      0x06: '设备尚未烧录授权密钥',
      0x07: '设备授权令牌已超过绝对有效期'
    } as Record<number, string>)[status] || `设备解锁失败（状态 ${status}）`
  )
}

async function ensureBleCharacteristicConfig(deviceId: string) {
  const servicesResult = await Taro.getBLEDeviceServices({
    deviceId
  })
  const expectedServiceId = currentProtocol === 'v1.4'
    ? BEAD_SCREEN_BLE_V1_4.serviceUuid
    : BLE_SERVICE_UUID
  const service = servicesResult.services.find(
    (item) => normalizeCharacteristicId(item.uuid) === normalizeCharacteristicId(expectedServiceId)
  ) || null

  if (!service?.uuid) {
    throw new Error(currentProtocol === 'v1.4' ? '未找到 PDD V1.4 蓝牙服务' : '未找到 BeadCraft 蓝牙服务')
  }

  const characteristicsResult = await Taro.getBLEDeviceCharacteristics({
    deviceId,
    serviceId: service.uuid
  })
  const imageCharacteristicId = currentProtocol === 'v1.4'
    ? BEAD_SCREEN_BLE_V1_4.writeUuid
    : BLE_CHARACTERISTIC_UUID
  const imageCharacteristic = characteristicsResult.characteristics.find(
    (item) => normalizeCharacteristicId(item.uuid) === normalizeCharacteristicId(imageCharacteristicId)
  ) || null
  const v14NotifyCharacteristic = currentProtocol === 'v1.4'
    ? characteristicsResult.characteristics.find(
        (item) => normalizeCharacteristicId(item.uuid) === normalizeCharacteristicId(BEAD_SCREEN_BLE_V1_4.notifyUuid)
      ) || null
    : null
  const wifiCharacteristic =
    currentProtocol === 'legacy' ? characteristicsResult.characteristics.find(
      (item) =>
        normalizeCharacteristicId(item.uuid) ===
        normalizeCharacteristicId(BLE_WIFI_SCAN_CHARACTERISTIC_UUID)
    ) || null : null

  if (!imageCharacteristic?.uuid) {
    throw new Error('未找到图像传输特征值')
  }
  if (currentProtocol === 'v1.4' && !v14NotifyCharacteristic?.uuid) {
    throw new Error('未找到 PDD V1.4 通知特征值')
  }

  currentServiceId = service.uuid
  currentImageCharacteristicId = imageCharacteristic.uuid
  currentWifiCharacteristicId = wifiCharacteristic?.uuid || ''
  currentV14NotifyCharacteristicId = v14NotifyCharacteristic?.uuid || ''
  currentImageWriteType = resolvePreferredImageWriteType(
    (imageCharacteristic as WeappBleCharacteristicLike).properties
  )
}

async function negotiateBleMtu(deviceId: string) {
  currentChunkPayloadSize = BLE_CHUNK_SIZE

  if (typeof Taro.setBLEMTU !== 'function') {
    return
  }

  try {
    const result = await Taro.setBLEMTU({
      deviceId,
      mtu: BLE_PREFERRED_MTU
    })
    const negotiatedMtu =
      typeof result?.mtu === 'number' && Number.isFinite(result.mtu)
        ? result.mtu
        : BLE_PREFERRED_MTU

    currentChunkPayloadSize = resolveBleChunkSizeForMtu(negotiatedMtu)
  } catch {
    currentChunkPayloadSize = BLE_CHUNK_SIZE
  }

  if (typeof Taro.getBLEMTU !== 'function') {
    return
  }

  try {
    const result = await Taro.getBLEMTU({
      deviceId,
      writeType: currentImageWriteType
    })
    const mtu =
      typeof result?.mtu === 'number'
        ? result.mtu
        : Number.parseInt(String(result?.mtu ?? ''), 10)

    if (Number.isFinite(mtu) && mtu > 0) {
      currentChunkPayloadSize = resolveBleChunkSizeForMtu(mtu)
    }
  } catch {
    // Ignore unsupported getBLEMTU on this platform and keep negotiated/default chunk size.
  }
}

async function discoverTargetDevice(uuid?: string) {
  const devices = await scanNearbyBeadCraftDevices()
  const matchedDevice =
    devices.find((item) => matchesTargetDevice(item.name, uuid)) || null

  if (!matchedDevice) {
    throw new Error('未找到附近的 BeadCraft 或 PDD 蓝牙设备')
  }

  return matchedDevice
}

function ensureConnectedDevice() {
  if (!currentDeviceId) {
    throw new Error('蓝牙设备尚未连接')
  }

  return currentDeviceId
}

async function enableNotifications(deviceId: string) {
  if (notificationReady) {
    return
  }

  const serviceId = getActiveServiceId()
  const imageCharacteristicId = currentProtocol === 'v1.4'
    ? currentV14NotifyCharacteristicId
    : getActiveImageCharacteristicId()
  if (!imageCharacteristicId) {
    throw new Error('蓝牙通知特征值尚未准备完成')
  }
  await Taro.notifyBLECharacteristicValueChange({
    deviceId,
    serviceId,
    characteristicId: imageCharacteristicId,
    state: true
  })
  const wifiCharacteristicId = currentProtocol === 'legacy'
    ? getActiveWifiCharacteristicId()
    : ''
  if (wifiCharacteristicId) {
    await Taro.notifyBLECharacteristicValueChange({
      deviceId,
      serviceId,
      characteristicId: wifiCharacteristicId,
      state: true
    })
  }

  notificationReady = true
  await wait(200)
}

async function writeCommand(bytes: Uint8Array) {
  const deviceId = ensureConnectedDevice()
  const serviceId = getActiveServiceId()
  const characteristicId = getActiveImageCharacteristicId()
  await Taro.writeBLECharacteristicValue({
    deviceId,
    serviceId,
    characteristicId,
    value: toArrayBuffer(bytes),
    writeType: currentImageWriteType
  })
}

async function requestV14Frame(frame: Uint8Array, expectedType: number) {
  const response = waitForV14Frame(expectedType)
  try {
    await sendBleV14Frames([frame], writeCommand, {
      maxWriteBytes: currentChunkPayloadSize
    })
  } catch (error) {
    rejectLatestV14Waiter(error instanceof Error ? error : new Error('PDD V1.4 指令发送失败'))
  }
  return await response
}

async function readV14DeviceInfo() {
  const now = new Date()
  const response = await requestV14Frame(
    buildBleV14SyncTimeFrame({
      hour: now.getHours(),
      minute: now.getMinutes(),
      second: now.getSeconds()
    }),
    BLE_V1_4_COMMAND.DEVICE_INFO_AND_TIME
  )
  v14DeviceInfo = decodeBleV14DeviceInfo(response)
  return v14DeviceInfo
}

async function readV14VersionInfo() {
  const response = await requestV14Frame(
    buildBleV14GetVersionFrame(),
    BLE_V1_4_COMMAND.GET_VERSION
  )
  v14VersionInfo = decodeBleV14Version(response)
  return v14VersionInfo
}

async function assertV14Control(frame: Uint8Array, type: number, message: string) {
  const response = await requestV14Frame(frame, type)
  if (decodeBleV14Frame(response).payload[0] !== 1) {
    throw new Error(message)
  }
}

async function prepareV14Display() {
  v14LastProjectedImage = null
  await assertV14Control(
    buildBleV14ScreenPowerFrame(true),
    BLE_V1_4_COMMAND.SCREEN_POWER,
    'PDD 屏幕开启失败'
  )
  await assertV14Control(
    buildBleV14BoardModeFrame(1),
    BLE_V1_4_COMMAND.BOARD_MODE,
    'PDD 进入 DIY 显示模式失败'
  )
}

async function sendV14PatternImage(image: Uint8Array, onProgress?: (percent: number) => void) {
  onProgress?.(0)
  await prepareV14Display()
  const info = v14DeviceInfo!
  const payload = info.width < 78 ? encodePng({ width: info.width, height: info.height, data: image }) : image
  const frames = buildBleV14DiyImageFrames(payload)
  for (let index = 0; index < frames.length; index += 1) {
    const response = await requestV14Frame(frames[index], BLE_V1_4_COMMAND.DIY_IMAGE)
    const status = decodeBleV14Frame(response).payload[0]
    if (status !== (index === frames.length - 1 ? 1 : 3)) {
      throw new Error(`PDD 图案第 ${index + 1}/${frames.length} 帧被拒绝（状态 ${status ?? '空'}）`)
    }
    onProgress?.(Math.round(Math.min((index + 1) * BEAD_SCREEN_BLE_V1_4.maxDataBytesPerFrame, payload.length) / payload.length * 100))
  }
  v14LastImage = image
  v14LastProjectedImage = image
  v14ProjectionMasked = false
}

function clearConnectedDevice() {
  currentDeviceId = ''
  currentServiceId = ''
  currentImageCharacteristicId = ''
  currentWifiCharacteristicId = ''
  currentV14NotifyCharacteristicId = ''
  currentProtocol = 'legacy'
  notificationReady = false
  connectedDeviceRecord = null
  resetWifiSyncState()
}

export const weappBleAdapter: BleAdapter = {
  async scanNearbyDevices() {
    const devices = await scanNearbyBeadCraftDevices()
    return devices.map((device) => ({
      key: device.key,
      name: displayDeviceName(device),
      uuid: device.uuid
    }))
  },

  async connectTargetDevice(uuid) {
    const targetDevice = await discoverTargetDevice(uuid)
    currentProtocol = isBleV14DeviceName(targetDevice.name) ? 'v1.4' : 'legacy'
    currentDeviceId = targetDevice.deviceId
    currentServiceId = ''
    currentImageCharacteristicId = ''
    currentWifiCharacteristicId = ''
    currentV14NotifyCharacteristicId = ''
    notificationReady = false
    resetWifiSyncState()

    await Taro.createBLEConnection({
      deviceId: currentDeviceId
    })
    await ensureBleCharacteristicConfig(currentDeviceId)
    await negotiateBleMtu(currentDeviceId)
    await enableNotifications(currentDeviceId)
    connectedDeviceRecord = targetDevice
    if (currentProtocol === 'v1.4') {
      await readV14DeviceInfo()
      await readV14VersionInfo()
    }
    return targetDevice.uuid || null
  },

  async connectKnownDevice(deviceKey) {
    if (!deviceKey) {
      throw new Error('缺少蓝牙设备标识')
    }

    let targetDevice = listNearbyBleDevices().find((device) =>
      matchesKnownDevice(device, deviceKey)
    )
    if (!targetDevice) {
      targetDevice = (await scanNearbyBeadCraftDevices()).find((device) =>
        matchesKnownDevice(device, deviceKey)
      )
    }

    if (!targetDevice) {
      throw new Error('未找到指定的 BeadCraft 或 PDD 蓝牙设备')
    }

    if (
      currentDeviceId === targetDevice.deviceId &&
      connectedDeviceRecord?.key === targetDevice.key &&
      notificationReady
    ) {
      return targetDevice.uuid || null
    }

    currentProtocol = isBleV14DeviceName(targetDevice.name) ? 'v1.4' : 'legacy'
    currentDeviceId = targetDevice.deviceId
    currentServiceId = ''
    currentImageCharacteristicId = ''
    currentWifiCharacteristicId = ''
    currentV14NotifyCharacteristicId = ''
    notificationReady = false
    resetWifiSyncState()

    await Taro.createBLEConnection({
      deviceId: currentDeviceId
    })
    await ensureBleCharacteristicConfig(currentDeviceId)
    await negotiateBleMtu(currentDeviceId)
    await enableNotifications(currentDeviceId)
    connectedDeviceRecord = targetDevice
    if (currentProtocol === 'v1.4') {
      await readV14DeviceInfo()
      await readV14VersionInfo()
    }

    return targetDevice.uuid || null
  },

  async readStatus() {
    ensureConnectedDevice()
    if (currentProtocol === 'v1.4') {
      const info = await readV14DeviceInfo()
      const version = v14VersionInfo ?? await readV14VersionInfo()
      return {
        brightness: info.brightness,
        boardWidth: info.width,
        boardHeight: info.height,
        rotationDegrees: info.rotation * 90,
        passwordFlag: info.passwordFlag,
        firmwareVersion: version.version,
        cid: version.cid,
        pid: version.pid,
        protocol: 'v1.4'
      }
    }
    const status = waitForStatus()
    try {
      await writeCommand(Uint8Array.from([BLE_GET_STATUS_PACKET]))
    } catch (error) {
      const waiter = statusWaiters.pop()
      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.reject(error instanceof Error ? error : new Error('BLE status request failed'))
      }
    }
    return await status
  },

  async disconnect() {
    const deviceId = currentDeviceId
    if (deviceId) {
      await Taro.closeBLEConnection({ deviceId }).catch(() => undefined)
    }
    nearbyBleDevices.delete(deviceId)
    clearConnectedDevice()
  },

  async setBrightness(brightness) {
    ensureConnectedDevice()
    if (currentProtocol !== 'v1.4') throw new Error('当前设备协议不支持小程序亮度控制')
    const value = Math.max(10, Math.min(100, Math.round(brightness)))
    await assertV14Control(
      buildBleV14BrightnessFrame(value),
      BLE_V1_4_COMMAND.SET_BRIGHTNESS,
      'PDD 亮度设置失败'
    )
    if (v14DeviceInfo) v14DeviceInfo = { ...v14DeviceInfo, brightness: value }
  },

  async setScreenPower(enabled) {
    ensureConnectedDevice()
    if (currentProtocol !== 'v1.4') throw new Error('当前设备协议不支持小程序电源控制')
    await assertV14Control(
      buildBleV14ScreenPowerFrame(enabled),
      BLE_V1_4_COMMAND.SCREEN_POWER,
      enabled ? 'PDD 屏幕开启失败' : 'PDD 屏幕关闭失败'
    )
  },

  async clearScreen() {
    ensureConnectedDevice()
    if (currentProtocol !== 'v1.4') throw new Error('当前设备协议不支持小程序硬件清屏')
    await assertV14Control(
      buildBleV14ClearAllFrame(),
      BLE_V1_4_COMMAND.CLEAR_ALL,
      'PDD 硬件清屏失败'
    )
    v14LastImage = null
    v14LastProjectedImage = null
  },

  async setRotation(degrees) {
    ensureConnectedDevice()
    if (currentProtocol !== 'v1.4') throw new Error('当前设备协议不支持小程序硬件旋转')
    const rotation = (degrees / 90) as 0 | 1 | 2 | 3
    await assertV14Control(
      buildBleV14RotationFrame(rotation),
      BLE_V1_4_COMMAND.SET_ROTATION,
      'PDD 硬件旋转失败'
    )
    if (v14DeviceInfo) v14DeviceInfo = { ...v14DeviceInfo, rotation }
  },

  async renameDevice(deviceKey, name) {
    const normalized = name.trim().slice(0, 20)
    if (!deviceKey || !normalized) throw new Error('设备名称不能为空')
    const names = readDeviceNames()
    const resolvedKey = connectedDeviceRecord && (
      connectedDeviceRecord.key === deviceKey || connectedDeviceRecord.uuid === deviceKey.trim().toUpperCase()
    ) ? connectedDeviceRecord.key : deviceKey
    names[resolvedKey] = normalized
    Taro.setStorageSync(DEVICE_NAME_STORAGE_KEY, names)
  },

  async sendImage(payload) {
    const deviceId = ensureConnectedDevice()

    if (currentProtocol === 'v1.4') {
      const info = v14DeviceInfo ?? await readV14DeviceInfo()
      const image = rgb565PayloadToRgb888(payload, info.width, info.height)
      await sendV14PatternImage(image)
      return
    }

    for (const packet of buildImagePackets(payload, currentChunkPayloadSize)) {
      await Taro.writeBLECharacteristicValue({
        deviceId,
        serviceId: getActiveServiceId(),
        characteristicId: getActiveImageCharacteristicId(),
        value: toArrayBuffer(packet),
        writeType: currentImageWriteType
      })
    }
  },

  async sendPattern(input) {
    ensureConnectedDevice()
    if (input.fullImage) input.onProgress?.(0)
    if (currentProtocol !== 'v1.4') {
      const muted = new Set(input.mutedCodes)
      const matrix = input.pixelMatrix.map(row => row.map(code => code && muted.has(code) ? null : code))
      await this.sendImage(pixelMatrixToRgb565Bytes(scaleAndCenterPixelMatrix(matrix, Math.max(matrix.length, matrix[0]?.length ?? 0)), input.palette))
      return
    }
    const info = v14DeviceInfo ?? await readV14DeviceInfo()
    const projection = renderDeviceProjection({ ...input, mutedCodes: [] }, info.width, info.height)
    const displayProjection = renderDeviceProjection(input, info.width, info.height)
    const image = projection.image
    const display = displayProjection.image
    const masked = Boolean(input.mutedCodes?.length)
    try {
      if (input.fullImage) {
        await sendV14PatternImage(display, input.onProgress)
        v14LastImage = image
        v14LastProjectedImage = display
        v14LastProjection = projection
        v14ProjectionMasked = masked
        return
      }
      if (!v14LastProjectedImage) {
        if (!v14LastImage) {
          await sendV14PatternImage(image)
        } else {
          // Realtime mode may invalidate the diff cache, but the last full image
          // is still on the panel. Reuse it so a colour toggle never re-uploads it.
          v14LastProjectedImage = v14LastImage
        }
      }
      const changed = display.some((value, index) => value !== v14LastProjectedImage![index])
      if (changed) {
        if ((masked || v14ProjectionMasked) && info.width < 78) {
          await sendV14PatternImage(display)
        } else {
          const frames = masked || v14ProjectionMasked
            ? buildDeviceProjectionFrames(displayProjection)
            : buildDeviceDisplayFrames(display, info.width, v14LastProjectedImage!)
          await sendBleV14Frames(frames, writeCommand, {
            maxWriteBytes: currentChunkPayloadSize,
            frameGapMs: BEAD_SCREEN_BLE_V1_4.highlightFrameGapMs
          })
        }
      }
      v14LastImage = image
      v14LastProjectedImage = display
      v14LastProjection = projection
      v14ProjectionMasked = masked
    } catch (error) {
      v14LastProjectedImage = null
      throw error
    }
  },

  async sendRealtimePatch(input) {
    ensureConnectedDevice()
    if (currentProtocol !== 'v1.4') {
      throw new Error('当前硬件协议不支持实时画笔同步')
    }
    if (input.points.length === 0) return
    v14LastProjectedImage = null
    const frames = buildBleV14RealtimePatchFrames({
      effect: input.effect,
      rgb: input.rgb,
      points: input.points
    })
    await sendBleV14Frames(frames, writeCommand, {
      maxWriteBytes: currentChunkPayloadSize
    })
  },

  async sendHighlightCode(code) {
    ensureConnectedDevice()
    if (currentProtocol !== 'v1.4') {
      throw new Error('当前设备协议不支持按色号高亮')
    }
    if (!v14LastProjection || !v14LastImage) {
      throw new Error('请先把当前图案发送到拼豆板，再使用颜色高亮')
    }
    const token = ++highlightSendToken
    if (!code) {
      await sendV14PatternImage(v14LastImage)
      if (token === highlightSendToken) v14LastProjectedImage = v14LastImage
      return
    }
    const frames = buildDeviceHighlightFramesByCode(v14LastProjection, code)
    for (let index = 0; index < frames.length; index += 1) {
      if (token !== highlightSendToken) return
      await sendBleV14Frames([frames[index]], writeCommand, {
        maxWriteBytes: currentChunkPayloadSize
      })
      if (index + 1 < frames.length) {
        await new Promise<void>((resolve) => setTimeout(resolve, BEAD_SCREEN_BLE_V1_4.highlightFrameGapMs))
      }
    }
    if (token === highlightSendToken) v14LastProjectedImage = null
  },

  async enterRealtimeMode() {
    ensureConnectedDevice()
    if (currentProtocol !== 'v1.4') {
      return
    }
    v14LastProjectedImage = null
    await assertV14Control(
      buildBleV14BoardModeFrame(1),
      BLE_V1_4_COMMAND.BOARD_MODE,
      'PDD 进入实时画板模式失败'
    )
  },

  async activateDevice(accessToken) {
    ensureConnectedDevice()
    if (currentProtocol === 'v1.4') {
      const info = v14DeviceInfo ?? await readV14DeviceInfo()
      if (info.passwordFlag === 0) return
      throw new Error('PDD V1.4 协议未定义支付授权解锁指令，已阻止发送旧版解锁包')
    }
    const statusPromise = waitForActivation()
    try {
      for (const packet of buildDeviceActivationPackets(accessToken)) {
        await writeCommand(packet)
      }
    } catch (error) {
      rejectLatestActivationWaiter(
        error instanceof Error ? error : new Error('设备授权包发送失败')
      )
    }
    const status = await statusPromise
    if (status !== BLE_ACTIVATION_UNLOCKED) {
      throw activationError(status)
    }
  },

  async sendHighlight(colors) {
    const deviceId = ensureConnectedDevice()
    v14LastProjectedImage = null

    if (currentProtocol === 'v1.4') {
      const info = v14DeviceInfo ?? await readV14DeviceInfo()
      if (!v14LastImage && colors.length > 0) {
        throw new Error('请先把当前图案发送到拼豆板，再使用颜色高亮')
      }
      const frames = colors.length === 0
        ? buildBleV14HighlightFrames({ rgb: [0, 0, 0], points: [] })
        : colors.flatMap((color) => {
            const normalizedColor = normalizeRgb565Color(color)
            return buildBleV14HighlightFrames({
              rgb: normalizedColor,
              points: getV14HighlightPoints(
                v14LastImage as Uint8Array,
                info.width,
                info.height,
                normalizedColor
              )
            })
          })
      await sendBleV14Frames(frames, writeCommand, {
        maxWriteBytes: currentChunkPayloadSize,
        frameGapMs: BEAD_SCREEN_BLE_V1_4.highlightFrameGapMs
      })
      return
    }
    const packet = buildHighlightPacket(colors)

    await Taro.writeBLECharacteristicValue({
      deviceId,
      serviceId: getActiveServiceId(),
      characteristicId: getActiveImageCharacteristicId(),
      value: toArrayBuffer(packet),
      writeType: currentImageWriteType
    })
  },

  async scanWifiNetworks() {
    ensureConnectedDevice()
    if (currentProtocol === 'v1.4') {
      throw new Error('PDD V1.4 协议未提供 WiFi 扫描与配网指令')
    }
    wifiScanBuffer = ''
    wifiScanPendingError = null
    wifiScanPendingResult = null

    const waitTask = waitForWifiScan(15000)
    await writeCommand(Uint8Array.from([BLE_WIFI_SCAN_PACKET]))
    return waitTask
  },

  async connectWifiNetwork({ ssid, password }) {
    ensureConnectedDevice()

    if (currentProtocol === 'v1.4') {
      throw new Error('PDD V1.4 协议未提供 WiFi 扫描与配网指令')
    }

    if (!ssid.trim()) {
      throw new Error('请选择要连接的 WiFi 热点')
    }

    wifiConnectPendingError = null
    wifiConnectPendingResult = null

    const packet = buildWifiConnectPacket(ssid.trim(), password ?? '')
    if (packet[0] !== BLE_WIFI_CONNECT_PACKET) {
      throw new Error('WiFi 配网数据包构造失败')
    }

    const waitTask = waitForWifiConnect(BLE_WIFI_CONNECT_TIMEOUT_MS)
    await writeCommand(packet)
    return waitTask
  }
}
