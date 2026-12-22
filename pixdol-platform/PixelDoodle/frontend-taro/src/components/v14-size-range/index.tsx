import { useRef } from 'react'
import Taro from '@tarojs/taro'
import { Image, Text, View } from '@tarojs/components'
import type { ITouchEvent } from '@tarojs/components/types/common'
import rangeMaxIcon from '@/assets/v14/local-gallery/range-max.png'
import rangeMinIcon from '@/assets/v14/local-gallery/range-min.png'
import './index.scss'

export interface V14SizeRangeOption {
  label: string
  value: number
}

interface V14SizeRangeProps {
  options: V14SizeRangeOption[]
  minIndex: number
  maxIndex: number
  onChange: (minIndex: number, maxIndex: number) => void
}

type RangeTouchEvent = ITouchEvent

type TrackRect = {
  left: number
  width: number
}

export function V14SizeRange({
  options,
  minIndex,
  maxIndex,
  onChange
}: V14SizeRangeProps) {
  const dragThumbRef = useRef<'min' | 'max' | null>(null)
  const trackRectRef = useRef<TrackRect | null>(null)
  const lastDragAtRef = useRef(0)
  const denominator = Math.max(1, options.length - 1)
  const minPercent = (minIndex / denominator) * 100
  const maxPercent = (maxIndex / denominator) * 100

  function selectIndex(index: number) {
    if (Math.abs(index - minIndex) <= Math.abs(index - maxIndex)) {
      onChange(Math.min(index, maxIndex), maxIndex)
      return
    }
    onChange(minIndex, Math.max(index, minIndex))
  }

  function readTouchX(event: RangeTouchEvent) {
    const touch = event.touches?.[0]
    if (!touch) return null
    const value = touch.clientX ?? touch.pageX
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  }

  function applyDragPosition(clientX: number) {
    const rect = trackRectRef.current
    if (!rect || rect.width <= 0 || !dragThumbRef.current) return

    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const index = Math.round(ratio * denominator)
    if (dragThumbRef.current === 'min') {
      onChange(Math.min(index, maxIndex), maxIndex)
    } else {
      onChange(minIndex, Math.max(index, minIndex))
    }
    lastDragAtRef.current = Date.now()
  }

  function handleTouchStart(event: RangeTouchEvent) {
    const clientX = readTouchX(event)
    if (clientX === null) return

    Taro.createSelectorQuery()
      .select('#v14-size-range-track')
      .boundingClientRect((result) => {
        const rect = Array.isArray(result) ? result[0] : result
        if (!rect || typeof rect.left !== 'number' || typeof rect.width !== 'number') {
          return
        }

        trackRectRef.current = {
          left: rect.left,
          width: rect.width
        }
        const minX = rect.left + (rect.width * minIndex) / denominator
        const maxX = rect.left + (rect.width * maxIndex) / denominator
        dragThumbRef.current = Math.abs(clientX - minX) <= Math.abs(clientX - maxX)
          ? 'min'
          : 'max'
        applyDragPosition(clientX)
      })
      .exec()
  }

  function handleTouchMove(event: RangeTouchEvent) {
    const clientX = readTouchX(event)
    if (clientX !== null) applyDragPosition(clientX)
  }

  function handleTouchEnd() {
    dragThumbRef.current = null
    trackRectRef.current = null
  }

  function handleMarkClick(index: number) {
    if (Date.now() - lastDragAtRef.current < 500) return
    selectIndex(index)
  }

  return (
    <View
      className='v14-size-range'
      aria-label='按图纸尺寸筛选'
      catchMove
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <View id='v14-size-range-track' className='v14-size-range__track'>
        <View
          className='v14-size-range__selection'
          style={{ left: `${minPercent}%`, width: `${maxPercent - minPercent}%` }}
        />
        {options.map((option, index) => (
          <View
            key={`${option.label}-${option.value}`}
            id={`v14-size-range-mark-${index}`}
            className={`v14-size-range__mark ${option.value === 52 ? 'is-size-52' : ''}`}
            style={{ left: `${(index / denominator) * 100}%` }}
            onClick={() => handleMarkClick(index)}
          >
            <Text>{option.label}</Text>
          </View>
        ))}
        <Image
          className='v14-size-range__thumb v14-size-range__thumb--max'
          mode='aspectFit'
          src={rangeMaxIcon}
          style={{ left: `${maxPercent}%` }}
        />
        <Image
          className='v14-size-range__thumb v14-size-range__thumb--min'
          mode='aspectFit'
          src={rangeMinIcon}
          style={{ left: `${minPercent}%` }}
        />
      </View>
    </View>
  )
}
