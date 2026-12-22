import Taro from '@tarojs/taro'
import { Text, View } from '@tarojs/components'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CanvasPanel } from '@/components/canvas-panel'
import { fitCanvas, constrainView } from '@/features/pixel-editor/viewport'
import type { PixelMatrix } from '@/types/api'

let instance = 0
export function ImportPatternPreview({ matrix, colorLookup }: { matrix: PixelMatrix; colorLookup: Record<string, string> }) {
  const id = useRef('')
  if (!id.current) id.current = `import-preview-viewport-${++instance}`
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const columns = matrix[0]?.length || 1, rows = matrix.length || 1
  useEffect(() => {
    let active = true, epoch = 0
    const measure = () => {
      const ticket = ++epoch
      Taro.nextTick(() => {
        if (!active) return
        Taro.createSelectorQuery().select(`#${id.current}`).boundingClientRect().exec(result => {
          const rect = result?.[0]
          if (active && ticket === epoch && rect?.width > 0 && rect?.height > 0) setSize({ width: rect.width, height: rect.height })
        })
      })
    }
    measure()
    Taro.onWindowResize?.(measure)
    return () => { active = false; epoch++; Taro.offWindowResize?.(measure) }
  }, [columns, rows])
  const fitted = useMemo(() => size ? fitCanvas(size, columns, rows) : null, [size, columns, rows])
  return <View id={id.current} className='v14-import-guide__preview-viewport'>
    {size && fitted ? <CanvasPanel snapshotPreview blankCellStyle='white' canvasId='pattern-canvas-import-preview'
      colorLookup={colorLookup} pixelMatrix={matrix} activeCodes={[]} showCodes={false}
      displayMaxPatternDim={fitted.maxDimension}
      viewTransform={{ ...size, ...constrainView({ scale: 1, x: 0, y: 0 }, size, fitted) }}
      showUploadGuide={false} uploadAreaClassName='upload-area' uploadAreaHint='' uploadAreaIcon='+'
      uploadAreaMode='upload' uploadAreaText='' /> : <Text>正在准备预览…</Text>}
  </View>
}
