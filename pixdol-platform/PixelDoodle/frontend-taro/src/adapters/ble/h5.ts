import {
  BLE_ACTIVATION_NOTIFICATION,
  BLE_ACTIVATION_TIMEOUT_MS,
  BLE_ACTIVATION_UNLOCKED,
  BLE_ACK_TIMEOUT_MS,
  BLE_CHARACTERISTIC_UUID,
  BLE_CHUNK_SIZE,
  BLE_WIFI_CONNECT_TIMEOUT_MS,
  BLE_PACKET_GAP_MS,
  BLE_SERVICE_UUID,
  BLE_WIFI_SCAN_BEGIN,
  BLE_WIFI_SCAN_CHARACTERISTIC_UUID,
  BLE_WIFI_CONNECT_PACKET,
  BLE_WIFI_SCAN_DATA,
  BLE_WIFI_SCAN_END,
  BLE_WIFI_SCAN_ERROR,
  BLE_WIFI_SCAN_PACKET,
  BLE_WIFI_SCAN_TIMEOUT_MS,
  BLE_GET_STATUS_PACKET,
  BLE_STATUS_NOTIFICATION,
  BLE_STATUS_TIMEOUT_MS
} from '@/constants/ble'
import {
  buildDeviceActivationPackets,
  buildWifiConnectPacket,
  buildHighlightPacket,
  buildImagePackets,
  decodeUtf8,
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
  normalizeRgb565Color,
  rgb565PayloadToRgb888
} from './v14-image'
import type { BleAdapter, BleDeviceStatus, BleKnownDevice } from './types'

interface AckWaiter {
  timer: ReturnType<typeof setTimeout>
  resolve: (value: number) => void
  reject: (error: Error) => void
}

interface StatusWaiter {
  timer: ReturnType<typeof setTimeout>
  resolve: (value: BleDeviceStatus) => void
  reject: (error: Error) => void
}

interface ActivationWaiter {
  timer: ReturnType<typeof setTimeout>
  resolve: (value: number) => void
  reject: (error: Error) => void
}

interface V14FrameWaiter {
  type: number
  timer: ReturnType<typeof setTimeout>
  resolve: (value: Uint8Array) => void
  reject: (error: Error) => void
}

let bleDevice: BluetoothDevice | null = null
const connectionStateListeners = new Set<(connected: boolean) => void>()

function emitConnectionState(connected: boolean) {
  connectionStateListeners.forEach((listener) => listener(connected))
}
let imageCharacteristic: BluetoothRemoteGATTCharacteristic | null = null
let wifiCharacteristic: BluetoothRemoteGATTCharacteristic | null = null
let v14NotifyCharacteristic: BluetoothRemoteGATTCharacteristic | null = null
let v14DeviceInfo: BleV14DeviceInfo | null = null
let v14VersionInfo: BleV14VersionInfo | null = null
let v14LastImage: Uint8Array | null = null
let imageNotifyReady = false
let wifiNotifyReady = false
let v14NotifyReady = false
let ackWaiters: AckWaiter[] = []
let statusWaiters: StatusWaiter[] = []
let activationWaiters: ActivationWaiter[] = []
let v14FrameWaiters: V14FrameWaiter[] = []

const DEVICE_NAME_STORAGE_KEY = 'pixeldoodle:ble-device-names:v1'

function readDeviceNames(): Record<string, string> {
  try {
    const value = globalThis.localStorage?.getItem(DEVICE_NAME_STORAGE_KEY)
    const parsed: unknown = value ? JSON.parse(value) : null
    return parsed && typeof parsed === 'object' ? parsed as Record<string, string> : {}
  } catch {
    return {}
  }
}

function writeDeviceNames(value: Record<string, string>) {
  try {
    globalThis.localStorage?.setItem(DEVICE_NAME_STORAGE_KEY, JSON.stringify(value))
  } catch {
    // The nickname is optional when browser storage is unavailable.
  }
}

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

function normalizeBleDeviceUuid(name?: string | null) {
  const match = name?.match(/(?:BeadCraft-|PDD_)([0-9A-F]{6,12})/i)
  return match?.[1]?.toUpperCase() || ''
}

