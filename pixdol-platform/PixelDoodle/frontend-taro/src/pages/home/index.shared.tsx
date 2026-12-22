import Taro, {
  useDidShow,
  useShareAppMessage,
  useShareTimeline
} from '@tarojs/taro'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, Text, View } from '@tarojs/components'
import luoxiaoheiMosaic from '@/assets/examples/luoxiaohei_mosaic.png'
import meiliMosaic from '@/assets/examples/meili_mosaic.png'
import ponyMosaic from '@/assets/examples/pony_mosaic.png'
import usachiMosaic from '@/assets/examples/usachi_mosaic.png'
import { bleAdapter } from '@/adapters/ble'
import type { BleKnownDevice } from '@/adapters/ble/types'
import { fileAdapter } from '@/adapters/file'
import { CanvasPanel } from '@/components/canvas-panel'
import { ColorPanel } from '@/components/color-panel'
import { DeviceMonitorPanel } from '@/components/device-monitor-panel'
import { AppTabBar } from '@/components/app-tab-bar'
import { HomeDisplayBoundary, HomeRecoveryNotice, useHomeRecovery } from '@/features/home-recovery'
import {
  type ExampleGalleryItem,
  ExampleGallery
} from '@/components/example-gallery'
import { PairSheet, type PairSheetBleOption } from '@/components/pair-sheet'
import { SettingsSheet } from '@/components/settings-sheet'
import { ToastHost } from '@/components/toast-host'
import { Toolbar } from '@/components/toolbar'
import { V14ImportGuide } from '@/components/v14-import-guide'
import { MaterialLibrary } from '@/features/material-library/view.weapp'
import { prefetchMaterialGallery } from '@/services/material-library-service'
import {
  V13CreationSetup,
  V13HomeLanding
} from '@/components/v13-home'
import {
  BOARD_SIZE_OPTIONS,
  buildPixelColorSummary,
  countPlacedBeads,
  maskMutedColors,
  createEmptyPixelMatrix
} from '@/features/pixel-editor/model'
import { buildWeappCalibrationLayout } from '@/features/image-calibration/weapp-calibration'
import { PixelEditorWeapp } from '@/features/pixel-editor'
import {
  acknowledgeDeviceAlert,
  reportBleAck,
  reportBleNack,
  reportBleTimeout,
  reportDeviceConnection,
  reportDeviceHeartbeat,
  startDeviceOfflineMonitor
} from '@/services/device-monitoring-service'
import {
  exportPattern,
  type ExportKind
} from '@/services/pattern-service'
import { autoSendGeneratedPattern, sendRealtimePatchBatches } from '@/services/ble-image-sync'
import { createWeappDisplaySync } from '@/services/weapp-display-sync'
import { isPhotoAlbumPermissionError, saveEditorPatternToAlbum } from '@/services/editor-album-save'
import { restoreLocalGalleryEditHandoff } from '@/services/local-gallery-edit-handoff'
import { GENERATION_STYLES } from '@/constants/generation-styles'
import { registerWeappRasterLoader, type WeappRasterLoader } from '@/services/weapp-raster-loader'
import type { ApkRecognitionEngine } from '@/services/apk-recognition-service'
import {
  getDeviceRestriction,
  reportAppTelemetry
} from '@/services/app-management-service'
import {
  EXTERNAL_IMAGE_IMPORT_STORAGE_KEY,
  getExternalImageImportErrorMessage,
  getXiaohongshuImageUrl,
  type QueuedExternalImageImport
} from '@/services/xiaohongshu-service'
import { useDeviceStore } from '@/store/device-store'
import { useDeviceMonitorStore } from '@/store/device-monitor-store'
import { useHistoryStore } from '@/store/history-store'
import { getBleScanErrorMessage } from '@/services/ble-scan-error'
import { usePatternStore } from '@/store/pattern-store'
import { useUIStore } from '@/store/ui-store'
import {
  buildColorHexMap,
  getExportFileName,
  getExportMimeType
} from '@/utils/export'
import { getRuntimeEnv } from '@/utils/runtime-env'
import { resolveWeappUploadablePath } from '@/utils/weapp-upload'
import { buildHomeViewModel } from './view-model'
import { applyPatternChangeAndMaybeRegenerate } from './pattern-regeneration'
import { hideLoadingSafely } from '@/utils/loading'
import './index.scss'

interface WeappMenuButtonRect {
  top: number
  right: number
  bottom: number
  left: number
  width: number
  height: number
}

interface WeappChromeMetrics {
  statusBarInset: number
  connectionCenterY: number
  pageTopPadding: number
  badgeTop: number
  badgeLeft: number
}

const DEFAULT_WEAPP_CHROME_METRICS: WeappChromeMetrics = {
  statusBarInset: 20,
  connectionCenterY: 44,
  pageTopPadding: 56,
  badgeTop: 10,
  badgeLeft: 10
}

const EXAMPLE_ITEMS: ExampleGalleryItem[] = [
  {
    id: 'luoxiaohei',
    title: 'Luo Xiaohei',
    subtitle: '黑白留白',
    tone: 'ink',
    thumbnailUrl: luoxiaoheiMosaic,
    sourceUrl: luoxiaoheiMosaic
  },
  {
    id: 'meili',
    title: 'Meili',
    subtitle: '柔和肤色',
    tone: 'rose',
    thumbnailUrl: meiliMosaic,
    sourceUrl: meiliMosaic
  },
  {
    id: 'pony',
    title: 'Pony',
    subtitle: '高饱和撞色',
    tone: 'sky',
    thumbnailUrl: ponyMosaic,
    sourceUrl: ponyMosaic
  },
  {
    id: 'usachi',
    title: 'Usachi',
    subtitle: '糖果浅色系',
    tone: 'mint',
    thumbnailUrl: usachiMosaic,
    sourceUrl: usachiMosaic
  }
]

const LOCAL_GENERATION_CANVAS_ID = 'local-generation-canvas'

type WeappHomeStage = 'landing' | 'setup' | 'tool'

interface WeappPendingImport {
  filePath: string
  sourceFilePath: string
  fileName: string
  mode: 'pixel-art' | 'photo'
  recognitionEngine: 'quantize' | ApkRecognitionEngine
}

const APK_IMPORT_PALETTE_ORDER = ['313', '221', '168', '144', '120', '96', '72', '48', '24']
const APK_IMPORT_BOARD_ORDER = ['104x104', '78x78', '52x52', '32x32', '29x29']
const APK_IMPORT_BOARD_OPTIONS = APK_IMPORT_BOARD_ORDER.flatMap((id) => {
  const option = BOARD_SIZE_OPTIONS.find((item) => item.id === id)
  return option ? [option] : []
})

interface WeappUiApi {
  showLoading?: (input: { title: string; mask?: boolean }) => unknown
  hideLoading?: () => unknown
  showToast?: (input: {
    title: string
    icon?: 'success' | 'error' | 'loading' | 'none'
    duration?: number
  }) => unknown
}

type WeappLocalCanvasNode = HTMLCanvasElement & {
  width: number
  height: number
  createImage?: () => {
    src: string
    onload: (() => void) | null
    onerror: ((error: unknown) => void) | null
  }
  getContext: (kind: '2d') => CanvasRenderingContext2D | null
}

function getModeQuickPresentation(input: {
  bleConnectionStatus: string
  bleCharacteristicStatus: string
  targetDeviceUuid: string
}) {
  const isConnected =
    input.bleConnectionStatus === 'connected' &&
    input.bleCharacteristicStatus === 'ready' &&
    input.targetDeviceUuid.trim().length > 0

  return {
    connected: isConnected,
    label: isConnected ? input.targetDeviceUuid.trim().slice(0, 4) : '未连接'
  }
}

function hasGeneratedPattern(pixelMatrix: string[][] | (string | null)[][]) {
  return pixelMatrix.some((row) => row.length > 0)
}

function sanitizePatternTitle(raw: string) {
  const trimmed = raw.trim()
  if (!trimmed) {
    return '未命名图案'
  }

  return trimmed.replace(/\.[A-Za-z0-9]+$/, '')
}

function getWeappUiApi() {
  return typeof globalThis !== 'undefined'
    ? (globalThis as { wx?: WeappUiApi }).wx
    : undefined
}

function showBlockingStatus(title: string) {
  const wxLike = getWeappUiApi()
  if (typeof wxLike?.showLoading === 'function') {
    wxLike.showLoading({ title, mask: true })
    return
  }
  void Taro.showLoading({ title, mask: true })
}

function hideBlockingStatus() {
  const wxLike = getWeappUiApi()
  try {
    wxLike?.hideLoading?.()
  } catch {}
  void hideLoadingSafely(() => Taro.hideLoading())
}

function showNativeStatus(title: string, icon: 'success' | 'none' = 'none') {
  const wxLike = getWeappUiApi()
  if (typeof wxLike?.showToast === 'function') {
    wxLike.showToast({ title, icon, duration: 1800 })
    return
  }
  void Taro.showToast({ title, icon, duration: 1800 })
}

function withFlowTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function getWeappMenuButtonRect(): WeappMenuButtonRect | null {
  const wxLike =
    typeof globalThis !== 'undefined'
      ? (globalThis as {
          wx?: {
            getMenuButtonBoundingClientRect?: () => WeappMenuButtonRect
          }
        }).wx
      : undefined

  if (typeof wxLike?.getMenuButtonBoundingClientRect !== 'function') {
    return null
  }

  try {
    return wxLike.getMenuButtonBoundingClientRect()
  } catch {
    return null
  }
}

