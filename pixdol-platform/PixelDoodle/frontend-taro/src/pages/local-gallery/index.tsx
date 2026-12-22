import { useMemo, useState } from 'react'
import Taro from '@tarojs/taro'
import { Image, Input, ScrollView, Text, View } from '@tarojs/components'
import deleteIcon from '@/assets/v14/local-gallery/delete.png'
import editIcon from '@/assets/v14/local-gallery/edit.png'
import searchIcon from '@/assets/v14/local-gallery/search.png'
import shareIcon from '@/assets/v14/local-gallery/share.png'
import { AppTabBar } from '@/components/app-tab-bar'
import { PatternThumb } from '@/components/pattern-thumb'
import {
  V14SizeRange,
  type V14SizeRangeOption
} from '@/components/v14-size-range'
import { prepareLocalGalleryEdit } from '@/services/local-gallery-edit-handoff'
import { filterLocalGallery } from '@/features/local-gallery/model'
import { useHistoryStore } from '@/store/history-store'
import { usePatternStore } from '@/store/pattern-store'
import { createPatternShareToken } from '@/services/share-token'
import type { PatternHistoryEntry } from '@/types/community'
import './index.scss'
import { getPageChrome, getPageContentStyle } from '@/utils/page-chrome'
import { getRuntimeEnv } from '@/utils/runtime-env'
import { navigateAppTab } from '@/services/app-tab-navigation'

const SIZE_RANGE_OPTIONS: V14SizeRangeOption[] = [
  { label: '0×0', value: 0 },
  { label: '32×32', value: 32 },
  { label: '52×52', value: 52 },
  { label: '78×78', value: 78 },
  { label: '104×104', value: 104 },
  { label: '不限', value: Number.POSITIVE_INFINITY }
]

function maxGridDimension(entry: PatternHistoryEntry) {
  return Math.max(entry.gridSize.width, entry.gridSize.height)
}

