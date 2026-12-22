import { useEffect, useMemo, useRef, useState } from 'react'
import Taro, { useDidShow } from '@tarojs/taro'
import { Image, Input, Picker, ScrollView, Text, View } from '@tarojs/components'
import { PageHeader } from '@/components/page-header'
import emptyIcon from '@/assets/v14/materials/empty.png'
import latestActiveIcon from '@/assets/v14/materials/latest-active.png'
import latestIcon from '@/assets/v14/materials/latest.png'
import recommendActiveIcon from '@/assets/v14/materials/recommend-active.png'
import recommendIcon from '@/assets/v14/materials/recommend.png'
import {
  V14SizeRange,
  type V14SizeRangeOption
} from '@/components/v14-size-range'
import {
  MATERIAL_CATEGORY_OPTIONS,
  buildMaterialPatternImport,
  decodeMaterialPaletteIndices,
  getMaterialDisplayTitle,
  getMaterialSourceLabel
} from '@/features/material-library/model'
import {
  BOARD_SIZE_OPTIONS,
  getBoardSize,
  getPresetColors
} from '@/features/pixel-editor/model'
import { normalizeMaterialSearchQuery } from '@/features/material-library/search-history'
import {
  clearMaterialGalleryCache,
  getCachedMaterialGallery,
  getMaterialThumbnailSrc,
  MATERIAL_GALLERY_PAGE_SIZE,
  prefetchMaterialGallery,
  prefetchMaterialThumbnails,
  getMaterialGalleryWork,
  listMaterialGallery
} from '@/services/material-library-service'
import {
  applyMaterialPatternImport,
  savePendingMaterialImport
} from '@/services/material-pattern-import'
import { useHistoryStore } from '@/store/history-store'
import { usePatternStore } from '@/store/pattern-store'
import type { MaterialGalleryWork } from '@/types/material-library'
import { resolveWeappUploadablePath } from '@/utils/weapp-upload'
import '@/pages/materials/index.scss'

const SIZE_RANGE_OPTIONS: V14SizeRangeOption[] = [
  { label: '0×0', value: 0 },
  { label: '32×32', value: 32 },
  { label: '52×52', value: 52 },
  { label: '78×78', value: 78 },
  { label: '104×104', value: 104 },
  { label: '不限', value: Number.POSITIVE_INFINITY }
]

const PAGE_SIZE = MATERIAL_GALLERY_PAGE_SIZE

function initialBoardId() {
  const current = usePatternStore.getState().boardSize
  return BOARD_SIZE_OPTIONS.find(
    (item) => item.width === current.width && item.height === current.height
  )?.id ?? BOARD_SIZE_OPTIONS[0].id
}

function previewCells(work: MaterialGalleryWork) {
  try {
    const matrix = decodeMaterialPaletteIndices(work)
    const maxDimension = Math.max(work.width, work.height)
    const step = Math.max(1, Math.ceil(maxDimension / 18))
    const sampledRows = matrix
      .filter((_, y) => y % step === 0)
    return {
      columns: sampledRows[0]?.filter((_, x) => x % step === 0).length || 1,
      cells: sampledRows.flatMap((row, y) =>
        row.filter((_, x) => x % step === 0).map((paletteIndex, x) => ({
          key: `${x}:${y}`,
          color: paletteIndex === null ? 'transparent' : work.palette[paletteIndex]
        }))
      )
    }
  } catch {
    return { columns: 1, cells: [] }
  }
}

