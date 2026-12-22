import type { WifiScanResult } from '@/types/device'
import type { PaletteColor, PixelMatrix } from '@/types/api'

export interface BlePatternInput {
  pixelMatrix: PixelMatrix
  palette: Record<string, PaletteColor>
  mutedCodes?: readonly string[]
  fullImage?: boolean
  onProgress?: (percent: number) => void
}

export interface BleKnownDevice {
  key: string
  name: string
  uuid: string
}

export interface BleDeviceStatus {
  brightness: number
  boardWidth?: number
  boardHeight?: number
  rotationDegrees?: number
  passwordFlag?: number
  firmwareVersion?: string
  cid?: number
  pid?: number
  protocol?: 'legacy' | 'v1.4'
}

export interface BleAdapter {
  subscribeConnectionState?(listener: (connected: boolean) => void): () => void
  enterRealtimeMode?(): Promise<void>
  connectTargetDevice(uuid?: string): Promise<string | null>
  addTargetDevice?(): Promise<string | null>
  scanNearbyDevices?(): Promise<BleKnownDevice[]>
  getAuthorizedDevices?(): Promise<BleKnownDevice[]>
  connectKnownDevice?(deviceKey: string): Promise<string | null>
  readStatus?(): Promise<BleDeviceStatus>
  disconnect?(): Promise<void>
  setBrightness?(brightness: number): Promise<void>
  setScreenPower?(enabled: boolean): Promise<void>
  clearScreen?(): Promise<void>
  setRotation?(degrees: 0 | 90 | 180 | 270): Promise<void>
  renameDevice?(deviceKey: string, name: string): Promise<void>
  activateDevice(accessToken: string): Promise<void>
  sendImage(payload: Uint8Array): Promise<void>
  sendPattern?(input: BlePatternInput): Promise<void>
  sendRealtimePatch?(input: {
    rgb: [number, number, number]
    points: Array<{ column: number; row: number }>
    effect: 0 | 4
  }): Promise<void>
  sendHighlight(colors: Array<[number, number, number]>): Promise<void>
  sendHighlightCode?(code: string | null): Promise<void>
  scanWifiNetworks(): Promise<WifiScanResult[]>
  connectWifiNetwork(input: { ssid: string; password?: string }): Promise<string>
}
