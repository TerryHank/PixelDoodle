import Taro from '@tarojs/taro'
import { Image, Picker, Text, View } from '@tarojs/components'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader } from '@/components/page-header'
import colorSettingsIcon from '@/assets/v13/editor/color-settings.png'
import saveIcon from '@/assets/v13/editor/save.png'
import { CanvasPanel, type PatternTouchEvent, type PatternTouchPhase } from '@/components/canvas-panel'
import { PatternThumb } from '@/components/pattern-thumb'
import type { PaletteColor, PalettePresetMap, PixelMatrix } from '@/types/api'
import {
  buildPixelColorSummary,
  setPixelCell, floodFillPixelMatrix, rasterizeGridLine, createEmptyPixelMatrix,
  mirrorPixelMatrixHorizontally, rotatePixelMatrixClockwise, getPresetColors,
  clonePixelMatrix,
  getDefaultEditorPartitionSize,
  matricesEqual,
  resolveWeappEditorCanvasMaxDim
} from './model'
import { getPartitionLayout, getPartitionOrigin, slicePartition } from './partition'
import { constrainView, fitCanvas, pinchView, pointToCell, type Point, type ViewTransform } from './viewport'
import penIcon from '@/assets/v13/editor/pen.png'
import eraserIcon from '@/assets/v13/editor/eraser.png'
import fillIcon from '@/assets/v13/editor/fill.png'
import './index.scss'

const PARTITION_SIZES = [29, 32, 52, 78, 104]

export interface PixelEditorWeappProps {
  editable?: boolean
  matrix: PixelMatrix
  colors: PaletteColor[]
  presets: PalettePresetMap
  palettePreset: string
  boardLabel: string
  colorLookup: Record<string, string>
  onBack: () => void
  onChange: (matrix: PixelMatrix) => void
  onPalettePresetChange: (preset: string) => void
  onSave: () => void
  deviceReady?: boolean
  onColorVisibilityChange?: (activeCodes: string[]) => void
}

