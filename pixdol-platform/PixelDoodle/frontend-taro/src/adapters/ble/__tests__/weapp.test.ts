import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inflateSync } from 'node:zlib'

const openBluetoothAdapterMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const onBLECharacteristicValueChangeMock = vi.hoisted(() => vi.fn())
const onBluetoothDeviceFoundMock = vi.hoisted(() => vi.fn())
const startBluetoothDevicesDiscoveryMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const stopBluetoothDevicesDiscoveryMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const getBluetoothDevicesMock = vi.hoisted(() => vi.fn())
const scanBroadcastsMock = vi.hoisted(() => vi.fn())
const onBLEConnectionStateChangeMock = vi.hoisted(() => vi.fn())
const createBLEConnectionMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const closeBLEConnectionMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const getStorageSyncMock = vi.hoisted(() => vi.fn().mockReturnValue({}))
const setStorageSyncMock = vi.hoisted(() => vi.fn())
const getBLEDeviceServicesMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    services: [
      {
        uuid: '4FAFC201-1FB5-459E-8FCC-C5C9C331914B'
      }
    ]
  })
)
const getBLEDeviceCharacteristicsMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    characteristics: [
      {
        uuid: 'BEB5483E-36E1-4688-B7F5-EA0734B3E6C1',
        properties: {
          write: true,
          writeDefault: true,
          writeNoResponse: true
        }
      },
      {
        uuid: '9F6B2A1D-6A52-4F4E-93C7-8D9C6D41E7A1'
      }
    ]
  })
)
const notifyBLECharacteristicValueChangeMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const writeBLECharacteristicValueMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const setBLEMTUMock = vi.hoisted(() => vi.fn().mockResolvedValue({ mtu: 247 }))
const getBLEMTUMock = vi.hoisted(() => vi.fn().mockResolvedValue({ mtu: 247 }))
const getSystemInfoSyncMock = vi.hoisted(() =>
  vi.fn().mockReturnValue({
    platform: 'android'
  })
)

vi.mock('@tarojs/taro', () => ({
  default: {
    openBluetoothAdapter: openBluetoothAdapterMock,
    onBLEConnectionStateChange: onBLEConnectionStateChangeMock,
    onBLECharacteristicValueChange: onBLECharacteristicValueChangeMock,
    onBluetoothDeviceFound: onBluetoothDeviceFoundMock,
    startBluetoothDevicesDiscovery: startBluetoothDevicesDiscoveryMock,
    stopBluetoothDevicesDiscovery: stopBluetoothDevicesDiscoveryMock,
    getBluetoothDevices: getBluetoothDevicesMock,
    createBLEConnection: createBLEConnectionMock,
    closeBLEConnection: closeBLEConnectionMock,
    getBLEDeviceServices: getBLEDeviceServicesMock,
    getBLEDeviceCharacteristics: getBLEDeviceCharacteristicsMock,
    notifyBLECharacteristicValueChange: notifyBLECharacteristicValueChangeMock,
    writeBLECharacteristicValue: writeBLECharacteristicValueMock,
    setBLEMTU: setBLEMTUMock,
    getBLEMTU: getBLEMTUMock,
    getSystemInfoSync: getSystemInfoSyncMock,
    getStorageSync: getStorageSyncMock,
    setStorageSync: setStorageSyncMock
  }
}))

function createNearbyDevice(
  name: string,
  deviceId: string,
  rssi = -45,
  extras: Record<string, unknown> = {}
) {
  return {
    name,
    localName: name,
    deviceId,
    RSSI: rssi,
    ...extras
  }
}

function v14Frame(type: number, payload: number[]) {
  const bytes = Uint8Array.from([
    payload.length + 4,
    0,
    type & 0xff,
    (type >> 8) & 0xff,
    ...payload
  ])
  return bytes.buffer
}

