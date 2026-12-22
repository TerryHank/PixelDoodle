import Taro, { useDidShow, useDidHide } from '@tarojs/taro'
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Canvas, Image, Text, View } from '@tarojs/components'
import type { UploadAreaMode } from '@/pages/home/view-model'
import { useDeviceStore } from '@/store/device-store'
import type { PixelMatrix } from '@/types/api'
import {
  buildCanvasRenderModel,
  drawCanvasRenderModel
} from '@/utils/pattern-render'
import { getRuntimeEnv } from '@/utils/runtime-env'
import './index.scss'

export interface CanvasPanelProps {
  snapshotPreview?: boolean
  onRawPatternTouch?: (phase: PatternTouchPhase, event: PatternTouchEvent) => boolean
  showUploadGuide: boolean
  uploadAreaMode: UploadAreaMode
  uploadAreaClassName: string
  uploadAreaIcon: string
  uploadAreaText: string
  uploadAreaHint: string
  previewImage?: string | null
  pixelMatrix?: PixelMatrix
  colorLookup?: Record<string, string>
  activeCodes?: string[]
  mutedCodes?: string[]
  blankCellStyle?: 'checkerboard' | 'white'
  showCodes?: boolean
  selectedCells?: Set<string>
  displayMaxPatternDim?: number
  viewTransform?: { width: number; height: number; scale: number; x: number; y: number }
  canvasId?: string
  onUploadAreaClick?: () => void
  onPatternCellTouchStart?: (cell: { x: number; y: number }) => void
  onPatternCellTouchMove?: (cell: { x: number; y: number }) => void
  onPatternCellTouchEnd?: () => void
}

export type PatternTouchPhase = 'start' | 'move' | 'end' | 'cancel'
export interface PatternTouchEvent {
  touches?: ArrayLike<{ clientX?: number; clientY?: number; pageX?: number; pageY?: number; x?: number; y?: number }>
  preventDefault?: () => void
  stopPropagation?: () => void
}

let canvasInstanceId = 0
const CANVAS_VIRTUAL_MAX_DIM = 640

type CanvasTouchEvent = Parameters<
  NonNullable<ComponentProps<typeof Canvas>['onTouchStart']>
>[0]

function resolveDisplayMaxPatternDim() {
  try {
    const windowInfo =
      typeof Taro.getWindowInfo === 'function'
        ? Taro.getWindowInfo()
        : Taro.getSystemInfoSync()
    const windowWidth = Number(windowInfo.windowWidth || 0)

    if (windowWidth > 0) {
      return Math.max(160, Math.min(CANVAS_VIRTUAL_MAX_DIM, Math.floor(windowWidth - 28)))
    }
  } catch {}

  return CANVAS_VIRTUAL_MAX_DIM
}