export function MaterialLibrary({ onClose, onImported }: { onClose?: () => void; onImported?: () => void } = {}) {
  const [cardsReady, setCardsReady] = useState(false)
  useEffect(() => {
    let active = true
    Taro.nextTick(() => { if (active) setCardsReady(true) })
    return () => { active = false }
  }, [])
  const [initialCache] = useState(() => getCachedMaterialGallery({ page: 1, perPage: PAGE_SIZE }))
  const [works, setWorks] = useState<MaterialGalleryWork[]>(initialCache?.works ?? [])
  const [total, setTotal] = useState(initialCache?.total ?? 0)
  const [hasMore, setHasMore] = useState(initialCache?.hasMore ?? false)
  const [page, setPage] = useState(1)
  const [queryInput, setQueryInput] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [boardId, setBoardId] = useState(initialBoardId)
  const [feed, setFeed] = useState<'recommended' | 'latest'>('recommended')
  const [minSizeIndex, setMinSizeIndex] = useState(0)
  const [maxSizeIndex, setMaxSizeIndex] = useState(SIZE_RANGE_OPTIONS.length - 1)
  const [isLoading, setIsLoading] = useState(!initialCache)
  const [errorMessage, setErrorMessage] = useState('')
  const [workingId, setWorkingId] = useState<number | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const didShowRef = useRef(false)
  const refreshRequestedRef = useRef(false)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
  }, [])

  const selectedBoard = getBoardSize(boardId)

  useEffect(() => {
    let active = true
    setErrorMessage('')
    const filters = {
      page,
      perPage: PAGE_SIZE,
      query,
      category,
      sizeRange: {
        min: SIZE_RANGE_OPTIONS[minSizeIndex].value,
        max: Number.isFinite(SIZE_RANGE_OPTIONS[maxSizeIndex].value)
          ? SIZE_RANGE_OPTIONS[maxSizeIndex].value
          : undefined
      }
    }
    const cached = getCachedMaterialGallery(filters)
    setIsLoading(!cached)
    if (cached) {
      setWorks(cached.works)
      setTotal(cached.total)
      setHasMore(cached.hasMore)
    }
    const forceRefresh = refreshRequestedRef.current
    refreshRequestedRef.current = false
    void listMaterialGallery(filters, { forceRefresh }).then(
      (response) => {
        if (!active) return
        setWorks(response.works)
        setTotal(response.total)
        setHasMore(response.hasMore)
        setIsLoading(false)
        prefetchMaterialThumbnails(response.works)
        if (response.delivery === 'remote' && response.hasMore) {
          void prefetchMaterialGallery({ ...filters, page: page + 1 })
        }
      },
      (error) => {
        if (!active) return
        if (!cached) {
          setWorks([])
          setTotal(0)
          setHasMore(false)
          setErrorMessage(error instanceof Error ? error.message : '素材库加载失败')
        }
        setIsLoading(false)
      }
    )
    return () => {
      active = false
    }
  }, [category, maxSizeIndex, minSizeIndex, page, query, reloadToken])

  useDidShow(() => {
    if (!didShowRef.current) {
      didShowRef.current = true
      return
    }
    refreshRequestedRef.current = true
    setReloadToken((value) => value + 1)
  })

  function commitSearch(value = queryInput) {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    searchTimerRef.current = null
    const normalized = normalizeMaterialSearchQuery(value)
    setPage(1)
    setQuery(normalized)
  }

  function handleSearchInput(value: string) {
    setQueryInput(value)
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    if (!value.trim()) {
      commitSearch(value)
      return
    }
    searchTimerRef.current = setTimeout(() => commitSearch(value), 300)
  }

  const visibleWorks = useMemo(() => {
    return feed === 'latest' ? [...works].sort((left, right) => right.id - left.id) : works
  }, [feed, works])

  async function prepareMaterial(workId: number) {
    const response = await getMaterialGalleryWork(workId)
    let state = usePatternStore.getState()
    if (!state.fullPaletteList.length) {
      await state.loadPalette()
      state = usePatternStore.getState()
    }
    if (response.work.imageUrl) {
      const sourcePath = await resolveWeappUploadablePath(
        response.work.imageUrl,
        `material_${response.work.id}.${response.work.original?.format || 'png'}`
      )
      state.setBoardSize(selectedBoard)
      state.setLedSize(Math.max(selectedBoard.width, selectedBoard.height))
      const generated = await usePatternStore.getState().generateFromFile(sourcePath, {
        fileName: response.work.title,
        gridWidth: selectedBoard.width,
        gridHeight: selectedBoard.height,
        palettePreset: state.palettePreset
      })
      return {
        work: response.work,
        payload: {
          version: 1 as const,
          kind: 'material-library' as const,
          importId: `material-${response.work.source}-${response.work.id}-${Date.now()}`,
          createdAt: new Date().toISOString(),
          title: response.work.title,
          material: {
            id: response.work.id,
            source: response.work.source,
            category: response.work.category,
            tags: [...response.work.tags],
            originalSize: {
              width: response.work.width,
              height: response.work.height
            }
          },
          boardSize: { ...generated.grid_size },
          palettePreset: generated.palette_preset,
          pixelMatrix: generated.pixel_matrix,
          colorSummary: generated.color_summary,
          totalBeads: generated.total_beads,
          colorMapping: []
        }
      }
    }
    const targetColors = getPresetColors(
      state.fullPaletteList,
      state.presets,
      state.palettePreset
    )
    return {
      work: response.work,
      payload: buildMaterialPatternImport(response.work, {
        boardSize: selectedBoard,
        colors: targetColors,
        palettePreset: state.palettePreset
      })
    }
  }

  async function applyMaterial(workId: number) {
    if (workingId !== null) return
    setWorkingId(workId)
    Taro.showLoading({ title: '正在适配钉板...' })
    try {
      const { payload, work } = await prepareMaterial(workId)
      const patternState = usePatternStore.getState()
      if (patternState.totalBeads > 0) {
        const backupSaved = useHistoryStore.getState().addEntry({
          id: `before-material-${Date.now()}`,
          title: `套用「${work.title}」前的作品`,
          createdAt: new Date().toISOString(),
          sourceLabel: '素材套用前自动备份',
          gridSize: { ...patternState.gridSize },
          totalBeads: patternState.totalBeads,
          palettePreset: patternState.palettePreset,
          pixelMatrix: patternState.pixelMatrix.map((row) => [...row]),
          colorSummary: patternState.colorSummary.map((item) => ({ ...item }))
        })
        if (!backupSaved) throw new Error('当前作品无法自动备份，请先释放应用存储空间后重试')
      }
      if (onImported) {
        applyMaterialPatternImport(payload)
        onImported()
      } else if (Taro.getCurrentPages().length > 1) {
        applyMaterialPatternImport(payload)
        await Taro.navigateBack()
      } else {
        savePendingMaterialImport(payload)
        applyMaterialPatternImport(payload)
        await Taro.redirectTo({ url: '/pages/home/index?materialImport=1' })
      }
    } catch (error) {
      Taro.showToast({
        title: error instanceof Error ? error.message : '素材套用失败',
        icon: 'none'
      })
    } finally {
      Taro.hideLoading()
      setWorkingId(null)
    }
  }

  async function saveMaterial(workId: number) {
    if (workingId !== null) return
    setWorkingId(workId)
    try {
      const { payload, work } = await prepareMaterial(workId)
      const saved = useHistoryStore.getState().addEntry({
        id: `material-${work.source}-${work.id}-${payload.boardSize.width}x${payload.boardSize.height}`,
        title: payload.title,
        createdAt: new Date().toISOString(),
        sourceLabel: `素材收藏 · ${getMaterialSourceLabel(work.source)}`,
        gridSize: { ...payload.boardSize },
        totalBeads: payload.totalBeads,
        palettePreset: payload.palettePreset,
        pixelMatrix: payload.pixelMatrix.map((row) => [...row]),
        colorSummary: payload.colorSummary.map((item) => ({ ...item }))
      })
      Taro.showToast({
        title: saved ? '已收藏到本地图册' : '收藏失败，请检查存储空间',
        icon: saved ? 'success' : 'none'
      })
    } finally {
      setWorkingId(null)
    }
  }

  return (
    <View className='materials-weapp-page'>
      <ScrollView className='materials-weapp-page__scroll' scrollY>
        <View className='materials-weapp-page__content'>
          <PageHeader onBack={onClose ?? (() => void Taro.navigateBack())} title={
          <View className='materials-weapp-page__tabs'>
            <View className={feed === 'recommended' ? 'is-active' : ''} onClick={() => setFeed('recommended')}>
              <Image mode='aspectFit' src={feed === 'recommended' ? recommendActiveIcon : recommendIcon} />
              <Text>推荐</Text>
            </View>
            <View className={feed === 'latest' ? 'is-active' : ''} onClick={() => setFeed('latest')}>
              <Image mode='aspectFit' src={feed === 'latest' ? latestActiveIcon : latestIcon} />
              <Text>最近</Text>
            </View>
          </View>
          } />

          <View className='materials-weapp-page__search-row'>
            <View className='materials-weapp-page__search'>
              <Input
                placeholder={isLoading ? '素材加载中…' : `总共${total}张素材点击搜索`}
                placeholderStyle='color: #9a8d7b; font-size: 22rpx;'
                value={queryInput}
                onInput={(event) => handleSearchInput(event.detail.value)}
                onConfirm={() => commitSearch()}
              />
            </View>
            <Picker
              className='materials-weapp-page__category'
              mode='selector'
              range={['全部分类', ...MATERIAL_CATEGORY_OPTIONS]}
              value={Math.max(0, MATERIAL_CATEGORY_OPTIONS.indexOf(category) + 1)}
              onChange={(event) => {
                setCategory(MATERIAL_CATEGORY_OPTIONS[Number(event.detail.value) - 1] || '')
                commitSearch()
              }}
            >
              <View className='materials-weapp-picker'><Text>{category || '全部分类'}</Text><Text>⌄</Text></View>
            </Picker>
          </View>

          <V14SizeRange
            options={SIZE_RANGE_OPTIONS}
            minIndex={minSizeIndex}
            maxIndex={maxSizeIndex}
            onChange={(nextMin, nextMax) => {
              setMinSizeIndex(nextMin)
              setMaxSizeIndex(nextMax)
              setPage(1)
              const maxValue = SIZE_RANGE_OPTIONS[nextMax].value
              if (Number.isFinite(maxValue)) {
                const option = BOARD_SIZE_OPTIONS.find(
                  (item) => Math.max(item.width, item.height) === maxValue
                )
                if (option) setBoardId(option.id)
              }
            }}
          />

          {isLoading || !cardsReady ? (
            <View className='materials-weapp-page__skeleton' aria-label='正在加载素材'>
              {Array.from({ length: 9 }, (_, index) => (
                <View className='materials-weapp-placeholder' key={index}><View /><View /></View>
              ))}
            </View>
          ) : errorMessage ? (
            <View className='materials-weapp-page__state'>
              <Text>{errorMessage}</Text>
              <Text className='materials-weapp-page__retry' onClick={() => {
                clearMaterialGalleryCache()
                setReloadToken((value) => value + 1)
              }}>重试</Text>
            </View>
          ) : visibleWorks.length === 0 ? (
            <View className='materials-weapp-page__empty'>
              <Image mode='aspectFit' src={emptyIcon} />
              <Text>没有符合条件的素材</Text>
            </View>
          ) : (
            <View className='materials-weapp-page__grid'>
              {visibleWorks.map((work) => (
                <View
                  className='materials-weapp-card'
                  key={`${work.source}:${work.id}`}
                  onClick={() => void applyMaterial(work.id)}
                >
                  <View className='materials-weapp-card__preview'>
                    {work.imageUrl ? (
                      <Image mode='aspectFit' src={getMaterialThumbnailSrc(work.imageUrl)} />
                    ) : (() => {
                      const preview = previewCells(work)
                      return (
                        <View
                          className='materials-weapp-card__pixel-grid'
                          style={{ gridTemplateColumns: `repeat(${preview.columns}, minmax(0, 1fr))` }}
                        >
                          {preview.cells.map((cell) => (
                            <View key={cell.key} style={{ backgroundColor: cell.color }} />
                          ))}
                        </View>
                      )
                    })()}
                  </View>
                  <View className='materials-weapp-card__title-row'>
                    <Text>{getMaterialDisplayTitle(work)}</Text>
                    <Text>{work.width}×{work.height}</Text>
                  </View>
                  <Text className='materials-weapp-card__meta'>{work.imageUrl ? `${work.original?.categoryName || work.category} · ${work.original?.uploadTime.slice(0, 10) || ''}` : `${work.palette.length} 色 · ${work.category || '其他'}`}</Text>
                  <View className='materials-weapp-card__actions'>
                    <Text onClick={(event) => {
                      event.stopPropagation()
                      void saveMaterial(work.id)
                    }}>收藏</Text>
                    <Text onClick={(event) => {
                      event.stopPropagation()
                      void applyMaterial(work.id)
                    }}>
                      {workingId === work.id ? '处理中' : '编辑'}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          <View className='materials-weapp-pagination'>
            <View className={`materials-weapp-pagination__previous ${page <= 1 || isLoading ? 'is-disabled' : ''}`} onClick={() => {
              if (page > 1 && !isLoading) setPage((value) => Math.max(1, value - 1))
            }}><Text>上一页</Text></View>
            <Text>{total ? page : 0}/{Math.ceil(total / PAGE_SIZE)}</Text>
            <View className={`materials-weapp-pagination__next ${!hasMore || isLoading ? 'is-disabled' : ''}`} onClick={() => {
              if (hasMore && !isLoading) setPage((value) => value + 1)
            }}><Text>下一页</Text></View>
          </View>
        </View>
      </ScrollView>
    </View>
  )
}
