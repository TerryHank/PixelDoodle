import { Image, ScrollView, Text, View } from '@tarojs/components'
import backIcon from '@/assets/v13/device-connection/back.png'
import downIcon from '@/assets/v14/import-pixel/down.png'
import leftIcon from '@/assets/v14/import-pixel/left.png'
import rightIcon from '@/assets/v14/import-pixel/right.png'
import upIcon from '@/assets/v14/import-pixel/up.png'
import zoomInIcon from '@/assets/v14/import-pixel/zoom-in.png'
import zoomOutIcon from '@/assets/v14/import-pixel/zoom-out.png'
import { ImportPatternPreview } from './pattern-preview'
import type { GeneratePatternOutcome } from '@/services/pattern-service'
import type { PixelMatrix } from '@/types/api'
import { useRef } from 'react'
import './index.scss'

interface ImportOption {
  id: string
  label: string
}

interface PaletteOption extends ImportOption {
  count: number
}

interface CalibrationTouchPoint {
  clientX?: number
  clientY?: number
  pageX?: number
  pageY?: number
}

interface CalibrationTouchEventLike {
  touches?: ArrayLike<CalibrationTouchPoint>
  preventDefault?: () => void
  stopPropagation?: () => void
}

interface CalibrationGesture {
  mode: 'pan' | 'pinch'
  lastX: number
  lastY: number
  initialDistance: number
  initialZoom: number
}

interface V14ImportGuideProps {
  photoDetailMode?: 'edges' | 'balanced'
  onPhotoDetailChange?: (value: 'edges' | 'balanced') => void
  generationMetadata?: GeneratePatternOutcome['metadata'] | null
  progress?: { percent: number; label: string } | null
  topInset?: number
  mode: 'pixel-art' | 'photo'
  stage?: 'guide' | 'calibrate' | 'result'
  hasSelection: boolean
  busy?: boolean
  errorMessage?: string
  saved?: boolean
  pixelMatrix?: PixelMatrix
  colorLookup?: Record<string, string>
  paletteOptions: PaletteOption[]
  boardOptions: ImportOption[]
  selectedPalette: string
  selectedBoard: string
  recognitionEngine?: 'quantize' | 'onnx' | 'paddleocr'
  sourceImagePath?: string
  calibrationOffset?: { x: number; y: number }
  calibrationZoom?: number
  onCancel: () => void
  onChoose: () => void
  onRemove: () => void
  onPaletteChange: (value: string) => void
  onBoardChange: (value: string) => void
  onRecognitionEngineChange?: (value: 'quantize' | 'onnx' | 'paddleocr') => void
  onCalibrationBack?: () => void
  onCalibrationConfirm?: () => void
  onCalibrationNudge?: (deltaX: number, deltaY: number) => void
  onCalibrationPan?: (deltaX: number, deltaY: number) => void
  onCalibrationZoom?: (zoom: number) => void
  onSave: () => void
  onStart: () => void
}