export default function HomePage() {
  useShareAppMessage(() => ({
    title: 'DIY拼豆｜把照片变成拼豆图',
    path: '/pages/home/index'
  }))

  useShareTimeline(() => ({
    title: 'DIY拼豆｜把照片变成拼豆图',
    query: ''
  }))

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const localGenerationCanvasNodeRef = useRef<WeappLocalCanvasNode | null>(null)
  const localGenerationCanvasContextRef = useRef<CanvasRenderingContext2D | null>(null)
  const localGenerationCanvasReadyRef = useRef<
    Promise<{
      node: WeappLocalCanvasNode
      context: CanvasRenderingContext2D
    }> | null
  >(null)
  const weappCanvasAccessRef = useRef<(() => Promise<{
    node: WeappLocalCanvasNode
    context: CanvasRenderingContext2D
  }>) | null>(null)
  const weappSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pageRasterLoaderRef = useRef<WeappRasterLoader | null>(null)
  const weappMutedColorsRef = useRef<string[]>([])
  const weappActiveCodeRef = useRef<string | null>(null)
  const weappDisplaySyncRef = useRef(createWeappDisplaySync())
  const [weappSendError, setWeappSendError] = useState('')
  const [isFreeCreation, setIsFreeCreation] = useState(false)
  const [weappSendProgress, setWeappSendProgress] = useState<number | null>(null)
  const weappSyncPendingRef = useRef<{
    matrix: Array<Array<string | null>>
    ledSize: number
  } | null>(null)
  const weappLastSentMatrixRef = useRef<Array<Array<string | null>> | null>(null)
  const weappObservedMatrixRef = useRef<Array<Array<string | null>> | null>(null)
  const lastEditorGallerySaveRef = useRef('')
  const isSavingEditorRef = useRef(false)
  const [nearbyBleDevices, setNearbyBleDevices] = useState<BleKnownDevice[]>([])
  const [isBleScanning, setIsBleScanning] = useState(false)
  const [bleScanError, setBleScanError] = useState('')
  const [shareTitle, setShareTitle] = useState('')
  const [isHardwareScreenOn, setIsHardwareScreenOn] = useState(false)
  const [weappImportMode, setWeappImportMode] = useState<'pixel-art' | 'photo' | null>(null)
  const [isMaterialLibraryOpen, setIsMaterialLibraryOpen] = useState(false)
  const [weappImportStage, setWeappImportStage] = useState<'guide' | 'calibrate' | 'result'>('guide')
  const [weappRecognitionEngine, setWeappRecognitionEngine] = useState<'quantize' | ApkRecognitionEngine>('quantize')
  const [weappPhotoDetailMode, setWeappPhotoDetailMode] = useState<'edges' | 'balanced'>('edges')
  const [weappPendingImport, setWeappPendingImport] = useState<WeappPendingImport | null>(null)
  const [weappCalibrationOffset, setWeappCalibrationOffset] = useState({ x: 0, y: 0 })
  const [weappCalibrationZoom, setWeappCalibrationZoom] = useState(1)
  const [isWeappCalibrationApplying, setIsWeappCalibrationApplying] = useState(false)
  const weappCalibrationApplyingRef = useRef(false)
  const [isWeappImportPreviewing, setIsWeappImportPreviewing] = useState(false)
  const [weappImportError, setWeappImportError] = useState('')
  const [importProgress, setImportProgress] = useState<{ percent: number; label: string } | null>(null)
  const [isWeappImportSaved, setIsWeappImportSaved] = useState(false)
  const [weappHomeStage, setWeappHomeStage] = useState<WeappHomeStage>(() =>
    (restoreLocalGalleryEditHandoff() || hasGeneratedPattern(usePatternStore.getState().pixelMatrix)) ? 'tool' : 'landing'
  )
  const [weappChromeMetrics, setWeappChromeMetrics] = useState<WeappChromeMetrics>(
    DEFAULT_WEAPP_CHROME_METRICS
  )
  const currentEnv = getRuntimeEnv()
  useEffect(() => {
    if (currentEnv !== 'weapp' || weappHomeStage !== 'landing') return
    const timer = setTimeout(() => { void prefetchMaterialGallery() }, 500)
    return () => clearTimeout(timer)
  }, [currentEnv, weappHomeStage])
  const isRnRuntime = currentEnv === 'rn'

  const pixelMatrix = usePatternStore((state) => state.pixelMatrix)
  const originalImage = usePatternStore((state) => state.originalImage)
  const colorSummary = usePatternStore((state) => state.colorSummary)
  const fullPalette = usePatternStore((state) => state.fullPalette)
  const fullPaletteList = usePatternStore((state) => state.fullPaletteList)
  const presets = usePatternStore((state) => state.presets)
  const totalBeads = usePatternStore((state) => state.totalBeads)
  const palettePreset = usePatternStore((state) => state.palettePreset)
  const removeBackground = usePatternStore((state) => state.removeBackground)
  const boardSize = usePatternStore((state) => state.boardSize)
  const styleIndex = usePatternStore((state) => state.styleIndex)
  const difficulty = usePatternStore((state) => state.difficulty)
  const previewImage = usePatternStore((state) => state.previewImage)
  const generationMetadata = usePatternStore((state) => state.lastGenerationMetadata)

  const targetDeviceUuid = useDeviceStore((state) => state.targetDeviceUuid)
  const bleConnectionStatus = useDeviceStore((state) => state.bleConnectionStatus)
  const bleCharacteristicStatus = useDeviceStore((state) => state.bleCharacteristicStatus)
  const isBleSending = useDeviceStore((state) => state.isSending)
  const monitoredDevices = useDeviceMonitorStore((state) => state.devices)
  const deviceAlerts = useDeviceMonitorStore((state) => state.alerts)

  const toastMessage = useUIStore((state) => state.toastMessage)
  const isPairSheetOpen = useUIStore((state) => state.isPairSheetOpen)

  useEffect(() => {
    if (Taro.getCurrentInstance().router?.params?.openConnection === '1') {
      void handleOpenPairSheet()
    }
  }, [])
  const isSettingsSheetOpen = useUIStore((state) => state.isSettingsSheetOpen)
  const homeRecovery = useHomeRecovery(weappHomeStage, Boolean(weappImportMode || isMaterialLibraryOpen || isPairSheetOpen || isSettingsSheetOpen), currentEnv === 'weapp')
  const hasPattern = hasGeneratedPattern(pixelMatrix)
  useDidShow(() => {
    if (currentEnv !== 'weapp') return
    if (restoreLocalGalleryEditHandoff()) { setIsFreeCreation(false); setWeappHomeStage('tool') }
    localGenerationCanvasReadyRef.current = null
    localGenerationCanvasNodeRef.current = null
    localGenerationCanvasContextRef.current = null
    if (pageRasterLoaderRef.current) registerWeappRasterLoader(pageRasterLoaderRef.current)
  })

  useEffect(() => {
    if (currentEnv === 'weapp' && weappImportMode) return
    if (weappObservedMatrixRef.current === pixelMatrix) return
    weappObservedMatrixRef.current = pixelMatrix
    if (currentEnv === 'weapp' && hasPattern && weappHomeStage !== 'tool') {
      setWeappHomeStage('tool')
    }
    if (currentEnv === 'weapp' && hasPattern &&
      useDeviceStore.getState().bleConnectionStatus === 'connected' &&
      useDeviceStore.getState().bleCharacteristicStatus === 'ready') {
      scheduleWeappPatternSync(pixelMatrix)
    }
  }, [currentEnv, hasPattern, pixelMatrix, weappHomeStage, weappImportMode])

  useEffect(() => {
    weappDisplaySyncRef.current.invalidate()
    weappLastSentMatrixRef.current = null
    if (currentEnv === 'weapp' && !weappImportMode && hasPattern &&
      bleConnectionStatus === 'connected' && bleCharacteristicStatus === 'ready') {
      scheduleWeappPatternSync(pixelMatrix)
    }
  }, [currentEnv, bleConnectionStatus, bleCharacteristicStatus, targetDeviceUuid])

  useEffect(() => {
    if (currentEnv === 'weapp' && hasPattern && !weappImportMode) {
      setWeappHomeStage('tool')
    }
  }, [currentEnv, hasPattern, weappImportMode])

  useEffect(() => {
    if (fullPaletteList.length > 0) {
      return
    }

    usePatternStore
      .getState()
      .loadPalette()
      .catch(() => {
        showToast('调色板加载失败，请稍后重试')
      })
  }, [fullPaletteList.length])

  useEffect(() => startDeviceOfflineMonitor(), [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current)
      }
      if (weappSyncTimerRef.current) {
        clearTimeout(weappSyncTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (currentEnv !== 'weapp') {
      return
    }

    try {
      const windowInfo =
        typeof Taro.getWindowInfo === 'function'
          ? Taro.getWindowInfo()
          : Taro.getSystemInfoSync()
      const menuRect = getWeappMenuButtonRect()
      const safeTop = windowInfo.safeArea?.top || windowInfo.statusBarHeight || 0

      const pageTopPadding = menuRect
        ? Math.max(Math.round(menuRect.bottom + 16), Math.round(safeTop + 52))
        : Math.round(safeTop + 52)
      const badgeTop = menuRect
        ? Math.max(Math.round(safeTop + 6), Math.round(menuRect.top))
        : Math.round(safeTop + 6)

      setWeappChromeMetrics({
        statusBarInset: safeTop,
        connectionCenterY: menuRect && menuRect.height > 0
          ? menuRect.top + menuRect.height / 2
          : safeTop + 24,
        pageTopPadding,
        badgeTop,
        badgeLeft: 10
      })
    } catch {
      setWeappChromeMetrics(DEFAULT_WEAPP_CHROME_METRICS)
    }
  }, [currentEnv])

  useEffect(() => {
    if (Taro.getCurrentInstance().router?.params?.externalImport !== '1') return
    const queued = Taro.getStorageSync<QueuedExternalImageImport>(
      EXTERNAL_IMAGE_IMPORT_STORAGE_KEY
    )
    Taro.removeStorageSync(EXTERNAL_IMAGE_IMPORT_STORAGE_KEY)
    if (queued?.imageUrl) void handleQueuedExternalImport(queued)
  }, [])

  useEffect(() => {
    if (currentEnv !== 'weapp') {
      weappCanvasAccessRef.current = null
      registerWeappRasterLoader(null)
      return
    }

    const ensureLocalGenerationCanvas = async () => {
      if (localGenerationCanvasNodeRef.current && localGenerationCanvasContextRef.current) {
        return {
          node: localGenerationCanvasNodeRef.current,
          context: localGenerationCanvasContextRef.current
        }
      }

      if (localGenerationCanvasReadyRef.current) {
        return localGenerationCanvasReadyRef.current
      }

      localGenerationCanvasReadyRef.current = new Promise((resolve, reject) => {
        Taro.nextTick(() => {
          Taro.createSelectorQuery()
            .select(`#${LOCAL_GENERATION_CANVAS_ID}`)
            .fields({ node: true, size: true } as never)
            .exec((result) => {
              const canvasNode = result?.[0]?.node as WeappLocalCanvasNode | undefined
              if (!canvasNode) {
                localGenerationCanvasReadyRef.current = null
                reject(new Error('小程序本地生成画布初始化失败'))
                return
              }

              const context = canvasNode.getContext('2d')
              if (!context) {
                localGenerationCanvasReadyRef.current = null
                reject(new Error('小程序本地生成画布上下文初始化失败'))
                return
              }

              localGenerationCanvasNodeRef.current = canvasNode
              localGenerationCanvasContextRef.current = context
              resolve({
                node: canvasNode,
                context
              })
            })
        })
      })

      return localGenerationCanvasReadyRef.current
    }

    weappCanvasAccessRef.current = ensureLocalGenerationCanvas

    const loadRaster = async (sourcePath: string, width: number, height: number, options?: { smoothing: boolean }) => {
      const { node, context } = await ensureLocalGenerationCanvas()
      const imageFactory = node.createImage

      if (typeof imageFactory !== 'function') {
        throw new Error('当前微信小程序环境不支持本地图片解码画布')
      }

      const image = imageFactory.call(node)
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = (error) => reject(error || new Error('图片解码失败'))
        image.src = sourcePath
      })

      node.width = Math.max(1, width)
      node.height = Math.max(1, height)

      if (typeof context.setTransform === 'function') {
        context.setTransform(1, 0, 0, 1, 0, 0)
      }

      context.clearRect(0, 0, width, height)
      if (options) context.imageSmoothingEnabled = options.smoothing
      context.drawImage(image as never, 0, 0, width, height)
      const imageData = context.getImageData(0, 0, width, height)

      return {
        width,
        height,
        data: new Uint8ClampedArray(imageData.data)
      }
    }

    pageRasterLoaderRef.current = { loadRaster }
    const unregisterRasterLoader = registerWeappRasterLoader(pageRasterLoaderRef.current)

    return () => {
      unregisterRasterLoader()
      pageRasterLoaderRef.current = null
      localGenerationCanvasReadyRef.current = null
      localGenerationCanvasNodeRef.current = null
      localGenerationCanvasContextRef.current = null
      weappCanvasAccessRef.current = null
    }
  }, [currentEnv])

  useEffect(() => {
    if (
      currentEnv !== 'weapp' ||
      bleConnectionStatus !== 'connected' ||
      bleCharacteristicStatus !== 'ready' ||
      !targetDeviceUuid ||
      typeof bleAdapter.readStatus !== 'function'
    ) {
      return
    }

    let disposed = false
    let polling = false
    const pollStatus = async () => {
      if (disposed || polling || useDeviceStore.getState().isSending) return
      polling = true
      try {
        const status = await bleAdapter.readStatus?.()
        if (!disposed && status) {
          reportDeviceHeartbeat({
            deviceId: targetDeviceUuid,
            transport: 'ble',
            telemetry: status
          })
        }
      } catch (error) {
        if (!disposed) {
          reportBleTimeout({
            deviceId: targetDeviceUuid,
            operation: '状态心跳',
            message: error instanceof Error ? error.message : '设备状态读取失败'
          })
          useDeviceStore.getState().setBleConnectionStatus('disconnected')
          useDeviceStore.getState().setBleCharacteristicStatus('idle')
        }
      } finally {
        polling = false
      }
    }

    void pollStatus()
    const timer = setInterval(() => {
      void pollStatus()
    }, 10_000)

    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [bleCharacteristicStatus, bleConnectionStatus, currentEnv, targetDeviceUuid])

  useEffect(() => {
    if (currentEnv === 'weapp') {
      // Remove the old preference when upgrading; discovery no longer reads it.
      void Taro.removeStorage({ key: 'pixeldoodle:weapp-last-ble-device:v1' })
        .catch(() => undefined)
    }
  }, [currentEnv])

  function showToast(message: string) {
    useUIStore.setState({
      toastMessage: message
    })

    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
    }

    toastTimerRef.current = setTimeout(() => {
      useUIStore.setState({
        toastMessage: ''
      })
    }, 2400)
  }

  function rememberGeneratedPattern(input: {
    title: string
    sourceLabel: string
  }) {
    const patternState = usePatternStore.getState()
    useHistoryStore.getState().addEntry({
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      title: sanitizePatternTitle(input.title),
      createdAt: new Date().toISOString(),
      sourceLabel: input.sourceLabel,
      gridSize: patternState.gridSize,
      totalBeads: patternState.totalBeads,
      palettePreset: patternState.palettePreset,
      pixelMatrix: patternState.pixelMatrix,
      colorSummary: patternState.colorSummary
    })
  }

  async function runGenerate(filePath: string, fileName?: string) {
    Taro.showLoading({
      title: '生成中...'
    })

    try {
      const response = await usePatternStore.getState().generateFromFile(filePath, { fileName })
      useDeviceStore.getState().clearHighlightCodes()
      const nextTitle = sanitizePatternTitle(fileName || shareTitle || '未命名图案')
      rememberGeneratedPattern({
        title: nextTitle,
        sourceLabel: fileName ? '上传图片' : '示例图'
      })

      if (!shareTitle.trim()) {
        setShareTitle(nextTitle)
      }

      let sentToBle = false
      let sendErrorMessage = ''

      try {
        const patternState = usePatternStore.getState()
        const deviceState = useDeviceStore.getState()

        if (!deviceState.isSending) {
          deviceState.setIsSending(true)
          sentToBle = await autoSendGeneratedPattern({
            bleConnectionStatus: deviceState.bleConnectionStatus,
            bleCharacteristicStatus: deviceState.bleCharacteristicStatus,
            isSending: deviceState.isSending,
            ledSize: patternState.ledSize,
            pixelMatrix: patternState.pixelMatrix,
            palette: patternState.fullPalette,
            sendPattern: bleAdapter.sendPattern
              ? (input) => bleAdapter.sendPattern!({ ...input, mutedCodes: [...weappMutedColorsRef.current] })
              : undefined,
            beforeSend: async () => {
              await bleAdapter.enterRealtimeMode?.()
            },
            sendImage: (payload) => bleAdapter.sendImage(payload)
          })
        }
      } catch (error) {
        sendErrorMessage =
          error instanceof Error ? error.message : '蓝牙发送失败'
        if (targetDeviceUuid) {
          if (sendErrorMessage.toLowerCase().includes('rejected')) {
            reportBleNack({
              deviceId: targetDeviceUuid,
              operation: '图像发送',
              message: sendErrorMessage
            })
          } else {
            reportBleTimeout({
              deviceId: targetDeviceUuid,
              operation: '图像发送',
              message: sendErrorMessage
            })
          }
        }
      } finally {
        useDeviceStore.getState().setIsSending(false)
      }

      if (sentToBle && targetDeviceUuid) {
        reportBleAck({
          deviceId: targetDeviceUuid,
          operation: '图像发送'
        })
      }

      const generationMessage = '图案已生成'

      showToast(
        sendErrorMessage
          ? `${generationMessage}，但蓝牙发送失败：${sendErrorMessage}`
          : sentToBle
            ? `${generationMessage}并已推送到设备`
            : generationMessage
      )
      return response
    } finally {
      void hideLoadingSafely(() => Taro.hideLoading())
    }
  }

  async function generateWeappImportPreview(
    pending: WeappPendingImport,
    options?: {
      palettePreset?: string
      boardSize?: { width: number; height: number }
      detailMode?: 'edges' | 'balanced'
    }
  ) {
    if (isWeappImportPreviewing) return false

    const store = usePatternStore.getState()
    const nextPalette = options?.palettePreset ?? store.palettePreset
    const nextBoard = options?.boardSize ?? store.boardSize
    setIsWeappImportPreviewing(true)
    setWeappImportError('')
    setIsWeappImportSaved(false)
    setImportProgress({ percent: 33, label: '正在识别色号…' })

    try {
      await new Promise<void>((resolve) => Taro.nextTick(resolve))
      await store.generateFromFile(pending.filePath, {
        fileName: pending.fileName,
        palettePreset: nextPalette,
        gridWidth: nextBoard.width,
        gridHeight: nextBoard.height,
        preserveDetail: pending.mode === 'pixel-art',
        colorMode: 'faithful',
        detailMode: pending.mode === 'photo' ? options?.detailMode ?? weappPhotoDetailMode : 'balanced',
        recognitionEngine: pending.recognitionEngine
      })
      setImportProgress({ percent: 67, label: '正在准备预览…' })
      await new Promise<void>((resolve) => Taro.nextTick(resolve))
      setImportProgress({ percent: 100, label: '处理完成' })
      await new Promise<void>((resolve) => Taro.nextTick(resolve))
      showNativeStatus('预览已更新', 'success')
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : '预览生成失败'
      setWeappImportError(message)
      showToast(message)
      showNativeStatus(message)
      return false
    } finally {
      setImportProgress(null)
      setIsWeappImportPreviewing(false)
    }
  }

  async function renderWeappCalibratedImage(
    pending: WeappPendingImport,
    options: {
      boardSize?: { width: number; height: number }
      zoom?: number
      offsetX?: number
      offsetY?: number
    } = {}
  ) {
    setImportProgress({ percent: 0, label: '正在处理图片…' })
    try {
    await new Promise<void>((resolve) => Taro.nextTick(resolve))
    const ensureCanvas = weappCanvasAccessRef.current
    if (!ensureCanvas) {
      throw new Error('小程序校准画布尚未就绪，请重试')
    }
    const { node, context } = await ensureCanvas()
    const imageFactory = node.createImage
    if (typeof imageFactory !== 'function') {
      throw new Error('当前基础库不支持网格校准画布')
    }

    const sourcePath = pending.sourceFilePath || pending.filePath
    const imageInfo = await Taro.getImageInfo({ src: sourcePath })
    const image = imageFactory.call(node)
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = (error) => reject(error || new Error('校准图片解码失败'))
      image.src = sourcePath
    })

    const activeBoard = options.boardSize ?? usePatternStore.getState().boardSize
    const layout = buildWeappCalibrationLayout({
      sourceWidth: imageInfo.width,
      sourceHeight: imageInfo.height,
      boardWidth: activeBoard.width,
      boardHeight: activeBoard.height,
      zoom: options.zoom ?? weappCalibrationZoom,
      offsetX: options.offsetX ?? weappCalibrationOffset.x,
      offsetY: options.offsetY ?? weappCalibrationOffset.y
    })
    node.width = layout.outputWidth
    node.height = layout.outputHeight
    if (typeof context.setTransform === 'function') {
      context.setTransform(1, 0, 0, 1, 0, 0)
    }
    context.clearRect(0, 0, layout.outputWidth, layout.outputHeight)
    context.imageSmoothingEnabled = pending.mode === 'photo'
    if (pending.mode === 'photo') {
      context.imageSmoothingQuality = 'high'
    }
    context.drawImage(
      image as never,
      layout.drawX,
      layout.drawY,
      layout.drawWidth,
      layout.drawHeight
    )

    await new Promise<void>((resolve) => Taro.nextTick(resolve))
    const exported = await withFlowTimeout(
      Taro.canvasToTempFilePath({
        canvas: node as never,
        x: 0,
        y: 0,
        width: layout.outputWidth,
        height: layout.outputHeight,
        destWidth: layout.outputWidth,
        destHeight: layout.outputHeight,
        fileType: 'png',
        quality: 1
      }),
      10_000,
      '网格校准导出超时，请重试'
    )
    if (!exported.tempFilePath) {
      throw new Error('网格校准图片导出失败')
    }
    return exported.tempFilePath
    } catch (error) {
      setWeappImportError(error instanceof Error ? error.message : '图片处理失败，请重新选择图片')
      throw error
    } finally {
      setImportProgress(null)
    }
  }

  async function confirmWeappCalibration() {
    if (
      !weappPendingImport ||
      isWeappImportPreviewing ||
      weappCalibrationApplyingRef.current
    ) return
    weappCalibrationApplyingRef.current = true
    setIsWeappCalibrationApplying(true)
    try {
      const calibratedPath = await renderWeappCalibratedImage(
        weappPendingImport,
        {
          zoom: weappCalibrationZoom,
          offsetX: weappCalibrationOffset.x,
          offsetY: weappCalibrationOffset.y
        }
      )
      if (!calibratedPath) {
        throw new Error('没有可用于网格校准的图片')
      }
      const pending = {
        ...weappPendingImport,
        filePath: calibratedPath
      }
      setWeappPendingImport(pending)
      if (await generateWeappImportPreview(pending)) {
        setWeappImportStage('result')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '网格校准失败'
      showToast(message)
      showNativeStatus(message)
    } finally {
      hideBlockingStatus()
      weappCalibrationApplyingRef.current = false
      setIsWeappCalibrationApplying(false)
    }
  }

  async function prepareImportedImage(
    rawFilePath: string,
    fileName: string,
    importMode: 'pixel-art' | 'photo',
    recognitionEngine: 'quantize' | ApkRecognitionEngine = weappRecognitionEngine
  ) {
    const filePath = rawFilePath

    usePatternStore.getState().setExampleImage(null)
    const resolvedFileName =
      fileName ||
      filePath.split('/').filter(Boolean).pop() ||
      rawFilePath.split('/').filter(Boolean).pop() ||
      '导入图片'

    if (currentEnv === 'weapp') {
      const pending: WeappPendingImport = {
        filePath,
        sourceFilePath: filePath,
        fileName: resolvedFileName,
        mode: importMode,
        recognitionEngine
      }
      setWeappPendingImport(pending)
      setIsWeappImportSaved(false)
      setWeappCalibrationOffset({ x: 0, y: 0 })
      setWeappCalibrationZoom(1)
      if (importMode === 'pixel-art') {
        setWeappImportStage('calibrate')
        return
      }
      const containedPath = await renderWeappCalibratedImage(pending, {
        zoom: 1,
        offsetX: 0,
        offsetY: 0
      })
      const containedPending = {
        ...pending,
        filePath: containedPath
      }
      setWeappPendingImport(containedPending)
      if (await generateWeappImportPreview(containedPending)) {
        setWeappImportStage('result')
      }
      return
    }

    await runGenerate(filePath, resolvedFileName)
  }

  async function handleQueuedExternalImport(input: QueuedExternalImageImport) {
    openWeappImport('pixel-art')
    showBlockingStatus('正在下载外部图片')
    try {
      const response = await Taro.downloadFile({ url: getXiaohongshuImageUrl(input.imageUrl) })
      if (response.statusCode !== 200 || !response.tempFilePath) {
        throw new Error(`外部图片下载失败（HTTP ${response.statusCode}），请重新解析链接后重试。`)
      }
      hideBlockingStatus()
      await prepareImportedImage(
        response.tempFilePath,
        `${(input.title || '小红书素材').replace(/[\\/:*?"<>|]/g, '_')}.jpg`,
        'pixel-art',
        'onnx'
      )
    } catch (error) {
      hideBlockingStatus()
      const message = getExternalImageImportErrorMessage(error)
      console.warn('[external-image-import]', message)
      showToast(message)
      void Taro.showModal({ title: '图片导入失败', content: message, showCancel: false })
    }
  }

  async function handlePickImage() {
    const importMode = weappImportMode ?? 'photo'
    try {
      const result = await Taro.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera']
      })
      const selected = result.tempFiles[0]
      const rawFilePath = selected?.path || result.tempFilePaths[0]

      if (!rawFilePath) {
        showToast('没有获取到可上传的图片')
        return
      }
      const fileName =
        selected?.originalFileObj?.name ||
        rawFilePath.split('/').filter(Boolean).pop() ||
        '导入图片'
      await prepareImportedImage(rawFilePath, fileName, importMode)
    } catch (error) {
      hideBlockingStatus()
      if (
        error &&
        typeof error === 'object' &&
        'errMsg' in error &&
        String(error.errMsg).includes('cancel')
      ) {
        return
      }

      const message = error instanceof Error ? error.message : '图片上传失败'
      showToast(message)
      showNativeStatus(message)
    }
  }

  function handleCancelWeappImport() {
    if (isWeappImportPreviewing) return
    setWeappPendingImport(null)
    setWeappImportStage('guide')
    setWeappCalibrationOffset({ x: 0, y: 0 })
    setWeappCalibrationZoom(1)
    setIsWeappImportSaved(false)
    setWeappImportMode(null)
    usePatternStore.getState().clear()
    setWeappHomeStage('landing')
  }

  function handleRemoveWeappImport() {
    if (isWeappImportPreviewing) return
    setWeappPendingImport(null)
    setWeappImportStage('guide')
    setWeappCalibrationOffset({ x: 0, y: 0 })
    setWeappCalibrationZoom(1)
    setIsWeappImportSaved(false)
    usePatternStore.getState().clear()
  }

  function openWeappImport(mode: 'pixel-art' | 'photo') {
    const defaultBoard = APK_IMPORT_BOARD_OPTIONS.find((item) => item.id === '104x104')
    const store = usePatternStore.getState()
    store.setPalettePreset('313')
    if (defaultBoard) {
      store.setBoardSize({ width: defaultBoard.width, height: defaultBoard.height })
      store.setLedSize(Math.max(defaultBoard.width, defaultBoard.height))
    }
    if (weappSyncTimerRef.current) {
      clearTimeout(weappSyncTimerRef.current)
      weappSyncTimerRef.current = null
    }
    weappSyncPendingRef.current = null
    weappLastSentMatrixRef.current = null
    weappMutedColorsRef.current = []
    store.clear()
    useDeviceStore.getState().clearHighlightCodes()
    setWeappPendingImport(null)
    setWeappImportStage('guide')
    setWeappCalibrationOffset({ x: 0, y: 0 })
    setWeappCalibrationZoom(1)
    setWeappRecognitionEngine('quantize')
    setWeappPhotoDetailMode('edges')
    setIsWeappImportSaved(false)
    setWeappImportMode(mode)
  }

  async function handleWeappImportPaletteChange(value: string) {
    if (!weappPendingImport || isWeappImportPreviewing || !presets[value]) return
    usePatternStore.getState().setPalettePreset(value)
    await generateWeappImportPreview(weappPendingImport, { palettePreset: value })
  }

  async function handleWeappRecognitionEngineChange(
    value: 'quantize' | ApkRecognitionEngine
  ) {
    setWeappRecognitionEngine(value)
    if (!weappPendingImport || isWeappImportPreviewing) return
    const pending = { ...weappPendingImport, recognitionEngine: value }
    setWeappPendingImport(pending)
      setWeappImportError('')
    await generateWeappImportPreview(pending)
  }

  async function handleWeappPhotoDetailChange(value: 'edges' | 'balanced') {
    if (!weappPendingImport || isWeappImportPreviewing) return
    setWeappPhotoDetailMode(value)
    await generateWeappImportPreview(weappPendingImport, { detailMode: value })
  }

  async function handleWeappImportBoardChange(value: string) {
    if (!weappPendingImport || isWeappImportPreviewing) return
    const option = APK_IMPORT_BOARD_OPTIONS.find((item) => item.id === value)
    if (!option) return
    const nextBoard = { width: option.width, height: option.height }
    usePatternStore.getState().setBoardSize(nextBoard)
    usePatternStore.getState().setLedSize(Math.max(option.width, option.height))
    const fittedPath = await renderWeappCalibratedImage(weappPendingImport, {
      boardSize: nextBoard,
      zoom: weappPendingImport.mode === 'photo' ? 1 : weappCalibrationZoom,
      offsetX: weappPendingImport.mode === 'photo' ? 0 : weappCalibrationOffset.x,
      offsetY: weappPendingImport.mode === 'photo' ? 0 : weappCalibrationOffset.y
    })
    const pending = { ...weappPendingImport, filePath: fittedPath }
    setWeappPendingImport(pending)
    await generateWeappImportPreview(pending, { boardSize: nextBoard })
  }

  function saveWeappImportPreview() {
    if (!weappPendingImport || isWeappImportPreviewing) return
    if (isWeappImportSaved) {
      showNativeStatus('已保存到本地图库', 'success')
      return
    }
    if (!hasGeneratedPattern(usePatternStore.getState().pixelMatrix)) {
      showToast('请先生成预览')
      return
    }
    rememberGeneratedPattern({
      title: weappPendingImport.fileName,
      sourceLabel: weappPendingImport.mode === 'photo' ? '导入图片' : '导入图纸'
    })
    setIsWeappImportSaved(true)
    showNativeStatus('已保存到本地图库', 'success')
  }

  function startWeappImportCreation() {
    setIsFreeCreation(false)
    if (!weappPendingImport || isWeappImportPreviewing) return
    if (!hasGeneratedPattern(usePatternStore.getState().pixelMatrix)) {
      showToast('请先生成预览')
      return
    }
    if (!isWeappImportSaved) {
      rememberGeneratedPattern({
        title: weappPendingImport.fileName,
        sourceLabel: weappPendingImport.mode === 'photo' ? '导入图片' : '导入图纸'
      })
    }
    if (!shareTitle.trim()) {
      setShareTitle(sanitizePatternTitle(weappPendingImport.fileName))
    }
    setWeappPendingImport(null)
    setWeappImportError('')
    setWeappImportStage('guide')
    setWeappCalibrationOffset({ x: 0, y: 0 })
    setWeappCalibrationZoom(1)
    setIsWeappImportSaved(false)
    setWeappImportMode(null)
    setWeappHomeStage('tool')
    void handleSendCurrentPattern(
      usePatternStore.getState().pixelMatrix,
      Math.max(
        usePatternStore.getState().pixelMatrix[0]?.length ?? 1,
        usePatternStore.getState().pixelMatrix.length || 1
      )
    )
  }

  async function handleSelectExample(item: ExampleGalleryItem) {
    try {
      usePatternStore.getState().setExampleImage(item.id)

      if (currentEnv === 'weapp') {
        const examplePath = await resolveWeappUploadablePath(
          item.sourceUrl,
          `${item.id}_original.jpg`
        )
        await runGenerate(
          examplePath,
          `${item.id}_original.jpg`
        )
        return
      }

      const response = await Taro.downloadFile({
        url: item.sourceUrl
      })

      if (response.statusCode >= 400 || !response.tempFilePath) {
        throw new Error('示例图片加载失败')
      }

      await runGenerate(response.tempFilePath, `${item.id}_original.jpg`)
    } catch (error) {
      showToast(error instanceof Error ? error.message : '示例图片加载失败')
    }
  }

  async function handleExport(kind: ExportKind) {
    const currentState = usePatternStore.getState()

    if (!hasGeneratedPattern(currentState.pixelMatrix)) {
      showToast('请先上传或选择示例图')
      return
    }

    if (isRnRuntime) {
      showToast('RN Android 端导出文件保存尚未接通，当前无法完成保存')
      return
    }

    const basePayload = {
      session_id: currentState.sessionId,
      pixel_matrix: currentState.pixelMatrix,
      color_summary: currentState.colorSummary,
      palette_preset: currentState.palettePreset
    }

    const payload =
      kind === 'png'
        ? {
            ...basePayload,
            color_data: buildColorHexMap(
              currentState.pixelMatrix,
              currentState.colorSummary,
              currentState.fullPalette
            ),
            cell_size: 20,
            show_grid: true,
            show_codes_in_cells: true,
            show_coordinates: true
          }
        : kind === 'pdf'
          ? {
              ...basePayload,
              show_codes_in_cells: true,
              show_coordinates: true
            }
          : {
              pixel_matrix: currentState.pixelMatrix,
              color_summary: currentState.colorSummary
            }

    Taro.showLoading({
      title: '导出中...'
    })

    try {
      const data = await exportPattern(kind, payload)
      await fileAdapter.saveBinaryFile(
        getExportFileName(kind, currentState.sessionId),
        getExportMimeType(kind),
        data
      )
      showToast(`已导出 ${kind.toUpperCase()}`)
    } catch (error) {
      showToast(error instanceof Error ? error.message : '导出失败')
    } finally {
      Taro.hideLoading()
    }
  }

  function handleOpenSettings() {
    useUIStore.setState({
      isSettingsSheetOpen: true
    })
  }

  function handleCloseSettings() {
    useUIStore.setState({
      isSettingsSheetOpen: false
    })
  }

  function handleChangeBoardSize(nextBoardSize: { width: number; height: number }) {
    if (
      !BOARD_SIZE_OPTIONS.some(
        (option) =>
          option.width === nextBoardSize.width && option.height === nextBoardSize.height
      )
    ) {
      return
    }

    void applyPatternChangeAndMaybeRegenerate({
      applyChange: () => {
        const store = usePatternStore.getState()
        store.setLedSize(Math.max(nextBoardSize.width, nextBoardSize.height))
        store.setBoardSize(nextBoardSize)
      },
      originalImage: usePatternStore.getState().originalImage,
      regenerate: runGenerate
    }).catch((error) => {
      showToast(error instanceof Error ? error.message : '重新生成失败')
    })
  }

  function handleChangeStyle(nextStyleIndex: number) {
    if (!GENERATION_STYLES.some((style) => style.index === nextStyleIndex)) {
      return
    }

    void applyPatternChangeAndMaybeRegenerate({
      applyChange: () => {
        usePatternStore.getState().setStyleIndex(nextStyleIndex)
      },
      originalImage: usePatternStore.getState().originalImage,
      regenerate: runGenerate
    }).catch((error) => {
      showToast(error instanceof Error ? error.message : '重新生成失败')
    })
  }

  async function handleToggleBackground() {
    const store = usePatternStore.getState()
    store.toggleRemoveBackground()

    if (!store.originalImage) {
      showToast(store.removeBackground ? '已关闭自动去背' : '已开启自动去背')
      return
    }

    try {
      await runGenerate(store.originalImage)
    } catch (error) {
      showToast(error instanceof Error ? error.message : '重新生成失败')
    }
  }

  function handleClear() {
    setIsFreeCreation(false)
    weappMutedColorsRef.current = []
    usePatternStore.getState().clear()
    useDeviceStore.getState().clearHighlightCodes()
    useUIStore.setState({
      toastMessage: ''
    })
    if (currentEnv === 'weapp') {
      setWeappHomeStage('landing')
    }
  }

  function handleCreateBlankCanvas() {
    setIsFreeCreation(true)
    const store = usePatternStore.getState()
    const nextMatrix = createEmptyPixelMatrix(store.boardSize.width, store.boardSize.height)

    store.clear()
    usePatternStore.setState({
      pixelMatrix: nextMatrix,
      gridSize: store.boardSize,
      totalBeads: 0,
      colorSummary: [],
      sessionId: `local-edit-${Date.now()}`
    })
    setShareTitle('未命名作品')
    setWeappHomeStage('tool')
    void enterWeappRealtimeSession(nextMatrix)
  }

  async function enterWeappRealtimeSession(matrix: Array<Array<string | null>>) {
    const state = useDeviceStore.getState()
    if (
      state.bleConnectionStatus !== 'connected' ||
      state.bleCharacteristicStatus !== 'ready' ||
      !state.targetDeviceUuid
    ) {
      return false
    }
    if (state.isSending) {
      scheduleWeappPatternSync(matrix)
      return false
    }
    state.setIsSending(true)
    try {
      await bleAdapter.connectKnownDevice?.(state.targetDeviceUuid)
      if (bleAdapter.sendPattern) {
        await bleAdapter.sendPattern({ pixelMatrix: matrix, palette: usePatternStore.getState().fullPalette })
      } else {
        await bleAdapter.enterRealtimeMode?.()
      }
      weappLastSentMatrixRef.current = matrix.map((row) => [...row])
      return true
    } catch (error) {
      weappLastSentMatrixRef.current = null
      showToast(error instanceof Error ? error.message : '进入实时画板失败')
      return false
    } finally {
      state.setIsSending(false)
    }
  }

  function handleSetupBoardChange(boardId: string) {
    const option = BOARD_SIZE_OPTIONS.find((item) => item.id === boardId)
    if (option) {
      handleChangeBoardSize({ width: option.width, height: option.height })
    }
  }

  function syncWeappEditedPattern(nextMatrix: Array<Array<string | null>>) {
    const summary = buildPixelColorSummary(nextMatrix, fullPaletteList)
    usePatternStore.setState((state) => ({
      pixelMatrix: nextMatrix,
      colorSummary: summary,
      gridSize: {
        width: nextMatrix[0]?.length ?? state.boardSize.width,
        height: nextMatrix.length || state.boardSize.height
      },
      totalBeads: countPlacedBeads(nextMatrix),
      previewImage: null,
      sessionId: state.sessionId || `local-edit-${Date.now()}`
    }))
    if (
      currentEnv === 'weapp' &&
      bleConnectionStatus === 'connected' &&
      bleCharacteristicStatus === 'ready'
    ) {
      scheduleWeappPatternSync(bleAdapter.sendPattern ? nextMatrix : maskMutedColors(nextMatrix, weappMutedColorsRef.current))
    }
  }

  function handleWeappColorVisibilityChange(activeCodes: string[]) {
    const matrix = usePatternStore.getState().pixelMatrix
    const usedCodes = new Set(matrix.flat().filter((code): code is string => Boolean(code)))
    const nextMutedCodes = activeCodes.length === 0
      ? []
      : [...usedCodes].filter((code) => !activeCodes.includes(code))
    if ((activeCodes[0] ?? null) === weappActiveCodeRef.current &&
      nextMutedCodes.length === weappMutedColorsRef.current.length &&
      nextMutedCodes.every((code, index) => code === weappMutedColorsRef.current[index])) return
    weappActiveCodeRef.current = activeCodes[0] ?? null
    weappMutedColorsRef.current = nextMutedCodes
    const device = useDeviceStore.getState()
    if (device.bleConnectionStatus === 'connected' && device.bleCharacteristicStatus === 'ready') {
      scheduleWeappPatternSync(bleAdapter.sendPattern ? matrix : maskMutedColors(matrix, nextMutedCodes))
    }
  }

  function scheduleWeappPatternSync(nextMatrix: Array<Array<string | null>>) {
    weappSyncPendingRef.current = {
      matrix: nextMatrix,
      ledSize: Math.max(nextMatrix[0]?.length ?? 1, nextMatrix.length || 1)
    }
    if (weappSyncTimerRef.current) clearTimeout(weappSyncTimerRef.current)
    weappSyncTimerRef.current = setTimeout(() => {
      weappSyncTimerRef.current = null
      const pending = weappSyncPendingRef.current
      weappSyncPendingRef.current = null
      if (!pending) return
      const device = useDeviceStore.getState()
      if (device.bleConnectionStatus !== 'connected' || device.bleCharacteristicStatus !== 'ready') return
      if (useDeviceStore.getState().isSending) {
        weappSyncPendingRef.current = pending
        scheduleWeappPatternSync(pending.matrix)
        return
      }
      const previousMatrix = weappLastSentMatrixRef.current
      if (bleAdapter.sendPattern) {
        void sendWeappDisplayUpdate(pending.matrix)
        return
      }
      const realtimePatch = bleAdapter.sendPattern ? null : buildWeappRealtimePatch(previousMatrix, pending.matrix)
      if (realtimePatch && bleAdapter.sendRealtimePatch) {
        void sendWeappRealtimePatch(realtimePatch, pending.matrix)
        return
      }
      void handleSendCurrentPattern(pending.matrix, pending.ledSize, { silent: true })
    }, 180)
  }

  async function sendWeappDisplayUpdate(matrix: Array<Array<string | null>>) {
    const device = useDeviceStore.getState()
    device.setIsSending(true)
    setWeappSendError('')
    try {
      await weappDisplaySyncRef.current.send({
        pixelMatrix: matrix,
        palette: usePatternStore.getState().fullPalette,
        onProgress: setWeappSendProgress
      }, input => bleAdapter.sendPattern!(input),
      bleAdapter.sendHighlightCode ? code => bleAdapter.sendHighlightCode!(code) : undefined,
      () => weappActiveCodeRef.current)
      weappLastSentMatrixRef.current = matrix.map(row => [...row])
    } catch (error) {
      weappDisplaySyncRef.current.invalidate()
      weappLastSentMatrixRef.current = null
      const message = error instanceof Error ? error.message : '图案发送失败'
      setWeappSendError(message)
      showToast(message)
    } finally {
      setWeappSendProgress(null)
      device.setIsSending(false)
    }
  }

  function buildWeappRealtimePatch(
    previous: Array<Array<string | null>> | null,
    next: Array<Array<string | null>>
  ) {
    if (!previous || previous.length !== next.length || previous[0]?.length !== next[0]?.length) {
      return null
    }
    const grouped = new Map<string, { effect: 0 | 4; rgb: [number, number, number]; points: Array<{ column: number; row: number }> }>()
    next.forEach((row, y) => row.forEach((code, x) => {
      const previousCode = previous[y]?.[x] ?? null
      if (previousCode === code) return
      const effect: 0 | 4 = code ? 0 : 4
      const rgb = (usePatternStore.getState().fullPalette[code || previousCode || '']?.rgb ?? [255, 255, 255]) as [number, number, number]
      const key = `${effect}:${rgb.join(',')}`
      const group = grouped.get(key) ?? { effect, rgb, points: [] }
      group.points.push({ column: x, row: y })
      grouped.set(key, group)
    }))
    return [...grouped.values()]
  }

  async function sendWeappRealtimePatch(
    patches: Array<{ effect: 0 | 4; rgb: [number, number, number]; points: Array<{ column: number; row: number }> }>,
    sentMatrix: Array<Array<string | null>>
  ) {
    useDeviceStore.getState().setIsSending(true)
    try {
      await sendRealtimePatchBatches(patches, (patch) => bleAdapter.sendRealtimePatch!(patch))
      weappLastSentMatrixRef.current = sentMatrix.map((row) => [...row])
    } catch (error) {
      weappLastSentMatrixRef.current = null
      showToast(error instanceof Error ? error.message : '硬件颜色同步失败，请重试')
    } finally {
      useDeviceStore.getState().setIsSending(false)
    }
  }

  async function handleSaveWeappEditor() {
    if (isSavingEditorRef.current) return
    isSavingEditorRef.current = true
    const patternState = usePatternStore.getState()
    const title = shareTitle || '未命名作品'
    const gallerySaveSignature = `${title}\n${patternState.palettePreset}\n${JSON.stringify(patternState.pixelMatrix)}`
    if (lastEditorGallerySaveRef.current !== gallerySaveSignature) {
      rememberGeneratedPattern({
        title,
        sourceLabel: originalImage ? '图片创作' : '自由创作'
      })
      lastEditorGallerySaveRef.current = gallerySaveSignature
    }
    try {
      await saveEditorPatternToAlbum(patternState)
      showToast('作品已保存到本地图库和手机相册')
    } catch (error) {
      const message = error instanceof Error ? error.message : String((error as { errMsg?: string })?.errMsg || '保存失败')
      showToast(`已保存到本地图库；手机相册保存失败：${message}`)
      if (isPhotoAlbumPermissionError(error)) {
        const result = await Taro.showModal({
          title: '需要相册权限',
          content: '作品已保存到本地图库。请允许保存到相册，返回后将自动重试。',
          confirmText: '去设置',
          cancelText: '稍后'
        })
        if (result.confirm) {
          const settings = await Taro.openSetting().catch(() => null)
          if (settings?.authSetting?.['scope.writePhotosAlbum']) {
            try {
              await saveEditorPatternToAlbum(patternState)
              showToast('作品已保存到本地图库和手机相册')
            } catch (retryError) {
              showToast(`本地图库已保存；手机相册重试失败：${retryError instanceof Error ? retryError.message : '请稍后再试'}`)
            }
          }
        }
      }
    } finally {
      isSavingEditorRef.current = false
    }
  }

  async function handleSendCurrentPattern(
    overrideMatrix?: Array<Array<string | null>>,
    overrideLedSize?: number,
    options: { silent?: boolean } = {}
  ) {
    const deviceState = useDeviceStore.getState()
    if (
      deviceState.bleConnectionStatus !== 'connected' ||
      deviceState.bleCharacteristicStatus !== 'ready'
    ) {
      await handleOpenPairSheet()
      return
    }
    if (currentEnv === 'weapp' && bleAdapter.sendPattern) {
      scheduleWeappPatternSync(overrideMatrix ?? usePatternStore.getState().pixelMatrix)
      return
    }
    if (deviceState.isSending) return

    deviceState.setIsSending(true)
    try {
      if (typeof bleAdapter.connectKnownDevice === 'function' && deviceState.targetDeviceUuid) {
        await bleAdapter.connectKnownDevice(deviceState.targetDeviceUuid)
      }
      const patternState = usePatternStore.getState()
      const sent = await autoSendGeneratedPattern({
        bleConnectionStatus: deviceState.bleConnectionStatus,
        bleCharacteristicStatus: deviceState.bleCharacteristicStatus,
        isSending: false,
        ledSize: overrideLedSize ?? patternState.ledSize,
        pixelMatrix: overrideMatrix ?? patternState.pixelMatrix,
        palette: patternState.fullPalette,
        sendPattern: bleAdapter.sendPattern
          ? (input) => bleAdapter.sendPattern!({ ...input, mutedCodes: [...weappMutedColorsRef.current] })
          : undefined,
        beforeSend: async () => {
          await bleAdapter.enterRealtimeMode?.()
        },
        sendImage: (payload) => bleAdapter.sendImage(payload)
      })
      if (currentEnv === 'weapp' && sent) {
        const sentMatrix = overrideMatrix ?? patternState.pixelMatrix
        weappLastSentMatrixRef.current = sentMatrix.map((row) => [...row])
      }
      if (!options.silent) {
        showToast(sent ? '图案已发送到设备' : '当前没有可发送的图案')
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '图案发送失败')
    } finally {
      deviceState.setIsSending(false)
    }
  }

  async function refreshBleDevices() {
    if (typeof bleAdapter.scanNearbyDevices !== 'function') {
      setNearbyBleDevices([])
      return []
    }

    setIsBleScanning(true)
    setNearbyBleDevices([])
    setBleScanError('')

    try {
      const devices = await bleAdapter.scanNearbyDevices()
      setNearbyBleDevices(devices)
      return devices
    } catch (error) {
      setNearbyBleDevices([])
      const message = getBleScanErrorMessage(error)
      setBleScanError(message)
      console.error('蓝牙搜索失败', message)
      return []
    } finally {
      setIsBleScanning(false)
    }
  }

  async function handleOpenPairSheet() {
    useUIStore.setState({
      isPairSheetOpen: true
    })

    if (typeof bleAdapter.scanNearbyDevices === 'function') {
      await refreshBleDevices()
    }
  }

  function handleClosePairSheet() {
    useUIStore.setState({
      isPairSheetOpen: false
    })
  }

  async function handleBleConnection(connect: () => Promise<string | null>) {
    useDeviceStore.getState().setBleConnectionStatus('connecting')
    useDeviceStore.getState().setBleCharacteristicStatus('discovering')

    try {
      const connectedUuid = (await Promise.race([
        connect(),
        new Promise<string | null>((_, reject) =>
          setTimeout(() => reject(new Error('蓝牙连接超时，请重试')), 15_000)
        )
      ]))?.trim().toUpperCase() || ''

      if (!connectedUuid) {
        throw new Error('蓝牙连接成功，但设备 UUID 为空')
      }

      const deviceStatus = bleAdapter.readStatus
        ? await bleAdapter.readStatus().catch(() => null)
        : null
      if (deviceStatus?.cid !== undefined && deviceStatus.pid !== undefined) {
        const restriction = await getDeviceRestriction(
          deviceStatus.cid,
          deviceStatus.pid
        ).catch(() => ({ disabled: false }))
        if (restriction.disabled) {
          await reportAppTelemetry('device_disabled_hit', {
            cid: deviceStatus.cid,
            pid: deviceStatus.pid,
            event_id: restriction.event_id || ''
          }).catch(() => undefined)
          await bleAdapter.disconnect?.().catch(() => undefined)
          throw new Error(restriction.message || '该设备已被停用')
        }
      }

      useDeviceStore.getState().setTargetDeviceUuid(connectedUuid)
      useDeviceStore.getState().setBleConnectionStatus('connected')
      useDeviceStore.getState().setBleCharacteristicStatus('ready')
      reportDeviceConnection({
        deviceId: connectedUuid,
        transport: 'ble',
        state: 'online'
      })
      useUIStore.setState({
        isPairSheetOpen: false
      })
      showToast(`蓝牙已连接 ${connectedUuid}`)
    } catch (error) {
      const isCancelled = error instanceof Error && error.name === 'NotFoundError'
      useDeviceStore.getState().setBleConnectionStatus(isCancelled ? 'idle' : 'error')
      useDeviceStore.getState().setBleCharacteristicStatus(isCancelled ? 'idle' : 'error')
      if (!isCancelled && targetDeviceUuid) {
        reportDeviceConnection({
          deviceId: targetDeviceUuid,
          transport: 'ble',
          state: 'error',
          message: error instanceof Error ? error.message : '蓝牙连接失败'
        })
      }
      if (!isCancelled) {
        showToast(error instanceof Error ? error.message : '蓝牙连接失败')
      }
    }
  }

  async function handleAddBleDevice() {
    if (typeof bleAdapter.scanNearbyDevices === 'function') {
      await refreshBleDevices()
      return
    }

    await handleBleConnection(async () => {
      if (typeof bleAdapter.addTargetDevice === 'function') {
        return await bleAdapter.addTargetDevice()
      }
      return await bleAdapter.connectTargetDevice()
    })
  }

  async function handleRenameBleDevice(deviceKey: string, name: string) {
    if (typeof bleAdapter.renameDevice !== 'function') {
      showToast('当前设备不支持修改名称')
      return
    }
    try {
      await bleAdapter.renameDevice(deviceKey, name)
      setNearbyBleDevices((current) => current.map((device) =>
        device.key === deviceKey ? { ...device, name: name.trim() } : device
      ))
      showToast('设备名称已保存')
    } catch (error) {
      showToast(error instanceof Error ? error.message : '设备名称保存失败')
    }
  }

  async function handleSelectBleDevice(deviceKey: string) {
    await handleBleConnection(async () => {
      if (typeof bleAdapter.connectKnownDevice === 'function') {
        return await bleAdapter.connectKnownDevice(deviceKey)
      }

      const target = nearbyBleDevices.find((device) => device.key === deviceKey)
      return await bleAdapter.connectTargetDevice(target?.uuid || undefined)
    })
  }

  async function handleToggleColor(code: string) {
    const nextCodes = useDeviceStore.getState().toggleHighlightCode(code)
    const highlightRgb = nextCodes
      .map((itemCode) => colorSummary.find((item) => item.code === itemCode)?.rgb)
      .filter((rgb): rgb is [number, number, number] => Array.isArray(rgb))

    try {
      if (bleConnectionStatus === 'connected' && bleCharacteristicStatus === 'ready') {
        await bleAdapter.sendHighlight(highlightRgb)
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '颜色高亮同步失败')
    }
  }

  async function handleToggleHardwarePower() {
    if (
      bleConnectionStatus !== 'connected' ||
      bleCharacteristicStatus !== 'ready' ||
      !bleAdapter.setScreenPower
    ) {
      showToast('请先连接支持电源控制的 PDD 设备')
      void handleOpenPairSheet()
      return
    }
    const next = !isHardwareScreenOn
    try {
      await bleAdapter.setScreenPower(next)
      setIsHardwareScreenOn(next)
      showNativeStatus(next ? '实体屏已开启' : '实体屏已关闭', 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : '实体屏电源控制失败')
    }
  }

  const vm = buildHomeViewModel({
    pixelMatrix,
    targetDeviceUuid,
    colorSummaryCount: colorSummary.length,
    env: currentEnv
  })
  const patternColorLookup = useMemo(
    () =>
      buildColorHexMap(pixelMatrix, colorSummary, fullPalette),
    [colorSummary, fullPalette, pixelMatrix]
  )
  const importPaletteOptions = useMemo(
    () =>
      APK_IMPORT_PALETTE_ORDER.flatMap((id) => {
        const preset = presets[id]
        if (!preset) return []
        return [{
          id,
          label: preset.label,
          count: preset.codes?.length ?? fullPaletteList.length
        }]
      }),
    [fullPaletteList.length, presets]
  )
  const modeQuick = getModeQuickPresentation({
    bleConnectionStatus,
    bleCharacteristicStatus,
    targetDeviceUuid
  })
  const bleAvailable =
    currentEnv === 'weapp'
      ? typeof Taro.openBluetoothAdapter === 'function'
      : typeof bleAdapter.connectTargetDevice === 'function'
  const monitoredDeviceId = targetDeviceUuid.trim().toUpperCase()
  const monitoredDevice = monitoredDeviceId
    ? monitoredDevices[monitoredDeviceId] ?? null
    : null
  const monitoredAlerts = monitoredDeviceId
    ? deviceAlerts.filter((alert) => alert.deviceId === monitoredDeviceId)
    : []
  const pairSheetDevices = useMemo<PairSheetBleOption[]>(
    () => {
      const connectedUuid = targetDeviceUuid
        .trim()
        .toUpperCase()
      const items = nearbyBleDevices.map((device) => {
        const normalizedUuid = device.uuid.trim().toUpperCase()
        const isConnected =
          bleConnectionStatus === 'connected' &&
          bleCharacteristicStatus === 'ready' &&
          !!connectedUuid && normalizedUuid === connectedUuid

        return {
          ...device,
          connected: isConnected,
          meta: isConnected
            ? `已连接设备 ${normalizedUuid}`
            : `附近发现的拼豆板设备 ${normalizedUuid}`
        }
      })

      return items
    },
    [
      bleCharacteristicStatus,
      bleConnectionStatus,
      nearbyBleDevices,
      targetDeviceUuid
    ]
  )
  const discoveredPairSheetDeviceCount = pairSheetDevices.length
  const pairSheetStatusMessage = useMemo(() => {
    if (!bleAvailable) {
      return '当前小程序环境不支持蓝牙连接'
    }
    if (bleConnectionStatus === 'connecting' || isBleScanning) {
      return '正在搜索拼豆设备…'
    }
    if (
      bleConnectionStatus === 'connected' &&
      bleCharacteristicStatus === 'ready' &&
      targetDeviceUuid
    ) {
      return `已连接设备 ${targetDeviceUuid}`
    }
    if (discoveredPairSheetDeviceCount > 0) {
      return `已发现 ${discoveredPairSheetDeviceCount} 台拼豆板设备，点一下即可连接`
    }
    if (bleConnectionStatus === 'error') {
      return '蓝牙连接失败，请重新扫描设备'
    }
    return '点击右上角刷新按钮搜索附近的拼豆设备'
  }, [
    bleAvailable,
    bleCharacteristicStatus,
    bleConnectionStatus,
    discoveredPairSheetDeviceCount,
    isBleScanning,
    targetDeviceUuid
  ])
  const pairSheetStatusTone: 'default' | 'ready' | 'connected' =
    bleConnectionStatus === 'connected' &&
    bleCharacteristicStatus === 'ready' &&
    targetDeviceUuid
      ? 'connected'
      : discoveredPairSheetDeviceCount > 0
        ? 'ready'
        : 'default'

  function handleUploadAreaAction() {
    if (vm.uploadAreaMode === 'upload') {
      void handlePickImage()
      return
    }

    handleOpenPairSheet()
  }

  const versionBadgeStyle =
    currentEnv === 'weapp'
      ? {
          top: `${weappChromeMetrics.badgeTop}px`,
          left: `${weappChromeMetrics.badgeLeft}px`,
          right: 'auto'
        }
      : undefined

  const mainContainerStyle =
    currentEnv === 'weapp'
      ? {
          paddingTop: `${weappChromeMetrics.pageTopPadding}px`,
          paddingRight: '10px',
          paddingLeft: '10px',
          paddingBottom: '20px'
        }
      : undefined
  const styleLabel =
    GENERATION_STYLES.find((style) => style.index === styleIndex)?.name ?? '日漫世界'
  const boardSizeLabel =
    BOARD_SIZE_OPTIONS.find(
      (option) => option.width === boardSize.width && option.height === boardSize.height
    )?.label ?? `${boardSize.width} × ${boardSize.height}`
  const selectedBoardId =
    BOARD_SIZE_OPTIONS.find(
      (option) => option.width === boardSize.width && option.height === boardSize.height
    )?.id ?? BOARD_SIZE_OPTIONS[0].id
  const showWeappLanding = currentEnv === 'weapp' && weappHomeStage === 'landing'
  const showWeappSetup = currentEnv === 'weapp' && weappHomeStage === 'setup'
  const showWeappEditor = currentEnv === 'weapp' && weappHomeStage === 'tool'
  const showLegacyTool = currentEnv !== 'weapp'
  const hideBackgroundBack = currentEnv === 'weapp' && Boolean(isPairSheetOpen || isSettingsSheetOpen || weappImportMode || isMaterialLibraryOpen)

  return (
    <View className={`home-page home-page--${currentEnv} ${showWeappLanding ? 'home-page--fixed-landing' : ''} ${hideBackgroundBack ? 'home-page--overlay-open' : ''}`}>
      {showLegacyTool ? (
        <View className='site-version-badge' style={versionBadgeStyle}>
          v14
        </View>
      ) : null}
      {showWeappLanding || showWeappSetup ? (
        <View
          className={`v13-home-shell ${showWeappSetup ? 'v13-home-shell--setup' : 'v13-home-shell--landing'}`}
          catchMove={showWeappLanding}
          style={{ paddingTop: showWeappLanding ? `${weappChromeMetrics.statusBarInset}px` : '0px' }}
        >
          {showWeappSetup ? (
            <V13CreationSetup
              boardOptions={BOARD_SIZE_OPTIONS.map((option) => ({
                id: option.id,
                label: option.label
              }))}
              paletteOptions={Object.entries(presets).map(([id, preset]) => ({
                id,
                label: preset.label
              }))}
              selectedBoard={selectedBoardId}
              selectedPalette={palettePreset}
              onBack={() => setWeappHomeStage('landing')}
              onBoardChange={handleSetupBoardChange}
              onPaletteChange={(value) => usePatternStore.getState().setPalettePreset(value)}
              onStart={handleCreateBlankCanvas}
            />
          ) : (
            <HomeDisplayBoundary key={homeRecovery.revision} onError={homeRecovery.renderFailed}>
            <V13HomeLanding
              connectionCenterY={weappChromeMetrics.connectionCenterY}
              hasLocalDraft={false}
              onCreate={() => setWeappHomeStage('setup')}
              onPixelImport={() => openWeappImport('pixel-art')}
              onPhotoImport={() => openWeappImport('photo')}
              onOpenLibrary={() => {
                setIsMaterialLibraryOpen(true)
              }}
              onOpenConnection={() => void handleOpenPairSheet()}
              onRestoreDraft={() => undefined}
            />
            </HomeDisplayBoundary>
          )}
        </View>
      ) : null}
      {showWeappEditor ? (
        <View
          className='v13-editor-shell'
          style={{ paddingTop: '0px' }}
        >
          {weappSendError ? <View role='alert' style={{ padding: '16px', background: '#fff1e6', color: '#a33220' }}>
            <Text>发送到拼豆板失败：{weappSendError}</Text>
            <View onClick={() => void handleSendCurrentPattern()}><Text>重试发送</Text></View>
          </View> : null}
          <PixelEditorWeapp
            editable={isFreeCreation}
            matrix={pixelMatrix}
            colors={fullPaletteList}
            presets={presets}
            palettePreset={palettePreset}
            boardLabel={boardSizeLabel}
            colorLookup={patternColorLookup}
            onBack={handleClear}
            onChange={syncWeappEditedPattern}
            onPalettePresetChange={(value) =>
              usePatternStore.getState().setPalettePreset(value)
            }
            onSave={handleSaveWeappEditor}
            deviceReady={modeQuick.connected}
            onColorVisibilityChange={handleWeappColorVisibilityChange}
          />
        </View>
      ) : null}
      {showLegacyTool ? (
        <View className='main-container' style={mainContainerStyle}>
          <View className='result-area'>
          <Toolbar
            boardSizeLabel={boardSizeLabel}
            boardSizeValue={boardSize}
            styleLabel={styleLabel}
            styleIndexValue={styleIndex}
            modeQuickConnected={modeQuick.connected}
            modeQuickLabel={modeQuick.label}
            removeBackground={removeBackground}
            targetDeviceUuid={vm.toolbarChipText}
            onClear={handleClear}
            onChangeBoardSize={handleChangeBoardSize}
            onChangeStyle={handleChangeStyle}
            onOpenPairSheet={handleOpenPairSheet}
            onOpenSettings={handleOpenSettings}
            onPickImage={handlePickImage}
            onToggleBackground={handleToggleBackground}
          />
          {vm.showRnCapabilityHint ? (
            <View className='rn-capability-hint'>
              <Text className='rn-capability-hint__text'>
                Android 端已启用 RN 工程；BLE、扫码与文件保存能力将逐步补齐。
              </Text>
            </View>
          ) : null}
          <CanvasPanel
            previewImage={previewImage}
            pixelMatrix={pixelMatrix}
            colorLookup={patternColorLookup}
            showUploadGuide={vm.showUploadGuide}
            uploadAreaMode={vm.uploadAreaMode}
            uploadAreaClassName={vm.uploadAreaClassName}
            uploadAreaIcon={vm.uploadAreaIcon}
            uploadAreaText={vm.uploadAreaText}
            uploadAreaHint={vm.uploadAreaHint}
            onUploadAreaClick={handleUploadAreaAction}
          />
          {vm.showExampleGallery ? (
            <ExampleGallery items={EXAMPLE_ITEMS} onSelectExample={handleSelectExample} />
          ) : null}
          {vm.showColorPanel ? (
            <ColorPanel
              colors={colorSummary}
              totalBeads={totalBeads}
              onToggleColor={handleToggleColor}
            />
          ) : null}
            <DeviceMonitorPanel
              device={monitoredDevice}
              alerts={monitoredAlerts}
              onAcknowledgeAlert={acknowledgeDeviceAlert}
            />
          </View>
        </View>
      ) : null}
      {currentEnv === 'weapp' ? (
        <Canvas
          id={LOCAL_GENERATION_CANVAS_ID}
          type='2d'
          className='local-generation-canvas'
        />
      ) : null}
      {currentEnv === 'weapp' && weappImportMode ? (
        <V14ImportGuide
          topInset={weappChromeMetrics.pageTopPadding}
          boardOptions={APK_IMPORT_BOARD_OPTIONS.map((option) => ({
            id: option.id,
            label: option.label
          }))}
          busy={isWeappImportPreviewing || isWeappCalibrationApplying || Boolean(importProgress)}
          progress={importProgress}
          errorMessage={weappImportError}
          calibrationOffset={weappCalibrationOffset}
          calibrationZoom={weappCalibrationZoom}
          colorLookup={patternColorLookup}
          hasSelection={weappImportStage === 'result' && Boolean(weappPendingImport)}
          mode={weappImportMode}
          paletteOptions={importPaletteOptions}
          pixelMatrix={pixelMatrix}
          saved={isWeappImportSaved}
          selectedBoard={selectedBoardId}
          selectedPalette={palettePreset}
          recognitionEngine={weappRecognitionEngine}
          generationMetadata={generationMetadata}
          photoDetailMode={weappPhotoDetailMode}
          onPhotoDetailChange={handleWeappPhotoDetailChange}
          sourceImagePath={weappPendingImport?.sourceFilePath}
          stage={weappImportStage}
          onBoardChange={(value) => void handleWeappImportBoardChange(value)}
          onCancel={handleCancelWeappImport}
          onCalibrationBack={() => {
            setWeappPendingImport(null)
            setWeappImportStage('guide')
            setWeappCalibrationOffset({ x: 0, y: 0 })
            setWeappCalibrationZoom(1)
          }}
          onCalibrationConfirm={() => void confirmWeappCalibration()}
          onCalibrationNudge={(deltaX, deltaY) => {
            setWeappCalibrationOffset((current) => ({
              x: Math.max(-20, Math.min(20, current.x + deltaX)),
              y: Math.max(-20, Math.min(20, current.y + deltaY))
            }))
          }}
          onCalibrationPan={(deltaX, deltaY) => {
            setWeappCalibrationOffset((current) => ({
              x: Math.max(-20, Math.min(20, current.x + deltaX)),
              y: Math.max(-20, Math.min(20, current.y + deltaY))
            }))
          }}
          onCalibrationZoom={(zoom) => setWeappCalibrationZoom(Math.max(0.5, Math.min(3, zoom)))}
          onChoose={() => void handlePickImage()}
          onPaletteChange={(value) => void handleWeappImportPaletteChange(value)}
          onRecognitionEngineChange={(value) => void handleWeappRecognitionEngineChange(value)}
          onRemove={handleRemoveWeappImport}
          onSave={saveWeappImportPreview}
          onStart={startWeappImportCreation}
        />
      ) : null}
      {currentEnv === 'weapp' && isMaterialLibraryOpen ? (
        <View className='home-material-library'>
          <MaterialLibrary
            onClose={() => setIsMaterialLibraryOpen(false)}
            onImported={() => {
              setIsMaterialLibraryOpen(false)
              setWeappHomeStage('tool')
            }}
          />
        </View>
      ) : null}
      <PairSheet
        visible={isPairSheetOpen}
        topInset={weappChromeMetrics.pageTopPadding}
        bleAvailable={bleAvailable}
        bleConnectionStatus={bleConnectionStatus}
        statusMessage={pairSheetStatusMessage}
        statusTone={pairSheetStatusTone}
        devices={pairSheetDevices}
        isScanning={isBleScanning}
        scanError={bleScanError}
        onClose={handleClosePairSheet}
        onSelectDevice={handleSelectBleDevice}
        onAddDevice={handleAddBleDevice}
        onRenameDevice={handleRenameBleDevice}
      />
      <SettingsSheet
        visible={isSettingsSheetOpen}
        onClose={handleCloseSettings}
        onExport={handleExport}
      />
      <ToastHost message={toastMessage} />
      {weappSendProgress !== null ? <View className='weapp-send-mask' catchMove>
        <View className='weapp-send-dialog' role='alert'>
          <View className='weapp-send-spinner' />
          <Text>发送中：{weappSendProgress}%</Text>
        </View>
      </View> : null}
      {currentEnv !== 'weapp' ? <AppTabBar current='tool' /> : weappHomeStage === 'landing' ? (
        <HomeDisplayBoundary key={`tab-${homeRecovery.revision}`} onError={homeRecovery.renderFailed}>
        <AppTabBar current='tool' />
        </HomeDisplayBoundary>
      ) : null}
      <HomeRecoveryNotice id={homeRecovery.failure} onRetry={homeRecovery.retry} />
    </View>
  )
}