beforeEach(() => {
  vi.useFakeTimers()
  scanBroadcastsMock.mockReset()
  startBluetoothDevicesDiscoveryMock.mockImplementation(async () => {
    const listener = onBluetoothDeviceFoundMock.mock.calls[0][0]
    for (let batch = 0; batch < 2; batch += 1) {
      const broadcast = await scanBroadcastsMock()
      if (broadcast) listener(broadcast)
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  vi.resetModules()
})

describe('weappBleAdapter.scanNearbyDevices', () => {
  it('preserves privacy denial and starts a fresh scan after authorization succeeds', async () => {
    const denied = { errMsg: 'openBluetoothAdapter:fail privacy permission denied' }
    openBluetoothAdapterMock.mockRejectedValueOnce(denied)
    const { weappBleAdapter } = await import('../weapp')
    await expect(weappBleAdapter.scanNearbyDevices!()).rejects.toEqual(denied)
    expect(startBluetoothDevicesDiscoveryMock).not.toHaveBeenCalled()

    scanBroadcastsMock.mockResolvedValueOnce({
      devices: [createNearbyDevice('PDD_AB1234', 'new-board')]
    })
    const retry = weappBleAdapter.scanNearbyDevices!()
    await vi.runAllTimersAsync()
    expect(await retry).toEqual([
      { key: 'new-board', name: 'PDD_AB1234', uuid: 'AB1234' }
    ])
  })

  it('drops previous scans and ignores the WeChat device cache', async () => {
    const oldBoard = createNearbyDevice('PDD_CB724E', 'old-board')
    const newBoard = createNearbyDevice('PDD_AB1234', 'new-board')
    getBluetoothDevicesMock.mockResolvedValue({ devices: [oldBoard] })
    scanBroadcastsMock.mockResolvedValueOnce({ devices: [oldBoard] })
    const { weappBleAdapter } = await import('../weapp')
    const first = weappBleAdapter.scanNearbyDevices!()
    await vi.runAllTimersAsync()
    expect(await first).toHaveLength(1)

    // Late events from the preceding discovery must not populate the next list.
    onBluetoothDeviceFoundMock.mock.calls[0][0]({ devices: [oldBoard] })
    const empty = weappBleAdapter.scanNearbyDevices!()
    await vi.runAllTimersAsync()
    expect(await empty).toEqual([])

    scanBroadcastsMock.mockResolvedValueOnce({ devices: [newBoard] })
    const replacement = weappBleAdapter.scanNearbyDevices!()
    await vi.runAllTimersAsync()
    expect(await replacement).toEqual([
      { key: 'new-board', name: 'PDD_AB1234', uuid: 'AB1234' }
    ])
    expect(getBluetoothDevicesMock).not.toHaveBeenCalled()
    expect(createBLEConnectionMock).not.toHaveBeenCalled()
  })

  it('keeps an actual connection but removes it after a disconnect event', async () => {
    scanBroadcastsMock.mockResolvedValueOnce({
      devices: [createNearbyDevice('BeadCraft-ABCD1234EF56', 'connected-board')]
    })
    const { weappBleAdapter } = await import('../weapp')
    const initial = weappBleAdapter.scanNearbyDevices!()
    await vi.runAllTimersAsync()
    await initial
    const connect = weappBleAdapter.connectKnownDevice!('connected-board')
    await vi.runAllTimersAsync()
    await connect

    const connected = weappBleAdapter.scanNearbyDevices!()
    await vi.runAllTimersAsync()
    expect(await connected).toHaveLength(1)
    onBLEConnectionStateChangeMock.mock.calls[0][0]({
      deviceId: 'connected-board', connected: false
    })
    const disconnected = weappBleAdapter.scanNearbyDevices!()
    await vi.runAllTimersAsync()
    expect(await disconnected).toEqual([])
  })

  it('keeps only protocol-matching BeadCraft and PDD V1.4 devices', async () => {
    scanBroadcastsMock
      .mockResolvedValueOnce({
        devices: [
          createNearbyDevice('Keyboard-1234', 'ignored-device', -20),
          createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -55)
        ]
      })
      .mockResolvedValueOnce({
        devices: [
          createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -45),
          createNearbyDevice('PDD_CB724E', 'pdd-1', -50),
          createNearbyDevice('BeadCraft-DCBA6543ABCD', 'beadcraft-2', -60),
          createNearbyDevice('未知设备', 'AD:FF:3D:CB:72:4E', -70, {
            advertisData: Uint8Array.from([
              0x54, 0x52, 0x00, 0x83, 0x00, 0x01, 0x7d, 0x00, 0x03
            ])
          }),
          createNearbyDevice('Hisense', 'unrelated-device', -20)
        ]
      })

    const { weappBleAdapter } = await import('../weapp')
    const scanPromise = weappBleAdapter.scanNearbyDevices?.()
    await vi.runAllTimersAsync()

    await expect(scanPromise).resolves.toEqual([
      {
        key: 'beadcraft-1',
        name: 'BeadCraft-ABCD1234EF56',
        uuid: 'ABCD1234EF56'
      },
      {
        key: 'pdd-1',
        name: 'PDD_CB724E',
        uuid: 'CB724E'
      },
      {
        key: 'beadcraft-2',
        name: 'BeadCraft-DCBA6543ABCD',
        uuid: 'DCBA6543ABCD'
      },
      {
        key: 'AD:FF:3D:CB:72:4E',
        name: 'PDD_CB724E',
        uuid: 'CB724E'
      }
    ])

    expect(startBluetoothDevicesDiscoveryMock).toHaveBeenCalledWith({
      allowDuplicatesKey: true
    })
  })
})

describe('weappBleAdapter.connectKnownDevice', () => {
  it('connects a selected scanned device by deviceId', async () => {
    scanBroadcastsMock
      .mockResolvedValueOnce({
        devices: [createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -45)]
      })
      .mockResolvedValueOnce({
        devices: [createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -45)]
      })

    const { weappBleAdapter } = await import('../weapp')
    const scanPromise = weappBleAdapter.scanNearbyDevices?.()
    await vi.runAllTimersAsync()
    await scanPromise

    const connectPromise = weappBleAdapter.connectKnownDevice?.('beadcraft-1')
    await vi.runAllTimersAsync()

    await expect(connectPromise).resolves.toBe('ABCD1234EF56')
    expect(createBLEConnectionMock).toHaveBeenCalledWith({
      deviceId: 'beadcraft-1'
    })
    expect(setBLEMTUMock).toHaveBeenCalledWith({
      deviceId: 'beadcraft-1',
      mtu: 247
    })
    expect(getBLEMTUMock).toHaveBeenCalledWith({
      deviceId: 'beadcraft-1',
      writeType: 'writeNoResponse'
    })
    expect(getBLEDeviceServicesMock).toHaveBeenCalledWith({
      deviceId: 'beadcraft-1'
    })
    expect(getBLEDeviceCharacteristicsMock).toHaveBeenCalledWith({
      deviceId: 'beadcraft-1',
      serviceId: '4FAFC201-1FB5-459E-8FCC-C5C9C331914B'
    })
    expect(notifyBLECharacteristicValueChangeMock).toHaveBeenCalledTimes(2)
  })

  it('still connects when the firmware only exposes the image characteristic', async () => {
    scanBroadcastsMock
      .mockResolvedValueOnce({
        devices: [createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -45)]
      })
      .mockResolvedValueOnce({
        devices: [createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -45)]
      })
    getBLEDeviceCharacteristicsMock.mockResolvedValueOnce({
      characteristics: [
        {
          uuid: 'BEB5483E-36E1-4688-B7F5-EA0734B3E6C1'
        }
      ]
    })

    const { weappBleAdapter } = await import('../weapp')
    const scanPromise = weappBleAdapter.scanNearbyDevices?.()
    await vi.runAllTimersAsync()
    await scanPromise

    const connectPromise = weappBleAdapter.connectKnownDevice?.('beadcraft-1')
    await vi.runAllTimersAsync()

    await expect(connectPromise).resolves.toBe('ABCD1234EF56')
    expect(notifyBLECharacteristicValueChangeMock).toHaveBeenCalledTimes(1)
    expect(notifyBLECharacteristicValueChangeMock).toHaveBeenCalledWith({
      deviceId: 'beadcraft-1',
      serviceId: '4FAFC201-1FB5-459E-8FCC-C5C9C331914B',
      characteristicId: 'BEB5483E-36E1-4688-B7F5-EA0734B3E6C1',
      state: true
    })
  })

  it.each([0, 3])('connects a PDD V1.4 device type %s and controls its display', async (deviceType) => {
    scanBroadcastsMock
      .mockResolvedValueOnce({ devices: [createNearbyDevice('PDD_CB724E', 'pdd-1')] })
      .mockResolvedValueOnce({ devices: [createNearbyDevice('PDD_CB724E', 'pdd-1')] })
    getBLEDeviceServicesMock.mockResolvedValueOnce({
      services: [{ uuid: '000000FA-0000-1000-8000-00805F9B34FB' }]
    })
    getBLEDeviceCharacteristicsMock.mockResolvedValueOnce({
      characteristics: [
        {
          uuid: '0000FA02-0000-1000-8000-00805F9B34FB',
          properties: { write: true, writeDefault: true, writeNoResponse: true }
        },
        { uuid: '0000FA03-0000-1000-8000-00805F9B34FB' }
      ]
    })

    const { weappBleAdapter } = await import('../weapp')
    const scanPromise = weappBleAdapter.scanNearbyDevices?.()
    await vi.runAllTimersAsync()
    await scanPromise

    const listener = onBLECharacteristicValueChangeMock.mock.calls[0][0]
    writeBLECharacteristicValueMock.mockImplementation(async (input) => {
      const request = new Uint8Array(input.value as ArrayBuffer)
      if (request.length < 4) return
      const type = request[2] | (request[3] << 8)
      const payload = type === 0x8001
        ? [deviceType, 1, 0, 45]
        : type === 0x8005
          ? [1, 4, 12, 34]
          : [1]
      queueMicrotask(() => listener({
        deviceId: 'pdd-1',
        characteristicId: '0000FA03-0000-1000-8000-00805F9B34FB',
        value: v14Frame(type, payload)
      }))
    })

    const connectPromise = weappBleAdapter.connectKnownDevice?.('pdd-1')
    await vi.advanceTimersByTimeAsync(200)
    await expect(connectPromise).resolves.toBe('CB724E')
    const createConnectionCount = createBLEConnectionMock.mock.calls.length
    await expect(weappBleAdapter.connectKnownDevice?.('CB724E')).resolves.toBe('CB724E')
    expect(createBLEConnectionMock).toHaveBeenCalledTimes(createConnectionCount)
    await expect(weappBleAdapter.readStatus?.()).resolves.toMatchObject({
      protocol: 'v1.4',
      brightness: 45,
      boardWidth: deviceType === 3 ? 104 : 32,
      boardHeight: deviceType === 3 ? 104 : 32,
      rotationDegrees: 90,
      firmwareVersion: '1.4',
      cid: 12,
      pid: 34
    })
    await expect(weappBleAdapter.setBrightness?.(80)).resolves.toBeUndefined()
    await expect(weappBleAdapter.setScreenPower?.(true)).resolves.toBeUndefined()
    await expect(weappBleAdapter.clearScreen?.()).resolves.toBeUndefined()
    await expect(weappBleAdapter.setRotation?.(180)).resolves.toBeUndefined()
    await expect(weappBleAdapter.renameDevice?.('CB724E', '客厅拼豆板')).resolves.toBeUndefined()
    expect(setStorageSyncMock).toHaveBeenCalled()
    const size = deviceType === 3 ? 104 : 32
    const physical = new Uint8Array(size * size * 3)
    const protocolFrames: Uint8Array[] = []
    let incoming: number[] = []
    let imageBytes: number[] = []
    writeBLECharacteristicValueMock.mockReset().mockImplementation(async (input) => {
      incoming.push(...new Uint8Array(input.value as ArrayBuffer))
      while (incoming.length >= 4) {
        const length = incoming[0] | (incoming[1] << 8)
        if (incoming.length < length) break
        const frame = Uint8Array.from(incoming.splice(0, length))
        protocolFrames.push(frame)
        const command = frame[2] | (frame[3] << 8)
        let status = 1
        if (command === 0x0104 && frame[4] === 1) physical.fill(0)
        if (command === 0) {
          if (frame[4] === 0) imageBytes = []
          imageBytes.push(...frame.slice(9))
          const expectedBytes = new DataView(frame.buffer, frame.byteOffset).getUint32(5, true)
          if (imageBytes.length === expectedBytes) {
            if (size >= 78) physical.set(imageBytes)
            else {
              const png = Buffer.from(imageBytes)
              expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
              const chunks: Buffer[] = []
              for (let pos = 8; pos < png.length;) {
                const length = png.readUInt32BE(pos)
                if (png.toString('ascii', pos + 4, pos + 8) === 'IDAT') chunks.push(png.subarray(pos + 8, pos + 8 + length))
                pos += length + 12
              }
              const pixels = inflateSync(Buffer.concat(chunks))
              for (let row = 0; row < size; row++) physical.set(pixels.subarray(row * (size * 3 + 1) + 1, (row + 1) * (size * 3 + 1)), row * size * 3)
            }
          }
          else status = 3
        }
        if (command === 0x0105 || command === 0x0109) {
          if (command === 0x0109 && frame[4] === 0) physical.fill(0)
          for (let i = 8; i < frame.length; i += 2) {
            expect(frame[i]).toBeLessThan(size)
            expect(frame[i + 1]).toBeLessThan(size)
            physical.set(frame.slice(5, 8), (frame[i + 1] * size + frame[i]) * 3)
          }
        }
        queueMicrotask(() => listener({ deviceId: 'pdd-1',
          characteristicId: '0000FA03-0000-1000-8000-00805F9B34FB', value: v14Frame(command, [status]) }))
      }
    })
    const palette = {
      R: { code: 'R', name: 'red', name_zh: '红', rgb: [255, 0, 0] as [number, number, number], hex: '#ff0000' },
      B: { code: 'B', name: 'blue', name_zh: '蓝', rgb: [0, 0, 255] as [number, number, number], hex: '#0000ff' }
    }
    const matrix = Array.from({ length: 29 }, () => Array(29).fill('R'))
    const sync = async (mutedCodes: string[] = []) => {
      protocolFrames.length = 0
      const task = weappBleAdapter.sendPattern!({ pixelMatrix: matrix, palette, mutedCodes })
      await vi.runAllTimersAsync()
      await task
    }
    await sync()
    expect(physical.filter(value => value === 255)).toHaveLength(841)
    expect(protocolFrames.filter(frame => frame[2] === 4 && frame[3] === 1)).toHaveLength(1)
    const offset = Math.floor((size - 29) / 2)
    expect(Array.from(physical.slice((offset * size + offset) * 3, (offset * size + offset) * 3 + 3))).toEqual([255, 0, 0])
    matrix[10][10] = 'B'
    await sync()
    expect(protocolFrames).toHaveLength(1)
    expect(Array.from(protocolFrames[0].slice(2))).toEqual([5, 1, 0, 0, 0, 255, offset + 10, offset + 10])
    await sync(['R'])
    expect(physical.filter(value => value === 255)).toHaveLength(1)
    if (size === 104) {
      expect(protocolFrames.every(frame => frame[2] === 9 && frame[3] === 1)).toBe(true)
      expect(protocolFrames.map(frame => frame[4])).toEqual(protocolFrames.map((_, index) => index === 0 ? 0 : 2))
    } else {
      expect(protocolFrames.some(frame => frame[2] === 0 && frame[3] === 0)).toBe(true)
    }
    await sync([])
    expect(physical.filter(value => value === 255)).toHaveLength(841)
    await sync(['R', 'B'])
    expect(physical.every(value => value === 0)).toBe(true)
    await sync([])
    expect(physical.filter(value => value === 255)).toHaveLength(841)
    if (deviceType === 3) {
      protocolFrames.length = 0
      matrix[0][0] = 'B'
      const progress = vi.fn()
      const fullSend = weappBleAdapter.sendPattern!({ pixelMatrix: matrix, palette, fullImage: true, onProgress: progress })
      await vi.runAllTimersAsync()
      await fullSend
      const imageFrames = protocolFrames.filter(frame => frame[2] === 0 && frame[3] === 0)
      expect(imageFrames).toHaveLength(8)
      expect(protocolFrames.some(frame => frame[3] === 1 && (frame[2] === 5 || frame[2] === 9))).toBe(false)
      expect(progress.mock.calls.map(([percent]) => percent)).toEqual([0, 0, 13, 25, 38, 50, 63, 76, 88, 100])
      const points = Array.from({ length: 7634 }, (_, index) => ({
        column: index % 104,
        row: Math.floor(index / 104)
      }))
      for (const effect of [4, 0] as const) {
        writeBLECharacteristicValueMock.mockReset().mockResolvedValue(undefined)
        const sending = weappBleAdapter.sendRealtimePatch!({ effect, rgb: [255, 255, 255], points })
        await vi.runAllTimersAsync()
        await sending
        const bytes = Uint8Array.from(writeBLECharacteristicValueMock.mock.calls.flatMap(([input]) =>
          Array.from(new Uint8Array(input.value as ArrayBuffer))
        ))
        const coordinates: number[] = []
        let frameCount = 0
        for (let offset = 0; offset < bytes.length;) {
          const length = bytes[offset] | (bytes[offset + 1] << 8)
          expect(length).toBeGreaterThan(8)
          expect(length).toBeLessThanOrEqual(4104)
          expect(Array.from(bytes.slice(offset + 2, offset + 8))).toEqual([5, 1, effect, 255, 255, 255])
          coordinates.push(...bytes.slice(offset + 8, offset + length))
          offset += length
          frameCount += 1
        }
        expect(frameCount).toBe(4)
        expect(coordinates).toEqual(points.flatMap(({ column, row }) => [column, row]))
      }
    }
  })
})

describe('weappBleAdapter.sendImage', () => {
  it('uses the negotiated MTU to reduce BLE packet count', async () => {
    scanBroadcastsMock
      .mockResolvedValueOnce({
        devices: [createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -45)]
      })
      .mockResolvedValueOnce({
        devices: [createNearbyDevice('BeadCraft-ABCD1234EF56', 'beadcraft-1', -45)]
      })

    const { weappBleAdapter } = await import('../weapp')
    const scanPromise = weappBleAdapter.scanNearbyDevices?.()
    await vi.runAllTimersAsync()
    await scanPromise

    const connectPromise = weappBleAdapter.connectKnownDevice?.('beadcraft-1')
    await vi.runAllTimersAsync()
    await connectPromise

    writeBLECharacteristicValueMock.mockClear()

    await weappBleAdapter.sendImage?.(new Uint8Array(500))

    expect(writeBLECharacteristicValueMock).toHaveBeenCalledTimes(5)
    expect(writeBLECharacteristicValueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        writeType: 'writeNoResponse'
      })
    )
  })
})