export function V14ImportGuide({
  photoDetailMode = 'edges',
  onPhotoDetailChange,
  generationMetadata,
  progress,
  topInset = 0,
  mode,
  stage,
  hasSelection,
  busy = false,
  errorMessage = '',
  saved = false,
  pixelMatrix = [],
  colorLookup = {},
  paletteOptions,
  boardOptions,
  selectedPalette,
  selectedBoard,
  recognitionEngine = 'quantize',
  sourceImagePath = '',
  calibrationOffset = { x: 0, y: 0 },
  calibrationZoom = 1,
  onCancel,
  onChoose,
  onRemove,
  onPaletteChange,
  onBoardChange,
  onRecognitionEngineChange,
  onCalibrationBack,
  onCalibrationConfirm,
  onCalibrationNudge,
  onCalibrationPan,
  onCalibrationZoom,
  onSave,
  onStart
}: V14ImportGuideProps) {
  const isPhoto = mode === 'photo'
  const resolvedStage = stage ?? (hasSelection ? 'result' : 'guide')
  const selectedBoardOption = boardOptions.find((option) => option.id === selectedBoard)
  const boardMatch = selectedBoardOption?.id.match(/^(\d+)x(\d+)$/)
  const calibrationColumns = Math.max(1, Number(boardMatch?.[1] ?? 29))
  const calibrationRows = Math.max(1, Number(boardMatch?.[2] ?? 29))
  const safeCalibrationZoom = Math.min(3, Math.max(0.5, calibrationZoom))
  const gridCellWidth = (100 / calibrationColumns) * safeCalibrationZoom
  const gridCellHeight = (100 / calibrationRows) * safeCalibrationZoom
  const gestureRef = useRef<CalibrationGesture | null>(null)

  function touchPoints(event: CalibrationTouchEventLike) {
    return Array.from(event.touches ?? []).map((touch) => ({
      x: Number.isFinite(touch.clientX) ? Number(touch.clientX) : Number(touch.pageX ?? 0),
      y: Number.isFinite(touch.clientY) ? Number(touch.clientY) : Number(touch.pageY ?? 0)
    }))
  }

  function touchDistance(first: { x: number; y: number }, second: { x: number; y: number }) {
    return Math.hypot(second.x - first.x, second.y - first.y)
  }

  function touchCenter(first: { x: number; y: number }, second: { x: number; y: number }) {
    return {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2
    }
  }

  function handleCalibrationTouchStart(event: CalibrationTouchEventLike) {
    if (busy) return
    event.preventDefault?.()
    event.stopPropagation?.()
    const points = touchPoints(event)
    if (points.length >= 2) {
      const center = touchCenter(points[0], points[1])
      gestureRef.current = {
        mode: 'pinch',
        lastX: center.x,
        lastY: center.y,
        initialDistance: touchDistance(points[0], points[1]),
        initialZoom: safeCalibrationZoom
      }
      return
    }
    if (points.length === 1) {
      gestureRef.current = {
        mode: 'pan',
        lastX: points[0].x,
        lastY: points[0].y,
        initialDistance: 0,
        initialZoom: safeCalibrationZoom
      }
    }
  }

  function handleCalibrationTouchMove(event: CalibrationTouchEventLike) {
    if (busy) return
    const gesture = gestureRef.current
    if (!gesture) return
    event.preventDefault?.()
    event.stopPropagation?.()
    const points = touchPoints(event)
    if (points.length >= 2) {
      const center = touchCenter(points[0], points[1])
      const distance = touchDistance(points[0], points[1])
      if (gesture.mode !== 'pinch' || gesture.initialDistance <= 0) {
        gesture.mode = 'pinch'
        gesture.initialDistance = distance
        gesture.initialZoom = safeCalibrationZoom
      } else if (distance > 0) {
        onCalibrationZoom?.(
          Math.max(0.5, Math.min(3, gesture.initialZoom * (distance / gesture.initialDistance)))
        )
      }
      onCalibrationPan?.((center.x - gesture.lastX) / 8, (center.y - gesture.lastY) / 8)
      gesture.lastX = center.x
      gesture.lastY = center.y
      return
    }
    if (points.length !== 1) return
    if (gesture.mode === 'pinch') {
      gesture.mode = 'pan'
      gesture.lastX = points[0].x
      gesture.lastY = points[0].y
      gesture.initialDistance = 0
      return
    }
    onCalibrationPan?.((points[0].x - gesture.lastX) / 8, (points[0].y - gesture.lastY) / 8)
    gesture.lastX = points[0].x
    gesture.lastY = points[0].y
  }

  function handleCalibrationTouchEnd(event: CalibrationTouchEventLike) {
    event.preventDefault?.()
    const points = touchPoints(event)
    if (points.length === 1) {
      gestureRef.current = {
        mode: 'pan',
        lastX: points[0].x,
        lastY: points[0].y,
        initialDistance: 0,
        initialZoom: safeCalibrationZoom
      }
    } else {
      gestureRef.current = null
    }
  }

  return (
    <View
      className='v14-import-sheet'
      style={{ paddingTop: `max(12vh, ${topInset}px)` }}
      role='dialog'
      aria-modal='true'
      aria-label='导入图片'
    >
      <View className='v14-import-sheet__mask' aria-label='关闭导入图片' onClick={busy ? undefined : onCancel} catchMove />
      <View className={`v14-import-guide ${hasSelection ? 'v14-import-guide--settings' : ''} ${resolvedStage === 'guide' ? 'v14-import-guide--picker' : ''}`}>
      <View className='v14-import-guide__header'>
        <Image className='v14-import-guide__close' mode='aspectFit' src={backIcon} onClick={busy ? undefined : onCancel} />
        <Text>导入图片</Text>
        {resolvedStage === 'result' && hasSelection ? (
          <View className={`v14-import-guide__save ${saved ? 'is-saved' : ''}`} onClick={onSave}>
            <Text>▣</Text>
            <Text>{saved ? '已保存' : '保存'}</Text>
          </View>
        ) : <View />}
      </View>
      <ScrollView className='v14-import-guide__body' scrollY enhanced showScrollbar={false}>
      <View className='v14-import-guide__body-content'>
      {resolvedStage === 'calibrate' ? (
        <View className='v14-import-guide__calibration'>
          <View className='v14-import-guide__step-rail' aria-label='导入图纸流程'>
            {[1, 2, 3].map((item) => (
              <View key={item} className={item <= 2 ? 'is-active' : ''}><Text>{item}</Text></View>
            ))}
          </View>
          <View className='v14-import-guide__calibration-copy'>
            <Text className='v14-import-guide__panel-title'>步骤2/3：网格校准</Text>
            <Text className='v14-import-guide__panel-copy'>让网格线与图片像素格准确重合，再开始识别。</Text>
          </View>
          <View
            className='v14-import-guide__calibration-preview'
            onTouchStart={handleCalibrationTouchStart}
            onTouchMove={handleCalibrationTouchMove}
            onTouchEnd={handleCalibrationTouchEnd}
            onTouchCancel={handleCalibrationTouchEnd}
          >
            {sourceImagePath ? (
              <Image
                className='v14-import-guide__calibration-image'
                mode='aspectFit'
                src={sourceImagePath}
              />
            ) : null}
            <View
              className='v14-import-guide__calibration-grid'
              style={{
                backgroundSize: `${gridCellWidth}% ${gridCellHeight}%`,
                backgroundPosition: 'center',
                transform: `translate(${calibrationOffset.x * gridCellWidth}%, ${calibrationOffset.y * gridCellHeight}%)`
              }}
            />
          </View>
          <View className='v14-import-guide__calibration-controls'>
            <View className='v14-import-guide__dpad'>
              <View aria-label='向上微调' onClick={() => onCalibrationNudge?.(0, -1)}><Image mode='aspectFit' src={upIcon} /></View>
              <View aria-label='向左微调' onClick={() => onCalibrationNudge?.(-1, 0)}><Image mode='aspectFit' src={leftIcon} /></View>
              <View aria-label='向下微调' onClick={() => onCalibrationNudge?.(0, 1)}><Image mode='aspectFit' src={downIcon} /></View>
              <View aria-label='向右微调' onClick={() => onCalibrationNudge?.(1, 0)}><Image mode='aspectFit' src={rightIcon} /></View>
            </View>
            <View className='v14-import-guide__zoom-controls'>
              <View
                className={calibrationZoom <= 0.5 ? 'is-disabled' : ''}
                aria-label='缩小网格单格'
                onClick={() => onCalibrationZoom?.(Math.max(0.5, calibrationZoom - 0.05))}
              ><Image mode='aspectFit' src={zoomOutIcon} /></View>
              <Text>{calibrationZoom.toFixed(2)}</Text>
              <View
                className={calibrationZoom >= 3 ? 'is-disabled' : ''}
                aria-label='放大网格单格'
                onClick={() => onCalibrationZoom?.(Math.min(3, calibrationZoom + 0.05))}
              ><Image mode='aspectFit' src={zoomInIcon} /></View>
            </View>
          </View>
          <View className='v14-import-guide__actions v14-import-guide__calibration-actions'>
            <View className={busy ? 'is-disabled' : ''} onClick={busy ? undefined : onCalibrationBack}><Text>上一步</Text></View>
            <View
              className={`v14-import-guide__calibration-confirm ${busy ? 'is-disabled' : ''}`}
              onClick={busy ? undefined : onCalibrationConfirm}
            ><Text>{busy ? '正在应用校准…' : '应用网格校准'}</Text></View>
          </View>
        </View>
      ) : hasSelection ? (
        <>
          <View className='v14-import-guide__settings-panel'>
            {isPhoto && onPhotoDetailChange ? <>
              <Text className='v14-import-guide__setting-title'>照片细节</Text>
              <View className='v14-import-guide__engine-row'>
                {([['edges', '细节优先'], ['balanced', '颜色平滑']] as const).map(([value, label]) =>
                  <View key={value} className={photoDetailMode === value ? 'is-selected' : ''} onClick={() => { if (!busy) onPhotoDetailChange(value) }}><Text>{label}</Text></View>)}
              </View>
            </> : null}
            {!isPhoto ? (
              <>
                <Text className='v14-import-guide__setting-title'>识别方式</Text>
                <View className='v14-import-guide__engine-row'>
                  {([
                    ['quantize', '保真颜色匹配'],
                    ['onnx', 'ONNX 图纸识别'],
                    ['paddleocr', 'PaddleOCR + 颜色'],
                  ] as const).map(([value, label]) => (
                    <View
                      className={recognitionEngine === value ? 'is-selected' : ''}
                      key={value}
                      onClick={() => {
                        if (!busy) onRecognitionEngineChange?.(value)
                      }}
                    ><Text>{label}</Text></View>
                  ))}
                </View>
              </>
            ) : null}
            <Text className='v14-import-guide__setting-title'>配色方案</Text>
            <View className='v14-import-guide__scheme-row'>
              <View className='is-selected'><Text>默认</Text></View>
            </View>

            <Text className='v14-import-guide__setting-title'>颜色套餐（颜色数量）</Text>
            <ScrollView className='v14-import-guide__option-scroll' scrollX enhanced showScrollbar={false}>
              <View className='v14-import-guide__option-row'>
                {paletteOptions.map((option) => (
                  <View
                    className={selectedPalette === option.id ? 'is-selected' : ''}
                    key={option.id}
                    onClick={() => {
                      if (!busy) onPaletteChange(option.id)
                    }}
                  >
                    <Text>{option.id}色({option.count})</Text>
                  </View>
                ))}
              </View>
            </ScrollView>

            <Text className='v14-import-guide__setting-title'>钉板尺寸</Text>
            <ScrollView className='v14-import-guide__option-scroll' scrollX enhanced showScrollbar={false}>
              <View className='v14-import-guide__option-row'>
                {boardOptions.map((option) => (
                  <View
                    className={selectedBoard === option.id ? 'is-selected' : ''}
                    key={option.id}
                    onClick={() => {
                      if (!busy) onBoardChange(option.id)
                    }}
                  >
                    <Text>{option.label.replace(/\s/g, '')}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>

          <View className='v14-import-guide__pattern-preview'>
            <ImportPatternPreview matrix={pixelMatrix} colorLookup={colorLookup} />
            <View className='v14-import-guide__remove' onClick={onRemove}><Text>×</Text></View>
            {busy ? <View className='v14-import-guide__busy'><Text>正在更新预览…</Text></View> : null}
          </View>

          {!busy && generationMetadata ? <View className='v14-import-guide__engine-status'>
            <Text>实际使用：{generationMetadata.actualEngine === 'quantize' ? generationMetadata.colorMode === 'faithful' ? '保真颜色匹配' : '普通量化' : generationMetadata.actualEngine === 'onnx' ? 'ONNX 图纸识别' : 'PaddleOCR + 颜色'}</Text>
            {isPhoto && generationMetadata.detailMode ? <Text>{generationMetadata.detailMode === 'edges' ? '细节优先 · 完整构图' : '颜色平滑 · 完整构图'}</Text> : null}
            {generationMetadata.fallback ? <Text>所选识别未完成，已改用本地匹配（{generationMetadata.fallbackReason === 'timeout' ? '识别超时' : generationMetadata.fallbackReason === 'empty-result' ? '未返回有效图案' : '识别失败'}）</Text> : null}
          </View> : null}

          <View className={`v14-import-guide__start ${busy ? 'is-disabled' : ''}`} onClick={() => {
            if (!busy) onStart()
          }}>
            <Text>{busy ? '生成预览中…' : '开始创作'}</Text>
          </View>
        </>
      ) : (
        <>
          <View className='v14-import-guide__preview' onClick={busy ? undefined : onChoose}>
            <Text className='v14-import-guide__add'>＋</Text>
            <Text>{busy ? '正在导入…' : '选择图片'}</Text>
          </View>

          <View className='v14-import-guide__actions'>
            <View onClick={busy ? undefined : onCancel}><Text>取消</Text></View>
            <View className='v14-import-guide__choose' onClick={busy ? undefined : onChoose}><Text>{busy ? '正在导入…' : '选择图片'}</Text></View>
          </View>
        </>
      )}
      {errorMessage ? <View className='v14-import-guide__error'><Text>{errorMessage}</Text></View> : null}
      </View>
      </ScrollView>
      </View>
      {progress ? (
        <View className='v14-import-progress' role='dialog' aria-modal='true' aria-label='图片处理进度' catchMove>
          <View className='v14-import-progress__panel'>
            <View className='v14-import-progress__spinner' />
            <Text className='v14-import-progress__title'>{progress.label}</Text>
            <View className='v14-import-progress__row'>
              <View className='v14-import-progress__track'>
                <View className='v14-import-progress__fill' style={{ width: `${Math.max(0, Math.min(100, progress.percent))}%` }} />
              </View>
              <Text>{Math.max(0, Math.min(100, progress.percent))}%</Text>
            </View>
            <Text className='v14-import-progress__caption'>阶段进度</Text>
          </View>
        </View>
      ) : null}
    </View>
  )
}
