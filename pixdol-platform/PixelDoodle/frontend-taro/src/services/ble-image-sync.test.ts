import { describe, expect, it, vi } from 'vitest'

import { BLE_IMAGE_PAYLOAD_BYTES } from '@/constants/ble'

import { buildBleV14RealtimeBoardFrame, decodeBleV14Frame } from '@/protocols/bead-screen-ble-v1_4'
import { autoSendGeneratedPattern, sendRealtimePatchBatches } from './ble-image-sync'

describe('realtime patch batches', () => {
  it.each([0, 4] as const)('sends 6036 coordinates through a single-frame-only adapter for effect %s', async (effect) => {
    const points = Array.from({ length: 6036 }, (_, i) => ({ column: i % 104, row: Math.floor(i / 104) }))
    const payloads: Uint8Array[] = []
    const sendPatch = vi.fn(async (patch) => {
      payloads.push(decodeBleV14Frame(buildBleV14RealtimeBoardFrame(patch)).payload)
    })
    await sendRealtimePatchBatches([{ effect, rgb: [255, 220, 160], points }], sendPatch)
    expect(sendPatch.mock.calls.map(([patch]) => patch.points.length)).toEqual([2048, 2048, 1940])
    expect(payloads.map(payload => payload.length - 4)).toEqual([4096, 4096, 3880])
    expect(payloads.every(payload => payload[0] === effect)).toBe(true)
    expect(payloads.flatMap(payload => Array.from(payload.slice(4))))
      .toEqual(points.flatMap(point => [point.column, point.row]))
    expect(points).toHaveLength(6036)
  })

  it('awaits each batch before sending the next color and preserves adapter failures', async () => {
    let completeFirst!: () => void
    const first = new Promise<void>(resolve => { completeFirst = resolve })
    const sendPatch = vi.fn().mockImplementationOnce(() => first).mockRejectedValueOnce(new Error('disconnected'))
    const points = Array.from({ length: 2049 }, () => ({ column: 0, row: 0 }))
    const sending = sendRealtimePatchBatches([
      { effect: 4, rgb: [255, 255, 255], points },
      { effect: 0, rgb: [0, 0, 0], points: [{ column: 1, row: 1 }] }
    ], sendPatch)
    expect(sendPatch).toHaveBeenCalledTimes(1)
    const failed = expect(sending).rejects.toThrow('disconnected')
    completeFirst()
    await failed
    expect(sendPatch).toHaveBeenCalledTimes(2)
  })

  it('does not send empty changes', async () => {
    const sendPatch = vi.fn()
    await sendRealtimePatchBatches([{ effect: 0, rgb: [0, 0, 0], points: [] }], sendPatch)
    expect(sendPatch).not.toHaveBeenCalled()
  })
})

describe('ble image sync', () => {
  it('passes the original rectangular matrix directly to the native-size adapter, including a blank replacement', async () => {
    const sendPattern = vi.fn().mockResolvedValue(undefined)
    const sendImage = vi.fn()
    const beforeSend = vi.fn()
    for (const matrix of [[['R', null]], [[null, null]]]) {
      expect(await autoSendGeneratedPattern({
        bleConnectionStatus: 'connected', bleCharacteristicStatus: 'ready',
        isSending: false, ledSize: 104, pixelMatrix: matrix, palette: {},
        sendPattern, sendImage, beforeSend
      })).toBe(true)
      expect(sendPattern).toHaveBeenLastCalledWith({ pixelMatrix: matrix, palette: {} })
    }
    expect(sendImage).not.toHaveBeenCalled()
    expect(beforeSend).not.toHaveBeenCalled()
  })
  it('sends the generated pattern when bluetooth is connected and ready', async () => {
    const order: string[] = []
    const beforeSend = vi.fn(async () => { order.push('clear-and-enter') })
    const sendImage = vi.fn().mockResolvedValue(undefined)
    sendImage.mockImplementation(async () => { order.push('image') })

    const didSend = await autoSendGeneratedPattern({
      bleConnectionStatus: 'connected',
      bleCharacteristicStatus: 'ready',
      isSending: false,
      ledSize: 16,
      pixelMatrix: [['A1']],
      palette: {
        A1: {
          code: 'A1',
          name: 'Black',
          name_zh: '黑色',
          hex: '#000000',
          rgb: [0, 0, 0]
        }
      },
      beforeSend,
      sendImage
    })

    expect(didSend).toBe(true)
    expect(sendImage).toHaveBeenCalledTimes(1)
    expect(sendImage.mock.calls[0][0]).toBeInstanceOf(Uint8Array)
    expect(sendImage.mock.calls[0][0]).toHaveLength(BLE_IMAGE_PAYLOAD_BYTES)
    expect(order).toEqual(['clear-and-enter', 'image'])
  })

  it('skips sending when bluetooth is not ready', async () => {
    const beforeSend = vi.fn()
    const sendImage = vi.fn().mockResolvedValue(undefined)

    const didSend = await autoSendGeneratedPattern({
      bleConnectionStatus: 'idle',
      bleCharacteristicStatus: 'idle',
      isSending: false,
      ledSize: 16,
      pixelMatrix: [['A1']],
      palette: {
        A1: {
          code: 'A1',
          name: 'Black',
          name_zh: '黑色',
          hex: '#000000',
          rgb: [0, 0, 0]
        }
      },
      beforeSend,
      sendImage
    })

    expect(didSend).toBe(false)
    expect(sendImage).not.toHaveBeenCalled()
    expect(beforeSend).not.toHaveBeenCalled()
  })
})