export function PixelEditorWeapp({
  editable = false,
  presets, palettePreset, onChange,
  matrix,
  colors,
  colorLookup,
  onBack,
  onSave,
  onColorVisibilityChange
}: PixelEditorWeappProps) {
  const workingMatrixRef = useRef<PixelMatrix>(clonePixelMatrix(matrix))
  const [workingMatrix, setWorkingMatrix] = useState(() => clonePixelMatrix(matrix))
  const [tool, setTool] = useState('pen')
  const [selectedCode, setSelectedCode] = useState('')
  const [showCodes, setShowCodes] = useState(false)
  const [undoStack, setUndoStack] = useState<PixelMatrix[]>([])
  const [redoStack, setRedoStack] = useState<PixelMatrix[]>([])
  const stroke = useRef<{ matrix: PixelMatrix; code: string; tool: string; last: Point | null } | null>(null)
  const penColors = useMemo(() => getPresetColors(colors, presets, palettePreset), [colors, presets, palettePreset])
  useEffect(() => {
    if (!penColors.some(color => color.code === selectedCode)) setSelectedCode(penColors[0]?.code ?? '')
  }, [penColors, selectedCode])
  const [partitionSize, setPartitionSize] = useState(() =>
    getDefaultEditorPartitionSize(matrix)
  )
  const [partitionIndex, setPartitionIndex] = useState(0)
  const [activeCodes, setActiveCodes] = useState<string[]>([])
  const activeCodesRef = useRef<string[]>([])
  const baseCanvasMaxDim = useMemo(() => {
    try {
      const windowInfo =
        typeof Taro.getWindowInfo === 'function'
          ? Taro.getWindowInfo()
          : Taro.getSystemInfoSync()
      return resolveWeappEditorCanvasMaxDim(Number(windowInfo.windowWidth || 0))
    } catch {
      return resolveWeappEditorCanvasMaxDim(0)
    }
  }, [])
  const [viewport, setViewport] = useState({ width: baseCanvasMaxDim, height: baseCanvasMaxDim })
  const viewportRectRef = useRef({ ...viewport, left: 0, top: 0 })
  const [view, setView] = useState<ViewTransform>({ scale: 1, x: 0, y: 0 })
  const viewRef = useRef(view)
  const gestureRef = useRef<{ mode: 'edit' | 'pan' | 'pinch'; last: Point; anchor: Point; distance: number; start: ViewTransform } | null>(null)
  const touchQueueRef = useRef<Array<{ phase: PatternTouchPhase; points: Point[] }> | null>(null)
  const measurementEpoch = useRef(0)

  const usedColors = useMemo(() => buildPixelColorSummary(workingMatrix, colors), [workingMatrix, colors])
  const matrixWidth = workingMatrix[0]?.length ?? 0
  const matrixHeight = workingMatrix.length
  const partitionLayout = useMemo(
    () => getPartitionLayout(workingMatrix, partitionSize),
    [partitionSize, workingMatrix]
  )
  const partitioned = matrixWidth > partitionSize || matrixHeight > partitionSize
  const displayedMatrix = useMemo(
    () => partitioned
      ? slicePartition(workingMatrix, partitionSize, partitionIndex)
      : workingMatrix,
    [partitioned, partitionIndex, partitionSize, workingMatrix]
  )
  const displayedWidth = displayedMatrix[0]?.length || 1
  const displayedHeight = displayedMatrix.length || 1
  const fitted = useMemo(() => fitCanvas(viewport, displayedWidth, displayedHeight), [viewport, displayedWidth, displayedHeight])
  const fittedRef = useRef(fitted)
  fittedRef.current = fitted

  function updateView(next: ViewTransform) {
    const limited = constrainView(next, viewportRectRef.current, fittedRef.current)
    viewRef.current = limited
    setView(limited)
  }

  function resetView() {
    cancelStroke()
    measurementEpoch.current += 1
    touchQueueRef.current = null
    gestureRef.current = null
    updateView({ scale: 1, x: 0, y: 0 })
  }

  function measureViewport(done?: () => void, reset = false) {
    const epoch = ++measurementEpoch.current
    if (typeof Taro.createSelectorQuery !== 'function') { done?.(); return }
    Taro.createSelectorQuery().select('.pixel-editor-weapp__stage').boundingClientRect().exec((results) => {
      if (epoch !== measurementEpoch.current) return
      const rect = results?.[0]
      if (rect?.width > 0 && rect?.height > 0) {
        viewportRectRef.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        fittedRef.current = fitCanvas(rect, displayedWidth, displayedHeight)
        setViewport({ width: rect.width, height: rect.height })
        updateView(reset ? { scale: 1, x: 0, y: 0 } : viewRef.current)
      }
      done?.()
    })
  }

  useEffect(() => {
    cancelStroke()
    gestureRef.current = null
    touchQueueRef.current = null
    const measure = () => {
      cancelStroke()
      gestureRef.current = null
      touchQueueRef.current = null
      Taro.nextTick(() => measureViewport(undefined, true))
    }
    measure()
    Taro.onWindowResize?.(measure)
    return () => {
      measurementEpoch.current += 1
      touchQueueRef.current = null
      Taro.offWindowResize?.(measure)
    }
  }, [partitionIndex, partitionSize, displayedWidth, displayedHeight])

  function processTouch(phase: PatternTouchPhase, points: Point[]) {
    const rect = viewportRectRef.current
    const local = points.map(point => ({ x: point.x - rect.left, y: point.y - rect.top }))
    if (phase === 'cancel') { cancelStroke(); gestureRef.current = null; return }
    if (local.length >= 2) {
      const center = { x: (local[0].x + local[1].x) / 2, y: (local[0].y + local[1].y) / 2 }
      const distance = Math.hypot(local[0].x - local[1].x, local[0].y - local[1].y)
      if (gestureRef.current?.mode !== 'pinch') {
        cancelStroke()
        if (editable) setTool('pan')
        gestureRef.current = { mode: 'pinch', last: center, anchor: center, distance: Math.max(1, distance), start: viewRef.current }
      } else {
        const gesture = gestureRef.current
        updateView(pinchView(gesture.start, gesture.anchor, center, distance / gesture.distance, rect, fittedRef.current))
      }
      return
    }
    const gesture = gestureRef.current
    if (!local.length) {
      if (gesture?.mode === 'edit' && stroke.current) {
        const before = stroke.current.matrix
        stroke.current = null
        commit(before, workingMatrixRef.current)
      }
      gestureRef.current = null
      return
    }
    if (gesture?.mode === 'pinch') {
      gestureRef.current = { ...gesture, mode: 'pan', last: local[0] }
      return
    }
    if (phase === 'start' && !gesture) {
      const mode = editable && tool !== 'pan' ? 'edit' : 'pan'
      gestureRef.current = { mode, last: local[0], anchor: local[0], distance: 0, start: viewRef.current }
      if (mode === 'edit') {
        stroke.current = { matrix: clonePixelMatrix(workingMatrixRef.current), code: selectedCode, tool, last: null }
        paint(local[0], true)
      }
    } else if (phase === 'move' && gesture?.mode === 'pan') {
      updateView({ ...viewRef.current, x: viewRef.current.x + local[0].x - gesture.last.x, y: viewRef.current.y + local[0].y - gesture.last.y })
      gesture.last = local[0]
    } else if (phase === 'move' && gesture?.mode === 'edit') {
      paint(local[0], false)
    }
  }

  function cancelStroke() {
    if (!stroke.current) return
    workingMatrixRef.current = stroke.current.matrix
    setWorkingMatrix(stroke.current.matrix)
    setSelectedCode(stroke.current.code)
    setTool(stroke.current.tool)
    stroke.current = null
  }

  function commit(previous: PixelMatrix, next: PixelMatrix) {
    if (!editable || matricesEqual(previous, next)) return
    setUndoStack(items => [...items, clonePixelMatrix(previous)].slice(-40))
    setRedoStack([])
    workingMatrixRef.current = next
    setWorkingMatrix(next)
    onChange(next)
  }

  function paint(point: Point, first: boolean) {
    const snapshot = stroke.current
    if (!snapshot || !editable) return
    const cell = pointToCell(point, viewRef.current, fittedRef.current, displayedWidth, displayedHeight)
    if (!cell) return
    const origin = partitioned ? getPartitionOrigin(partitionIndex, partitionLayout, partitionSize) : { x: 0, y: 0 }
    const target = { x: cell.x + origin.x, y: cell.y + origin.y }
    if (snapshot.tool === 'eyedropper') {
      if (first) { const code = workingMatrixRef.current[target.y]?.[target.x]; if (code) { setSelectedCode(code); setTool('pen') } }
      return
    }
    if (snapshot.tool === 'fill' && !first) return
    let next = workingMatrixRef.current
    const code = snapshot.tool === 'eraser' ? null : snapshot.code || null
    if (snapshot.tool === 'fill') next = floodFillPixelMatrix(next, target.x, target.y, code)
    else for (const p of snapshot.last ? rasterizeGridLine(snapshot.last, target) : [target]) next = setPixelCell(next, p.x, p.y, code)
    snapshot.last = target
    workingMatrixRef.current = next
    setWorkingMatrix(next)
  }

  function historyStep(redo: boolean) {
    const stack = redo ? redoStack : undoStack
    const next = stack[stack.length - 1]
    if (!next) return
    const current = clonePixelMatrix(workingMatrixRef.current)
    if (redo) { setRedoStack(stack.slice(0, -1)); setUndoStack(items => [...items, current]) }
    else { setUndoStack(stack.slice(0, -1)); setRedoStack(items => [...items, current]) }
    workingMatrixRef.current = next
    setWorkingMatrix(next)
    onChange(next)
  }

  function handleRawTouch(phase: PatternTouchPhase, event: PatternTouchEvent) {
    event.stopPropagation?.()
    event.preventDefault?.()
    const points = Array.from(event.touches ?? []).map(touch => ({
      x: Number(touch.clientX ?? touch.pageX ?? touch.x ?? 0),
      y: Number(touch.clientY ?? touch.pageY ?? touch.y ?? 0)
    }))
    if (touchQueueRef.current) touchQueueRef.current.push({ phase, points })
    else if (phase === 'start' && !gestureRef.current) {
      touchQueueRef.current = [{ phase, points }]
      measureViewport(() => {
        const queued = touchQueueRef.current ?? []
        touchQueueRef.current = null
        queued.forEach(item => processTouch(item.phase, item.points))
      })
    } else processTouch(phase, points)
    return true
  }
  const previewColors = useMemo(
    () => colors.map((color) => ({ ...color, count: 0 })),
    [colors]
  )
  const lightweightPreview = matrixWidth * matrixHeight > 40_000

  useEffect(() => {
    onColorVisibilityChange?.([])
  }, [])

  useEffect(() => {
    if (matricesEqual(matrix, workingMatrixRef.current)) {
      return
    }

    const next = clonePixelMatrix(matrix)
    workingMatrixRef.current = next
    setWorkingMatrix(next)
  }, [matrix])

  useEffect(() => {
    setPartitionIndex((current) => Math.min(current, partitionLayout.total - 1))
  }, [partitionLayout.total])

  useEffect(() => {
    setPartitionSize((current) =>
      current === PARTITION_SIZES[0]
        ? getDefaultEditorPartitionSize(matrixWidth, matrixHeight)
        : current
    )
    setPartitionIndex(0)
  }, [matrixHeight, matrixWidth])


  return (
    <View className='pixel-editor-weapp'>
      <PageHeader title={
        <View className='pixel-editor-weapp__save-area'>
          <View className='pixel-editor-weapp__save' aria-label='保存' onClick={onSave}>
            <Image mode='aspectFit' src={saveIcon} />
          </View>
          <Text className='pixel-editor-weapp__title'>创作</Text>
          <View className='pixel-editor-weapp__reset' aria-label='还原画布视图' onClick={resetView}><Text>还原</Text></View>
        </View>
      } onBack={onBack} />

      {partitioned ? (
        <View className='pixel-editor-weapp__partition-panel'>
          <View className='pixel-editor-weapp__partition-overview'>
            <PatternThumb pixelMatrix={workingMatrix} colorSummary={previewColors} />
            <View>
              <Text>作品总览 · {matrixWidth}×{matrixHeight}</Text>
              <Text>{lightweightPreview ? '大于 40,000 格，已启用轻量分区预览' : '当前区与全图编辑实时同步'}</Text>
            </View>
          </View>
          <View className='pixel-editor-weapp__partition-controls'>
            <Picker
              mode='selector'
              range={PARTITION_SIZES.map((size) => `${size}×${size}`)}
              value={PARTITION_SIZES.indexOf(partitionSize)}
              onChange={(event) => {
                setPartitionSize(PARTITION_SIZES[Number(event.detail.value)] || 29)
                setPartitionIndex(0)
              }}
            >
              <View><Text>分区板型 {partitionSize}×{partitionSize}</Text></View>
            </Picker>
            <View className={partitionIndex === 0 ? 'is-disabled' : ''} onClick={() => setPartitionIndex((value) => Math.max(0, value - 1))}><Text>上一页</Text></View>
            <Picker
              mode='selector'
              range={Array.from({ length: partitionLayout.total }, (_, index) => `第 ${index + 1} 区`)}
              value={partitionIndex}
              onChange={(event) => setPartitionIndex(Number(event.detail.value))}
            >
              <View><Text>第 {partitionIndex + 1}/{partitionLayout.total} 区</Text></View>
            </Picker>
            <View className={partitionIndex >= partitionLayout.total - 1 ? 'is-disabled' : ''} onClick={() => setPartitionIndex((value) => Math.min(partitionLayout.total - 1, value + 1))}><Text>下一页</Text></View>
          </View>
        </View>
      ) : null}

      <View className='pixel-editor-weapp__viewport' catchMove>
        <View className='pixel-editor-weapp__stage-frame'>
        <View className='pixel-editor-weapp__stage'>
        <View
          className='pixel-editor-weapp__canvas-scale'
          style={{ width: `${viewport.width}px`, height: `${viewport.height}px` }}
        >
          <CanvasPanel
            showUploadGuide={false}
            uploadAreaMode='upload'
            uploadAreaClassName='upload-area'
            uploadAreaIcon='+'
            uploadAreaText=''
            uploadAreaHint=''
            pixelMatrix={displayedMatrix}
            showCodes={editable && showCodes}
            activeCodes={activeCodes}
            colorLookup={colorLookup}
            blankCellStyle='white'
            displayMaxPatternDim={fitted.maxDimension}
            viewTransform={{ ...viewport, ...view }}
            onRawPatternTouch={handleRawTouch}
          />
        </View>
        </View>
        <View className='pixel-editor-weapp__gestures' catchMove
          onTouchStart={(event) => handleRawTouch('start', event)}
          onTouchMove={(event) => handleRawTouch('move', event)}
          onTouchEnd={(event) => handleRawTouch('end', event)}
          onTouchCancel={(event) => handleRawTouch('cancel', event)} />
        </View>
      </View>

      <View className='pixel-editor-weapp__palette-panel'>
        <View className='pixel-editor-weapp__section-title'><Image mode='aspectFit' src={colorSettingsIcon} /><Text>已用颜色</Text></View>
        <View className='pixel-editor-weapp__used-colors'>
          <View className='pixel-editor-weapp__swatch-grid pixel-editor-weapp__used-swatches'>
            {usedColors.map((color) => (
              <View
                key={color.code}
                data-color-code={color.code}
                className={`pixel-editor-weapp__swatch ${activeCodes.length === 0 || activeCodes.includes(color.code) ? 'is-highlighted' : 'is-muted'}`}
                onClick={() => {
                  const next = activeCodesRef.current.length === 1 && activeCodesRef.current[0] === color.code
                    ? []
                    : [color.code]
                  activeCodesRef.current = next
                  setActiveCodes(next)
                  onColorVisibilityChange?.(next)
                }}
              >
                <View className='pixel-editor-weapp__swatch-color' style={{ backgroundColor: color.hex }} />
                <Text>{color.code}</Text>
                <Text>{color.count} 颗</Text>
              </View>
            ))}
          </View>
        </View>
      </View>
      {editable ? <View className='pixel-editor-weapp__palette-panel'>
        <Text className='pixel-editor-weapp__section-title'>画笔颜色</Text>
        <View className='pixel-editor-weapp__pen-colors'>{penColors.map(color =>
          <View key={color.code} data-pen-color={color.code} className={`pixel-editor-weapp__swatch ${selectedCode === color.code ? 'is-highlighted' : ''}`}
            onClick={() => { setSelectedCode(color.code); setTool('pen') }}>
            <View className='pixel-editor-weapp__swatch-color' style={{ backgroundColor: color.hex }} /><Text>{color.code}</Text>
          </View>)}</View>
        <View className='pixel-editor-weapp__toolbar'>
          {[['pen', '画笔', penIcon], ['eyedropper', '吸管', ''], ['eraser', '橡皮擦', eraserIcon], ['fill', '填充', fillIcon], ['pan', '移动', '']].map(([id, label, icon]) =>
            <View key={id} data-tool={id} className={`pixel-editor-weapp__tool ${tool === id ? 'is-active' : ''}`} onClick={() => setTool(id)}>
              {icon ? <Image mode='aspectFit' src={icon} /> : null}<Text>{label}</Text>
            </View>)}
          <View className='pixel-editor-weapp__tool' onClick={() => historyStep(false)}><Text>撤销</Text></View>
          <View className='pixel-editor-weapp__tool' onClick={() => historyStep(true)}><Text>重做</Text></View>
          <View className='pixel-editor-weapp__tool' onClick={async () => { const answer = await Taro.showModal({ title: '清空画布', content: '确定清空当前画布吗？这一步可以撤销。' }); if (answer.confirm) commit(workingMatrixRef.current, createEmptyPixelMatrix(matrixWidth, matrixHeight)) }}><Text>清空</Text></View>
          <View className='pixel-editor-weapp__tool' onClick={() => setShowCodes(value => !value)}><Text>色号</Text></View>
          <View className='pixel-editor-weapp__tool' onClick={() => commit(workingMatrixRef.current, mirrorPixelMatrixHorizontally(workingMatrixRef.current))}><Text>镜像</Text></View>
          <View className='pixel-editor-weapp__tool' onClick={() => { if (matrixWidth === matrixHeight) commit(workingMatrixRef.current, rotatePixelMatrixClockwise(workingMatrixRef.current)) }}><Text>旋转</Text></View>
        </View>
      </View> : null}
    </View>
  )
}