export default function LocalGalleryPage() {
  const entries = useHistoryStore((state) => state.entries)
  const renameEntry = useHistoryStore((state) => state.renameEntry)
  const removeEntry = useHistoryStore((state) => state.removeEntry)
  const [query, setQuery] = useState('')
  const [minSizeIndex, setMinSizeIndex] = useState(0)
  const [maxSizeIndex, setMaxSizeIndex] = useState(SIZE_RANGE_OPTIONS.length - 1)
  const [selectedId, setSelectedId] = useState('')
  const [editingTitle, setEditingTitle] = useState('')
  const [isRenaming, setIsRenaming] = useState(false)
  const [shareToken, setShareToken] = useState('')

  const visibleEntries = useMemo(() => {
    const minSize = SIZE_RANGE_OPTIONS[minSizeIndex].value
    const maxSize = SIZE_RANGE_OPTIONS[maxSizeIndex].value
    return filterLocalGallery(entries, query, 'all', 'newest').filter((entry) => {
      const dimension = maxGridDimension(entry)
      return dimension >= minSize && dimension <= maxSize
    })
  }, [entries, maxSizeIndex, minSizeIndex, query])
  const selectedEntry = entries.find((entry) => entry.id === selectedId) ?? null

  async function continueEditing(entry: PatternHistoryEntry) {
    prepareLocalGalleryEdit(entry)
    await navigateAppTab('/pages/home/index')
  }

  async function confirmDelete(entry: PatternHistoryEntry) {
    const result = await Taro.showModal({
      title: '删除本地作品',
      content: `确定删除「${entry.title}」吗？删除后无法恢复。`,
      confirmText: '删除',
      confirmColor: '#c2410c'
    })
    if (result.confirm) {
      removeEntry(entry.id)
      setSelectedId('')
    }
  }

  async function shareEntry(entry: PatternHistoryEntry) {
    usePatternStore.setState(buildPatternStateFromHistory(entry))
    const token = createPatternShareToken(entry)
    setShareToken(token)
    await Taro.setClipboardData({ data: token }).catch(() => undefined)
    if (process.env.TARO_ENV !== 'h5') {
      await Taro.showShareMenu({
        withShareTicket: true,
        menus: ['shareAppMessage', 'shareTimeline']
      }).catch(() => undefined)
    }
  }

  function openEntry(entry: PatternHistoryEntry) {
    setSelectedId(entry.id)
    setEditingTitle(entry.title)
    setIsRenaming(false)
  }

  return (
    <View className='local-gallery-page'>
      <ScrollView className='local-gallery-page__scroll' scrollY>
        <View className='local-gallery-page__content' style={getPageContentStyle()}>
          <View className='local-gallery-page__search' style={getRuntimeEnv() === 'weapp' ? { marginRight: `${getPageChrome().rightInset}px` } : undefined}>
            <Image className='local-gallery-page__search-icon' mode='aspectFit' src={searchIcon} />
            <Input
              aria-label='搜索图纸'
              placeholder='搜索图纸'
              value={query}
              onInput={(event) => setQuery(event.detail.value)}
            />
          </View>

          <V14SizeRange
            options={SIZE_RANGE_OPTIONS}
            minIndex={minSizeIndex}
            maxIndex={maxSizeIndex}
            onChange={(nextMin, nextMax) => {
              setMinSizeIndex(nextMin)
              setMaxSizeIndex(nextMax)
            }}
          />

          <View className='local-gallery-page__grid-shell'>
            {visibleEntries.length === 0 ? (
              <View className='local-gallery-page__empty'>
                <Text>{entries.length ? '没有符合当前尺寸的作品' : '还没有本地作品，请先在创作页保存'}</Text>
              </View>
            ) : (
              <View className='local-gallery-page__grid'>
                {visibleEntries.map((entry) => (
                  <View
                    className='local-gallery-card'
                    key={entry.id}
                    hoverClass='local-gallery-card--hover'
                  >
                    <View className='local-gallery-card__open' onClick={() => void continueEditing(entry)}>
                      <View className='local-gallery-card__preview'>
                        <PatternThumb colorSummary={entry.colorSummary} pixelMatrix={entry.pixelMatrix} />
                      </View>
                      <View className='local-gallery-card__title-row'>
                        <Text className='local-gallery-card__title'>{entry.title}</Text>
                        <Text>{entry.gridSize.width}×{entry.gridSize.height}</Text>
                      </View>
                      <Text className='local-gallery-card__time'>◷ {new Date(entry.createdAt).toLocaleString()}</Text>
                    </View>
                    <View
                      className='local-gallery-card__manage'
                      onClick={() => openEntry(entry)}
                    ><Text>管理</Text></View>
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {selectedEntry ? (
        <View className='local-gallery-sheet'>
          <View className='local-gallery-sheet__mask' onClick={() => setSelectedId('')} />
          <View className='local-gallery-sheet__panel'>
            <View className='local-gallery-sheet__top-actions'>
              <Image className='local-gallery-sheet__action-icon' mode='aspectFit' src={deleteIcon} onClick={() => void confirmDelete(selectedEntry)} />
              <Image className='local-gallery-sheet__action-icon' mode='aspectFit' src={shareIcon} onClick={() => void shareEntry(selectedEntry)} />
            </View>
            <View className='local-gallery-sheet__preview'>
              <PatternThumb colorSummary={selectedEntry.colorSummary} pixelMatrix={selectedEntry.pixelMatrix} />
            </View>
            <View className='local-gallery-sheet__title-row'>
              {isRenaming ? (
                <Input
                  maxlength={40}
                  value={editingTitle}
                  onInput={(event) => setEditingTitle(event.detail.value)}
                />
              ) : (
                <Text>{selectedEntry.title}</Text>
              )}
              <Image
                className='local-gallery-sheet__edit-icon'
                mode='aspectFit'
                src={editIcon}
                onClick={() => {
                  if (isRenaming && editingTitle.trim()) {
                    renameEntry(selectedEntry.id, editingTitle)
                  }
                  setIsRenaming(!isRenaming)
                }}
              />
            </View>
            <Text className='local-gallery-sheet__label'>配色方案</Text>
            <Text className='local-gallery-sheet__preset'>{selectedEntry.palettePreset || '默认'}</Text>
            <Text className='local-gallery-sheet__label'>颜色套餐（颜色数量）</Text>
            <ScrollView className='local-gallery-sheet__colors' scrollX>
              {selectedEntry.colorSummary.map((color) => (
                <View key={color.code}>
                  <View style={{ backgroundColor: color.hex }} />
                  <Text>{color.code}（{color.count}）</Text>
                </View>
              ))}
            </ScrollView>
            <View
              className='local-gallery-sheet__enter'
              onClick={() => void continueEditing(selectedEntry)}
            >
              <Text>进入拼豆</Text>
            </View>
          </View>
        </View>
      ) : null}

      {shareToken ? (
        <View className='local-share-token'>
          <View className='local-share-token__mask' onClick={() => setShareToken('')} />
          <View className='local-share-token__panel'>
            <Text className='local-share-token__title'>分享口令已生成</Text>
            <Text className='local-share-token__hint'>好友复制口令后，可在“我的 → 识别分享口令”中导入图纸。</Text>
            <Input aria-label='生成的分享口令' value={shareToken} onInput={() => undefined} />
            <View className='local-share-token__actions'>
              <View onClick={() => setShareToken('')}><Text>关闭</Text></View>
              <View onClick={() => void Taro.setClipboardData({ data: shareToken }).then(() => Taro.showToast({ title: '口令已复制', icon: 'success' })).catch(() => undefined)}><Text>复制口令</Text></View>
            </View>
          </View>
        </View>
      ) : null}

      <AppTabBar current='localGallery' />
    </View>
  )
}