function matchesBleDeviceUuid(expected?: string, actual?: string) {
  const normalizedExpected = expected?.trim().toUpperCase() || ''
  const normalizedActual = actual?.trim().toUpperCase() || ''
  return (
    !normalizedExpected ||
    normalizedExpected === normalizedActual ||
    (Math.min(normalizedExpected.length, normalizedActual.length) >= 6 &&
      (normalizedExpected.endsWith(normalizedActual) ||
        normalizedActual.endsWith(normalizedExpected)))
  )
}

function isWebBluetoothAvailable() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth
}

function getBleDeviceKey(device?: BluetoothDevice | null) {
  if (!device) {
    return ''
  }

  return device.id || normalizeBleDeviceUuid(device.name) || device.name || ''
}

function isTargetBleDevice(
  device?: Pick<BluetoothDevice, 'name'> | null
): device is BluetoothDevice {
  return !!device?.name && (
    device.name.startsWith('BeadCraft-') || isBleV14DeviceName(device.name)
  )
}

function isConnectedV14Device() {
  return isBleV14DeviceName(bleDevice?.name)
}

function mergeKnownBleDevices(devices: BluetoothDevice[] = []) {
  const merged = new Map<string, BluetoothDevice>()
  ;[...devices, bleDevice].filter(isTargetBleDevice).forEach((device) => {
    const key = getBleDeviceKey(device)
    if (!key || merged.has(key)) {
      return
    }
    merged.set(key, device)
  })
  return Array.from(merged.values())
}

function serializeKnownDevice(device: BluetoothDevice): BleKnownDevice {
  const key = getBleDeviceKey(device)
  return {
    key,
    name: readDeviceNames()[key] || device.name || '拼豆板',
    uuid: normalizeBleDeviceUuid(device.name)
  }
}

function isMatchingConnectedDevice(uuid?: string) {
  if (!bleDevice?.gatt?.connected) {
    return false
  }

  if (!uuid) {
    return true
  }

  return matchesBleDeviceUuid(uuid, normalizeBleDeviceUuid(bleDevice.name))
}

function resetBluetoothState() {
  imageCharacteristic = null
  wifiCharacteristic = null
  v14NotifyCharacteristic = null
  v14DeviceInfo = null
  v14VersionInfo = null
  v14LastImage = null
  imageNotifyReady = false
  wifiNotifyReady = false
  v14NotifyReady = false

  while (ackWaiters.length) {
    const waiter = ackWaiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('Bluetooth disconnected'))
    }
  }

  while (statusWaiters.length) {
    const waiter = statusWaiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('Bluetooth disconnected'))
    }
  }

  while (activationWaiters.length) {
    const waiter = activationWaiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('Bluetooth disconnected'))
    }
  }

  while (v14FrameWaiters.length) {
    const waiter = v14FrameWaiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('Bluetooth disconnected'))
    }
  }
}

function handleBluetoothDisconnect() {
  resetBluetoothState()
  emitConnectionState(false)
}

function handleAckNotification(event: Event) {
  const target = event.target as BluetoothRemoteGATTCharacteristic | null
  const value = target?.value

  if (!value || value.byteLength < 1) {
    return
  }

  const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  const code = bytes[0]

  if (code === BLE_ACTIVATION_NOTIFICATION && bytes.length >= 2) {
    const waiter = activationWaiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.resolve(bytes[1])
    }
    return
  }

  if (code === BLE_STATUS_NOTIFICATION && bytes.length >= 2) {
    const status = { brightness: bytes[1] }
    const statusWaiter = statusWaiters.shift()
    if (statusWaiter) {
      clearTimeout(statusWaiter.timer)
      statusWaiter.resolve(status)
    }
    return
  }

  if (code !== 0x06 && code !== 0x15) {
    return
  }

  const waiter = ackWaiters.shift()

  if (!waiter) {
    return
  }

  clearTimeout(waiter.timer)
  waiter.resolve(code)
}

function handleV14Notification(event: Event) {
  const target = event.target as BluetoothRemoteGATTCharacteristic | null
  const value = target?.value
  if (!value || value.byteLength < 4) {
    return
  }

  const bytes = new Uint8Array(
    value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
  )
  let type: number
  try {
    type = decodeBleV14Frame(bytes).type
  } catch (error) {
    console.warn('忽略无法解析的 PDD V1.4 通知:', error)
    return
  }

  const index = v14FrameWaiters.findIndex((waiter) => waiter.type === type)
  if (index < 0) {
    return
  }
  const [waiter] = v14FrameWaiters.splice(index, 1)
  clearTimeout(waiter.timer)
  waiter.resolve(bytes)
}

