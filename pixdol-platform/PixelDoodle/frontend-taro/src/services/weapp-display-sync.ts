import type { BlePatternInput } from '@/adapters/ble/types'

// One connection owns one acknowledged full projection. Highlight only after it exists.
export function createWeappDisplaySync() {
  let epoch = 0
  let acknowledged = ''
  let appliedCode: string | null = null
  return {
    invalidate() { epoch += 1; acknowledged = ''; appliedCode = null },
    async send(input: BlePatternInput, sendPattern: (input: BlePatternInput) => Promise<void>,
      highlight: ((code: string | null) => Promise<void>) | undefined, latestCode: () => string | null) {
      const currentEpoch = epoch
      const signature = JSON.stringify([input.pixelMatrix, input.palette])
      if (acknowledged !== signature || !highlight) {
        await sendPattern({ ...input, mutedCodes: [], fullImage: true })
        if (epoch !== currentEpoch) return
        acknowledged = signature
        appliedCode = null
      }
      const code = latestCode()
      if (highlight && epoch === currentEpoch && appliedCode !== code) {
        await highlight(code)
        if (epoch === currentEpoch) appliedCode = code
      }
    }
  }
}