export function CanvasPanel({
  snapshotPreview = false,
  onRawPatternTouch,
  showUploadGuide,
  uploadAreaMode,
  uploadAreaClassName,
  uploadAreaIcon,
  uploadAreaText,
  uploadAreaHint,
  previewImage,
  pixelMatrix = [],
  colorLookup = {},
  activeCodes,
  mutedCodes,
  blankCellStyle,
  showCodes = false,
  selectedCells,
  displayMaxPatternDim,
  viewTransform,
  canvasId: canvasIdProp,
  onUploadAreaClick,
  onPatternCellTouchStart,
  onPatternCellTouchMove,
  onPatternCellTouchEnd
}: CanvasPanelProps) {
  const currentEnv = getRuntimeEnv()
  const canvasIdRef = useRef('')
  if (!canvasIdRef.current) canvasIdRef.current = `${canvasIdProp || 'pattern-canvas'}-${++canvasInstanceId}`
  const canvasId = canvasIdRef.current
  const [visibleRevision, setVisibleRevision] = useState(0)
  const [snapshot, setSnapshot] = useState<{ path: string; model: unknown; transform: unknown } | null>(null)
  const [snapshotError, setSnapshotError] = useState(false)
  const drawTicketRef = useRef(0)
  const canvasNodeRef = useRef<
    | (HTMLCanvasElement & {
        width: number
        height: number
        getContext: (kind: '2d') => CanvasRenderingContext2D | null
      })
    | null
  >(null)
  const canvasContextRef = useRef<CanvasRenderingContext2D | null>(null)
  const lastDrawRef = useRef<{
    model: ReturnType<typeof buildCanvasRenderModel>
    matrix: PixelMatrix
    colors: Record<string, string>
    blankCellStyle: CanvasPanelProps['blankCellStyle']
    hasAnnotations: boolean
  } | null>(null)
  const canvasRectRef = useRef({ left: 0, top: 0 })
  function releaseCanvasNode() {
    drawTicketRef.current += 1
    canvasNodeRef.current = null
    canvasContextRef.current = null
    lastDrawRef.current = null
  }
  useDidHide(releaseCanvasNode)
  useDidShow(() => {
    releaseCanvasNode()
    setVisibleRevision(value => value + 1)
  })
  useEffect(() => releaseCanvasNode, [])
  const activeHighlightCodes = useDeviceStore((state) => state.activeHighlightCodes)
  const resolvedActiveCodes = activeCodes ?? activeHighlightCodes
  const hasPattern = pixelMatrix.some((row) => row.length > 0)
  const gridWidth = pixelMatrix[0]?.length || 0
  const gridHeight = pixelMatrix.length

  const renderModel = useMemo(
    () =>
      hasPattern && gridWidth > 0 && gridHeight > 0
        ? buildCanvasRenderModel({
            gridWidth,
            gridHeight,
            pixelMatrix,
            activeCodes: new Set(resolvedActiveCodes),
            mutedCodes: mutedCodes ? new Set(mutedCodes) : undefined,
            maxPatternDim: CANVAS_VIRTUAL_MAX_DIM,
            displayMaxPatternDim:
              displayMaxPatternDim ?? resolveDisplayMaxPatternDim()
          })
        : null,
    [
      displayMaxPatternDim,
      gridHeight,
      gridWidth,
      hasPattern,
      pixelMatrix,
      mutedCodes,
      resolvedActiveCodes
    ]
  )

  const isWeappCanvasMode = currentEnv === 'weapp' && renderModel !== null

  useEffect(() => {
    if (!isWeappCanvasMode || !renderModel) {
      canvasNodeRef.current = null
      canvasContextRef.current = null
      lastDrawRef.current = null
      return
    }

    const drawTicket = drawTicketRef.current + 1
    drawTicketRef.current = drawTicket

    const drawIntoCanvas = () => {
      const canvasNode = canvasNodeRef.current
      const context = canvasContextRef.current
      if (!canvasNode || !context) {
        return false
      }

      const windowInfo =
        typeof Taro.getWindowInfo === 'function'
          ? Taro.getWindowInfo()
          : Taro.getSystemInfoSync()
      const dpr = Math.max(1, Number(windowInfo.pixelRatio || 1))

      const width = Math.max(1, Math.floor((viewTransform?.width ?? renderModel.canvasWidth) * dpr))
      const height = Math.max(1, Math.floor((viewTransform?.height ?? renderModel.canvasHeight) * dpr))
      const resized = canvasNode.width !== width || canvasNode.height !== height ||
        ((!lastDrawRef.current || Boolean(viewTransform)) && typeof context.setTransform !== 'function')
      if (resized) {
        canvasNode.width = width
        canvasNode.height = height
      }

      if (typeof context.setTransform === 'function') {
        context.setTransform(dpr, 0, 0, dpr, 0, 0)
      } else if ((resized || !lastDrawRef.current) && typeof context.scale === 'function') {
        context.scale(dpr, dpr)
      }

      if (viewTransform) {
        context.clearRect(0, 0, viewTransform.width, viewTransform.height)
        const sx = renderModel.displayWidth / renderModel.canvasWidth * viewTransform.scale
        const sy = renderModel.displayHeight / renderModel.canvasHeight * viewTransform.scale
        if (typeof context.setTransform === 'function') {
          context.setTransform(dpr * sx, 0, 0, dpr * sy, dpr * viewTransform.x, dpr * viewTransform.y)
        } else {
          context.translate(viewTransform.x, viewTransform.y)
          context.scale(sx, sy)
        }
      }

      const previous = lastDrawRef.current
      const hasAnnotations = showCodes || Boolean(selectedCells?.size)
      drawCanvasRenderModel({
        context,
        model: renderModel,
        colorLookup,
        blankCellStyle,
        previousModel: !viewTransform && !resized && previous?.matrix === pixelMatrix && previous.colors === colorLookup &&
          previous.blankCellStyle === blankCellStyle && !previous.hasAnnotations && !hasAnnotations
          ? previous.model : undefined
      })
      lastDrawRef.current = { model: renderModel, matrix: pixelMatrix, colors: colorLookup, blankCellStyle, hasAnnotations }

      if (showCodes && renderModel.cellSize >= 10) {
        context.fillStyle = 'rgba(48, 32, 18, 0.74)'
        context.font = `700 ${Math.max(6, Math.floor(renderModel.cellSize * 0.28))}px sans-serif`
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        renderModel.cells.forEach((cell) => {
          if (!cell.code) return
          context.fillText(
            cell.code,
            cell.x * renderModel.cellSize + renderModel.cellSize / 2,
            cell.y * renderModel.cellSize + renderModel.cellSize / 2,
            renderModel.cellSize - 2
          )
        })
      }

      if (selectedCells && selectedCells.size > 0) {
        context.fillStyle = 'rgba(35, 199, 220, 0.28)'
        context.strokeStyle = '#06b6d4'
        context.lineWidth = Math.max(1, Math.min(3, renderModel.cellSize * 0.18))
        selectedCells.forEach((key) => {
          const [x, y] = key.split(':').map(Number)
          if (!Number.isInteger(x) || !Number.isInteger(y)) return
          context.fillRect(
            x * renderModel.cellSize,
            y * renderModel.cellSize,
            renderModel.cellSize,
            renderModel.cellSize
          )
          context.strokeRect(
            x * renderModel.cellSize + context.lineWidth / 2,
            y * renderModel.cellSize + context.lineWidth / 2,
            Math.max(0, renderModel.cellSize - context.lineWidth),
            Math.max(0, renderModel.cellSize - context.lineWidth)
          )
        })
      }

      if (snapshotPreview) {
        setSnapshotError(false)
        Taro.canvasToTempFilePath({ canvas: canvasNode as never, x: 0, y: 0, width, height, destWidth: width, destHeight: height, fileType: 'png' })
          .then(result => {
            if (drawTicketRef.current !== drawTicket) return
            if (!result.tempFilePath) { setSnapshotError(true); return }
            setSnapshot({ path: result.tempFilePath, model: renderModel, transform: viewTransform })
          })
          .catch(() => { if (drawTicketRef.current === drawTicket) setSnapshotError(true) })
      }

      return true
    }

    if (drawIntoCanvas()) {
      return
    }

    Taro.nextTick(() => {
      if (drawTicketRef.current !== drawTicket) {
        return
      }

      Taro.createSelectorQuery()
        .select(`#${canvasId}`)
        .fields({ node: true, size: true, rect: true } as never)
        .exec((result) => {
          if (drawTicketRef.current !== drawTicket) {
            return
          }

          const canvasNode = result?.[0]?.node as
            | (HTMLCanvasElement & {
                width: number
                height: number
                getContext: (kind: '2d') => CanvasRenderingContext2D | null
              })
            | undefined

          if (!canvasNode) {
            return
          }

          const context = canvasNode.getContext('2d')
          if (!context) {
            return
          }

          canvasNodeRef.current = canvasNode
          canvasContextRef.current = context
          canvasRectRef.current = {
            left: Number(result?.[0]?.left || 0),
            top: Number(result?.[0]?.top || 0)
          }
          drawIntoCanvas()
        })
    })
  }, [blankCellStyle, canvasId, colorLookup, isWeappCanvasMode, renderModel, selectedCells, showCodes, visibleRevision, viewTransform, snapshotPreview])

  function resolvePatternCell(event: CanvasTouchEvent) {
    if (!renderModel || gridWidth <= 0 || gridHeight <= 0) {
      return null
    }

    const touch = event.touches?.[0] as
      | { x?: number; y?: number; clientX?: number; clientY?: number }
      | undefined
    if (!touch) {
      return null
    }

    const localX = Number.isFinite(Number(touch.x))
      ? Number(touch.x)
      : Number(touch.clientX || 0) - canvasRectRef.current.left
    const localY = Number.isFinite(Number(touch.y))
      ? Number(touch.y)
      : Number(touch.clientY || 0) - canvasRectRef.current.top
    const x = Math.floor((localX / renderModel.displayWidth) * gridWidth)
    const y = Math.floor((localY / renderModel.displayHeight) * gridHeight)

    if (x < 0 || y < 0 || x >= gridWidth || y >= gridHeight) {
      return null
    }

    return { x, y }
  }

  function handlePatternTouch(
    event: CanvasTouchEvent,
    callback?: (cell: { x: number; y: number }) => void
  ) {
    const cell = resolvePatternCell(event)
    if (cell) {
      callback?.(cell)
    }
  }

  return (
    <View className='canvas-container'>
      {showUploadGuide ? (
        <View className={uploadAreaClassName} onClick={onUploadAreaClick}>
          <Text
            className={`upload-area-icon ${
              uploadAreaMode === 'upload' ? 'upload-area-icon--plus' : ''
            }`}
          >
            {uploadAreaIcon}
          </Text>
          <Text className='upload-area-text'>{uploadAreaText}</Text>
          <Text className='upload-area-hint'>{uploadAreaHint}</Text>
        </View>
      ) : isWeappCanvasMode && renderModel ? (
        <View className='preview-section'>
          <Canvas
            id={canvasId}
            type='2d'
            className='pattern-canvas'
            style={{
              ...(snapshotPreview ? { position: 'fixed' as const, left: '-10000px', top: '0px' } : {}),
              width: `${viewTransform?.width ?? renderModel.displayWidth}px`,
              height: `${viewTransform?.height ?? renderModel.displayHeight}px`
            }}
            onTouchStart={(event) => { if (!onRawPatternTouch?.('start', event)) handlePatternTouch(event, onPatternCellTouchStart) }}
            onTouchMove={(event) => { if (!onRawPatternTouch?.('move', event)) handlePatternTouch(event, onPatternCellTouchMove) }}
            onTouchEnd={(event) => { if (!onRawPatternTouch?.('end', event)) onPatternCellTouchEnd?.() }}
            onTouchCancel={(event) => { if (!onRawPatternTouch?.('cancel', event)) onPatternCellTouchEnd?.() }}
          />
          {snapshotPreview ? snapshot && snapshot.model === renderModel && snapshot.transform === viewTransform
            ? <Image className='pattern-canvas-snapshot' mode='aspectFit' src={snapshot.path} style={{ width: `${viewTransform?.width ?? renderModel.displayWidth}px`, height: `${viewTransform?.height ?? renderModel.displayHeight}px`, flex: 'none' }} />
            : <Text>{snapshotError ? '预览图片生成失败，请重新选择图片' : '正在准备预览…'}</Text>
            : null}
        </View>
      ) : renderModel ? (
        <View className='preview-section'>
          <View
            className='pattern-grid'
            style={{
              width: `${renderModel.canvasWidth}px`,
              height: `${renderModel.canvasHeight}px`
            }}
          >
            {renderModel.cells.map((cell) => {
              const cellStyle = {
                left: `${cell.x * renderModel.cellSize}px`,
                top: `${cell.y * renderModel.cellSize}px`,
                width: `${renderModel.cellSize}px`,
                height: `${renderModel.cellSize}px`,
                backgroundColor:
                  cell.code === null
                    ? 'transparent'
                    : (colorLookup[cell.code] || '#FFFFFF'),
                borderWidth: renderModel.cellSize >= 4 ? '1px' : '0px'
              }

              return (
                <View
                  key={`${cell.x}-${cell.y}`}
                  className={`pattern-cell ${
                    cell.code === null ? 'pattern-cell--transparent' : ''
                  }`}
                  style={cellStyle}
                >
                  {cell.masked ? <View className='pattern-cell__mask' /> : null}
                </View>
              )
            })}
          </View>
        </View>
      ) : previewImage ? (
        <View className='preview-section'>
          <Image
            className='preview-image'
            mode='aspectFit'
            src={previewImage}
          />
        </View>
      ) : (
        <View className='upload-area' onClick={onUploadAreaClick}>
          <Text className='upload-area-text'>请上传图片或选择示例图</Text>
        </View>
      )}
    </View>
  )
}