function waitForAck(timeoutMs = BLE_ACK_TIMEOUT_MS) {
  return new Promise<number>((resolve, reject) => {
    const waiter: AckWaiter = {
      timer: setTimeout(() => {
        const index = ackWaiters.indexOf(waiter)
        if (index >= 0) {
          ackWaiters.splice(index, 1)
        }
        reject(new Error('BLE ack timeout'))
      }, timeoutMs),
      resolve,
      reject
    }

    ackWaiters.push(waiter)
  })
}

function waitForStatus(timeoutMs = BLE_STATUS_TIMEOUT_MS) {
  return new Promise<BleDeviceStatus>((resolve, reject) => {
    const waiter: StatusWaiter = {
      timer: setTimeout(() => {
        const index = statusWaiters.indexOf(waiter)
        if (index >= 0) {
          statusWaiters.splice(index, 1)
        }
        reject(new Error('BLE status timeout'))
      }, timeoutMs),
      resolve,
      reject
    }

    statusWaiters.push(waiter)
  })
}

function waitForActivation(timeoutMs = BLE_ACTIVATION_TIMEOUT_MS) {
  return new Promise<number>((resolve, reject) => {
    const waiter: ActivationWaiter = {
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

function waitForV14Frame(type: number, timeoutMs = BLE_ACK_TIMEOUT_MS) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const waiter: V14FrameWaiter = {
      type,
      timer: setTimeout(() => {
        const index = v14FrameWaiters.indexOf(waiter)
        if (index >= 0) {
          v14FrameWaiters.splice(index, 1)
        }
        reject(
          new Error(
            `等待 PDD V1.4 响应 0x${type.toString(16).padStart(4, '0')} 超时`
          )
        )
      }, timeoutMs),
      resolve,
      reject
    }
    v14FrameWaiters.push(waiter)
  })
}

function rejectLatestV14Waiter(error: Error) {
  const waiter = v14FrameWaiters.pop()
  if (!waiter) {
    return
  }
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

function rejectLatestStatusWaiter(error: Error) {
  const waiter = statusWaiters.pop()
  if (!waiter) {
    return false
  }
  clearTimeout(waiter.timer)
  waiter.reject(error)
  return true
}

async function writePacket(
  characteristic: BluetoothRemoteGATTCharacteristic,
  bytes: Uint8Array
) {
  if (typeof characteristic.writeValueWithoutResponse === 'function') {
    await characteristic.writeValueWithoutResponse(bytes)
  } else {
    await characteristic.writeValue(bytes)
  }

  if (BLE_PACKET_GAP_MS > 0) {
    await wait(BLE_PACKET_GAP_MS)
  }
}

async function writeV14Frame(frame: Uint8Array) {
  if (!imageCharacteristic || !isConnectedV14Device()) {
    throw new Error('PDD V1.4 写特征尚未就绪')
  }
  await sendBleV14Frames(
    [frame],
    (chunk) => writePacket(imageCharacteristic as BluetoothRemoteGATTCharacteristic, chunk),
    { maxWriteBytes: 244 }
  )
}

async function requestV14Frame(frame: Uint8Array, expectedType: number) {
  const response = waitForV14Frame(expectedType)
  try {
    await writeV14Frame(frame)
  } catch (error) {
    rejectLatestV14Waiter(
      error instanceof Error ? error : new Error('PDD V1.4 指令发送失败')
    )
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

async function assertV14Control(
  frame: Uint8Array,
  command: number,
  message: string
) {
  const response = await requestV14Frame(frame, command)
  if (decodeBleV14Frame(response).payload[0] !== 1) {
    throw new Error(message)
  }
}

async function prepareV14Display() {
  const screenResponse = await requestV14Frame(
    buildBleV14ScreenPowerFrame(true),
    BLE_V1_4_COMMAND.SCREEN_POWER
  )
  if (decodeBleV14Frame(screenResponse).payload[0] !== 1) {
    throw new Error('PDD 屏幕开启失败')
  }

  const modeResponse = await requestV14Frame(
    buildBleV14BoardModeFrame(1),
    BLE_V1_4_COMMAND.BOARD_MODE
  )
  if (decodeBleV14Frame(modeResponse).payload[0] !== 1) {
    throw new Error('PDD 进入 DIY 显示模式失败')
  }
}

function readWifiValue(
  value: DataView | null
): { code: number; status: string; payload: string } | null {
  if (!value || value.byteLength < 1) {
    return null
  }

  const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  const code = bytes[0]

  return {
    code,
    status: String.fromCharCode(code),
    payload: decodeUtf8(bytes.slice(1))
  }
}

async function requestBleDevice(
  uuid?: string,
  forcePicker = false,
  allowPicker = true
) {
  if (!isWebBluetoothAvailable()) {
    throw new Error('当前浏览器不支持 Web Bluetooth')
  }

  if (!allowPicker && !bleDevice?.gatt?.connected) {
    resetBluetoothState()
    emitConnectionState(false)
    throw new Error('蓝牙连接已断开，请点击连接设备后重试')
  }

  if (!forcePicker && isMatchingConnectedDevice(uuid)) {
    return bleDevice
  }

  if (!forcePicker && bleDevice) {
    const currentUuid = normalizeBleDeviceUuid(bleDevice.name)
    if (matchesBleDeviceUuid(uuid, currentUuid)) {
      return bleDevice
    }
  }

  if (!allowPicker) {
    resetBluetoothState()
    emitConnectionState(false)
    throw new Error('蓝牙连接已断开，请点击连接设备后重试')
  }

  const exactFilters = uuid
    ? [{ name: `BeadCraft-${uuid}` }, { name: `PDD_${uuid}` }]
    : [{ namePrefix: 'BeadCraft-' }, { namePrefix: BEAD_SCREEN_BLE_V1_4.deviceNamePrefix }]

  let nextDevice: BluetoothDevice

  try {
    nextDevice = await navigator.bluetooth.requestDevice({
      filters: exactFilters,
      optionalServices: [BLE_SERVICE_UUID, BEAD_SCREEN_BLE_V1_4.serviceUuid]
    })
  } catch (error) {
    if (
      !uuid ||
      !(error instanceof Error) ||
      error.name !== 'NotFoundError'
    ) {
      throw error
    }

    nextDevice = await navigator.bluetooth.requestDevice({
      filters: [
        { namePrefix: 'BeadCraft-' },
        { namePrefix: BEAD_SCREEN_BLE_V1_4.deviceNamePrefix }
      ],
      optionalServices: [BLE_SERVICE_UUID, BEAD_SCREEN_BLE_V1_4.serviceUuid]
    })
  }

  if (bleDevice) {
    bleDevice.removeEventListener('gattserverdisconnected', handleBluetoothDisconnect)
  }

  bleDevice = nextDevice
  bleDevice.addEventListener('gattserverdisconnected', handleBluetoothDisconnect)
  resetBluetoothState()

  return bleDevice
}

async function getAuthorizedBluetoothDevices() {
  if (!isWebBluetoothAvailable()) {
    return []
  }

  let devices: BluetoothDevice[] = []
  if (typeof navigator.bluetooth.getDevices === 'function') {
    try {
      devices = await navigator.bluetooth.getDevices()
    } catch (error) {
      console.warn('Failed to load authorized Bluetooth devices:', error)
    }
  }

  return mergeKnownBleDevices(devices.filter(isTargetBleDevice))
}

async function connectKnownAuthorizedDevice(deviceKey: string) {
  if (!deviceKey) {
    throw new Error('缺少蓝牙设备标识')
  }

  const devices = await getAuthorizedBluetoothDevices()
  const matchedDevice = devices.find((device) =>
    getBleDeviceKey(device) === deviceKey ||
    matchesBleDeviceUuid(deviceKey, normalizeBleDeviceUuid(device.name))
  )
  if (!matchedDevice) {
    throw new Error('未找到已授权的拼豆板设备')
  }

  if (bleDevice) {
    bleDevice.removeEventListener('gattserverdisconnected', handleBluetoothDisconnect)
  }

  bleDevice = matchedDevice
  bleDevice.addEventListener('gattserverdisconnected', handleBluetoothDisconnect)
  resetBluetoothState()
  await ensureCharacteristics(normalizeBleDeviceUuid(bleDevice.name) || undefined)
  if (isConnectedV14Device()) {
    await readV14DeviceInfo().catch(() => undefined)
  }
  return normalizeBleDeviceUuid(bleDevice.name) || null
}

async function ensureCharacteristics(
  uuid?: string,
  options: { allowPicker?: boolean } = {}
) {
  await requestBleDevice(uuid, false, options.allowPicker !== false)

  if (!bleDevice?.gatt) {
    throw new Error('目标蓝牙设备未暴露 GATT 服务')
  }

  const isMatchingDevice = matchesBleDeviceUuid(
    uuid,
    normalizeBleDeviceUuid(bleDevice.name)
  )
  if (
    isConnectedV14Device() &&
    imageCharacteristic &&
    v14NotifyCharacteristic &&
    bleDevice.gatt.connected &&
    isMatchingDevice
  ) {
    return {
      imageCharacteristic,
      wifiCharacteristic: null
    }
  }

  if (
    !isConnectedV14Device() &&
    imageCharacteristic &&
    wifiCharacteristic &&
    bleDevice.gatt.connected &&
    isMatchingDevice
  ) {
    return {
      imageCharacteristic,
      wifiCharacteristic
    }
  }

  const server = await bleDevice.gatt.connect()

  if (isConnectedV14Device()) {
    const service = await server.getPrimaryService(BEAD_SCREEN_BLE_V1_4.serviceUuid)
    const nextWriteCharacteristic = await service.getCharacteristic(
      BEAD_SCREEN_BLE_V1_4.writeUuid
    )
    const nextNotifyCharacteristic = await service.getCharacteristic(
      BEAD_SCREEN_BLE_V1_4.notifyUuid
    )

    if (!v14NotifyReady) {
      await nextNotifyCharacteristic.startNotifications()
      nextNotifyCharacteristic.addEventListener(
        'characteristicvaluechanged',
        handleV14Notification
      )
      v14NotifyReady = true
    }

    imageCharacteristic = nextWriteCharacteristic
    wifiCharacteristic = null
    v14NotifyCharacteristic = nextNotifyCharacteristic
    return {
      imageCharacteristic,
      wifiCharacteristic: null
    }
  }

  const service = await server.getPrimaryService(BLE_SERVICE_UUID)
  const nextImageCharacteristic = await service.getCharacteristic(BLE_CHARACTERISTIC_UUID)
  const nextWifiCharacteristic = await service.getCharacteristic(
    BLE_WIFI_SCAN_CHARACTERISTIC_UUID
  )

  if (!imageNotifyReady) {
    await nextImageCharacteristic.startNotifications()
    nextImageCharacteristic.addEventListener(
      'characteristicvaluechanged',
      handleAckNotification
    )
    imageNotifyReady = true
  }

  if (!wifiNotifyReady) {
    await nextWifiCharacteristic.startNotifications()
    wifiNotifyReady = true
  }

  imageCharacteristic = nextImageCharacteristic
  wifiCharacteristic = nextWifiCharacteristic

  return {
    imageCharacteristic,
    wifiCharacteristic
  }
}

export const h5BleAdapter: BleAdapter = {
  subscribeConnectionState(listener) {
    connectionStateListeners.add(listener)
    return () => connectionStateListeners.delete(listener)
  },

  async connectTargetDevice(uuid) {
    await ensureCharacteristics(uuid)
    if (isConnectedV14Device()) {
      await readV14DeviceInfo().catch(() => undefined)
    }
    emitConnectionState(true)
    const deviceId = normalizeBleDeviceUuid(bleDevice?.name)
    return deviceId || null
  },

  async addTargetDevice() {
    await requestBleDevice(undefined, true)
    await ensureCharacteristics(normalizeBleDeviceUuid(bleDevice?.name) || undefined)
    if (isConnectedV14Device()) {
      await readV14DeviceInfo().catch(() => undefined)
    }
    const deviceId = normalizeBleDeviceUuid(bleDevice?.name)
    return deviceId || null
  },

  async getAuthorizedDevices() {
    const devices = await getAuthorizedBluetoothDevices()
    return devices.map(serializeKnownDevice)
  },

  async connectKnownDevice(deviceKey) {
    const connected = await connectKnownAuthorizedDevice(deviceKey)
    emitConnectionState(true)
    return connected
  },

  async readStatus() {
    const { imageCharacteristic } = await ensureCharacteristics(undefined, {
      allowPicker: false
    })
    if (isConnectedV14Device()) {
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
    const statusPromise = waitForStatus()
    try {
      await writePacket(
        imageCharacteristic,
        Uint8Array.from([BLE_GET_STATUS_PACKET])
      )
    } catch (error) {
      const reason = error instanceof Error ? error : new Error('BLE status request failed')
      if (!rejectLatestStatusWaiter(reason)) {
        throw reason
      }
    }
    return await statusPromise
  },

  async disconnect() {
    if (bleDevice?.gatt?.connected) {
      bleDevice.gatt.disconnect()
    }
    resetBluetoothState()
    emitConnectionState(false)
  },

  async setBrightness(brightness) {
    await ensureCharacteristics()
    if (!isConnectedV14Device()) throw new Error('当前设备协议不支持 H5 亮度控制')
    const value = Math.max(10, Math.min(100, Math.round(brightness)))
    await assertV14Control(
      buildBleV14BrightnessFrame(value),
      BLE_V1_4_COMMAND.SET_BRIGHTNESS,
      'PDD 亮度设置失败'
    )
    if (v14DeviceInfo) v14DeviceInfo = { ...v14DeviceInfo, brightness: value }
  },

  async setScreenPower(enabled) {
    await ensureCharacteristics()
    if (!isConnectedV14Device()) throw new Error('当前设备协议不支持 H5 电源控制')
    await assertV14Control(
      buildBleV14ScreenPowerFrame(enabled),
      BLE_V1_4_COMMAND.SCREEN_POWER,
      enabled ? 'PDD 屏幕开启失败' : 'PDD 屏幕关闭失败'
    )
  },

  async clearScreen() {
    await ensureCharacteristics()
    if (!isConnectedV14Device()) throw new Error('当前设备协议不支持 H5 硬件清屏')
    await assertV14Control(
      buildBleV14ClearAllFrame(),
      BLE_V1_4_COMMAND.CLEAR_ALL,
      'PDD 硬件清屏失败'
    )
    v14LastImage = null
  },

  async setRotation(degrees) {
    await ensureCharacteristics()
    if (!isConnectedV14Device()) throw new Error('当前设备协议不支持 H5 硬件旋转')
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
    const connectedKey = getBleDeviceKey(bleDevice)
    const resolvedKey = connectedKey && (
      connectedKey === deviceKey || normalizeBleDeviceUuid(bleDevice?.name) === deviceKey.trim().toUpperCase()
    ) ? connectedKey : deviceKey
    names[resolvedKey] = normalized
    writeDeviceNames(names)
  },

  async activateDevice(accessToken) {
    const { imageCharacteristic } = await ensureCharacteristics()
    if (isConnectedV14Device()) {
      const info = v14DeviceInfo ?? await readV14DeviceInfo()
      if (info.passwordFlag === 0) {
        return
      }
      throw new Error('PDD V1.4 协议未定义支付授权解锁指令，已阻止发送旧版解锁包')
    }
    const statusPromise = waitForActivation()
    try {
      for (const packet of buildDeviceActivationPackets(accessToken)) {
        await writePacket(imageCharacteristic, packet)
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

  async sendImage(payload) {
    const { imageCharacteristic } = await ensureCharacteristics()

    if (isConnectedV14Device()) {
      const info = v14DeviceInfo ?? await readV14DeviceInfo()
      const image = rgb565PayloadToRgb888(payload, info.width, info.height)
      await prepareV14Display()
      const frames = buildBleV14DiyImageFrames(image)
      for (let index = 0; index < frames.length; index += 1) {
        const response = await requestV14Frame(frames[index], BLE_V1_4_COMMAND.DIY_IMAGE)
        const status = decodeBleV14Frame(response).payload[0]
        const expectedStatus = index === frames.length - 1 ? 1 : 3
        if (status !== expectedStatus) {
          throw new Error(
            `PDD 图案第 ${index + 1}/${frames.length} 帧被拒绝（状态 ${status ?? '空'}）`
          )
        }
      }
      v14LastImage = image
      return
    }

    for (const packet of buildImagePackets(payload, BLE_CHUNK_SIZE)) {
      await writePacket(imageCharacteristic, packet)
    }

    const ack = await waitForAck()
    if (ack !== 0x06) {
      throw new Error('BLE image send was rejected by the device')
    }
  },

  async sendHighlight(colors) {
    const { imageCharacteristic } = await ensureCharacteristics()
    if (isConnectedV14Device()) {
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
      await sendBleV14Frames(
        frames,
        (chunk) => writePacket(imageCharacteristic, chunk),
        {
          maxWriteBytes: 244,
          frameGapMs: BEAD_SCREEN_BLE_V1_4.highlightFrameGapMs
        }
      )
      return
    }
    await writePacket(imageCharacteristic, buildHighlightPacket(colors))
  },

  async sendRealtimePatch(input) {
    await ensureCharacteristics(undefined, { allowPicker: false })
    if (!isConnectedV14Device()) {
      throw new Error('当前硬件协议不支持实时画笔同步')
    }
    if (input.points.length === 0) return
    const frames = buildBleV14RealtimePatchFrames({
      effect: input.effect,
      rgb: input.rgb,
      points: input.points
    })
    for (const frame of frames) {
      await writeV14Frame(frame)
    }
  },

  async enterRealtimeMode() {
    await ensureCharacteristics()
    if (!isConnectedV14Device()) {
      throw new Error('当前硬件协议不支持实时画板模式')
    }
    try {
      const response = await requestV14Frame(
        buildBleV14BoardModeFrame(1),
        BLE_V1_4_COMMAND.BOARD_MODE
      )
      if (decodeBleV14Frame(response).payload[0] !== 1) {
        throw new Error('PDD 进入实时画板模式失败')
      }
    } catch (error) {
      // Some PDD firmware accepts the mode switch but does not notify an ACK.
      // Keep the GATT session alive so realtime coordinate frames can proceed.
      console.warn('PDD 实时画板模式未收到 ACK，继续使用已连接通道:', error)
    }
  },

  async scanWifiNetworks() {
    const { imageCharacteristic, wifiCharacteristic } = await ensureCharacteristics()
    if (isConnectedV14Device() || !wifiCharacteristic) {
      throw new Error('PDD V1.4 协议未提供 WiFi 扫描与配网指令')
    }

    await writePacket(imageCharacteristic, Uint8Array.from([BLE_WIFI_SCAN_PACKET]))

    const deadline = Date.now() + BLE_WIFI_SCAN_TIMEOUT_MS
    let buffer = ''

    while (Date.now() < deadline) {
      const value = await wifiCharacteristic.readValue()
      const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)

      if (bytes.length > 0) {
        const code = bytes[0]
        const status = String.fromCharCode(code)
        const payload = new TextDecoder().decode(bytes.slice(1))

        if (code === BLE_WIFI_SCAN_BEGIN) {
          buffer = ''
        } else if (code === BLE_WIFI_SCAN_DATA) {
          buffer += payload
        } else if (code === BLE_WIFI_SCAN_END) {
          return parseWifiScanResult(buffer)
        } else if (status === 'D') {
          return parseWifiScanResult(payload)
        }

        if (code === BLE_WIFI_SCAN_ERROR || status === 'E') {
          throw new Error(payload || 'ESP32 WiFi scan failed')
        }
      }

      await wait(250)
    }

    throw new Error('WiFi scan timeout')
  },

  async connectWifiNetwork({ ssid, password }) {
    const { imageCharacteristic, wifiCharacteristic } = await ensureCharacteristics()
    if (isConnectedV14Device() || !wifiCharacteristic) {
      throw new Error('PDD V1.4 协议未提供 WiFi 扫描与配网指令')
    }

    if (!ssid.trim()) {
      throw new Error('请选择要连接的 WiFi 热点')
    }

    const packet = buildWifiConnectPacket(ssid.trim(), password ?? '')
    if (packet[0] !== BLE_WIFI_CONNECT_PACKET) {
      throw new Error('WiFi 配网数据包构造失败')
    }

    await writePacket(imageCharacteristic, packet)

    const deadline = Date.now() + BLE_WIFI_CONNECT_TIMEOUT_MS
    while (Date.now() < deadline) {
      const response = readWifiValue(await wifiCharacteristic.readValue())

      if (response?.status === 'C') {
        return response.payload.trim()
      }

      if (
        response?.status === 'F' ||
        response?.code === BLE_WIFI_SCAN_ERROR
      ) {
        throw new Error(response.payload || 'ESP32 WiFi connect failed')
      }

      await wait(250)
    }

    throw new Error('WiFi connect timeout')
  }
}
