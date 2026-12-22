import type { PaletteColor, PixelMatrix } from '@/types/api'
import type { BleAdapter } from '@/adapters/ble/types'
import { BEAD_SCREEN_BLE_V1_4 } from '@/protocols/bead-screen-ble-v1_4'
import type {
  DeviceCharacteristicStatus,
  DeviceConnectionStatus
} from '@/types/device'
import {
  pixelMatrixToRgb565Bytes,
  scaleAndCenterPixelMatrix
} from '@/utils/ble-packet'

interface AutoSendGeneratedPatternInput {
  bleConnectionStatus: DeviceConnectionStatus
  bleCharacteristicStatus: DeviceCharacteristicStatus
  isSending: boolean
  ledSize: number
  pixelMatrix: PixelMatrix
  palette: Record<string, PaletteColor>
  backgroundColor?: [number, number, number]
  beforeSend?: () => Promise<void>
  sendImage: (payload: Uint8Array) => Promise<void>
  sendPattern?: BleAdapter['sendPattern']
}

type SendRealtimePatch = NonNullable<BleAdapter['sendRealtimePatch']>

export async function sendRealtimePatchBatches(
  patches: Parameters<SendRealtimePatch>[0][],
  sendPatch: SendRealtimePatch
) {
  const maxPoints = BEAD_SCREEN_BLE_V1_4.maxDataBytesPerFrame / 2
  for (const patch of patches) {
    for (let offset = 0; offset < patch.points.length; offset += maxPoints) {
      await sendPatch({
        effect: patch.effect,
        rgb: patch.rgb,
        points: patch.points.slice(offset, offset + maxPoints)
      })
    }
  }
}

function hasGeneratedPattern(pixelMatrix: PixelMatrix) {
  return pixelMatrix.some((row) => row.some((cell) => cell != null))
}

export async function autoSendGeneratedPattern(
  input: AutoSendGeneratedPatternInput
) {
  if (
    input.bleConnectionStatus !== 'connected' ||
    input.bleCharacteristicStatus !== 'ready' ||
    input.isSending ||
    (input.sendPattern ? !input.pixelMatrix.length : !hasGeneratedPattern(input.pixelMatrix))
  ) {
    return false
  }

  if (input.sendPattern) {
    await input.sendPattern({ pixelMatrix: input.pixelMatrix, palette: input.palette })
    return true
  }
  await input.beforeSend?.()

  const mappedMatrix = scaleAndCenterPixelMatrix(input.pixelMatrix, input.ledSize)
  const payload = pixelMatrixToRgb565Bytes(
    mappedMatrix,
    input.palette,
    input.backgroundColor ?? [0, 0, 0]
  )

  await input.sendImage(payload)
  return true
}
