import { inStore } from '@/services/pixdol'
import '@/components/studio/theme.h5.scss'
import Taro, { useDidShow } from '@tarojs/taro'
import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import backIcon from '@/assets/v14/materials/back.png'
import emptyIcon from '@/assets/v14/materials/empty.png'
import latestActiveIcon from '@/assets/v14/materials/latest-active.png'
import latestIcon from '@/assets/v14/materials/latest.png'
import recommendActiveIcon from '@/assets/v14/materials/recommend-active.png'
import recommendIcon from '@/assets/v14/materials/recommend.png'
import rangeMaxIcon from '@/assets/v14/materials/range-max.png'
import rangeMinIcon from '@/assets/v14/materials/range-min.png'
import searchIcon from '@/assets/v14/materials/search-action.png'
import {
  MATERIAL_CATEGORY_OPTIONS,
  buildMaterialPatternImport,
  decodeMaterialPaletteIndices,
  getMaterialDisplayTitle,
  getMaterialSourceLabel
} from '@/features/material-library/model'
import {
  normalizeMaterialSearchQuery,
  recordMaterialSearch
} from '@/features/material-library/search-history'
import {
  BOARD_SIZE_OPTIONS,
  getPresetColors,
  getBoardSize
} from '@/features/pixel-editor/model'
import {
  clearMaterialGalleryCache,
  getMaterialGalleryWork,
  listMaterialGallery
} from '@/services/material-library-service'
import {
  applyMaterialPatternImport,
  savePendingMaterialImport
} from '@/services/material-pattern-import'
import { usePatternStore } from '@/store/pattern-store'
import { useHistoryStore } from '@/store/history-store'
import type { MaterialGalleryWork } from '@/types/material-library'
import { readPersistedState, writePersistedState } from '@/utils/persistence'
import './index.h5.scss'

const PAGE_SIZE = 20
const SEARCH_HISTORY_STORAGE_KEY = 'pixeldoodle:material-search-history-v1'
const SIZE_RANGE_OPTIONS = [
  { label: '0×0', value: 0 },
  { label: '32×32', value: 32 },
  { label: '52×52', value: 52 },
  { label: '78×78', value: 78 },
  { label: '104×104', value: 104 },
  { label: '不限', value: Number.POSITIVE_INFINITY }
] as const

function MaterialsH5SizeRange({
  minIndex,
  maxIndex,
  onChange
}: {
  minIndex: number
  maxIndex: number
  onChange: (minIndex: number, maxIndex: number) => void
}) {
  const denominator = SIZE_RANGE_OPTIONS.length - 1
  const minPercent = (minIndex / denominator) * 100
  const maxPercent = (maxIndex / denominator) * 100

  function selectIndex(index: number) {
    if (Math.abs(index - minIndex) <= Math.abs(index - maxIndex)) {
      onChange(Math.min(index, maxIndex), maxIndex)
      return
    }
    onChange(minIndex, Math.max(index, minIndex))
  }

  return (
    <div className='materials-v14-range' aria-label='按图纸尺寸筛选'>
      <div className='materials-v14-range__track'>
        <span className='materials-v14-range__selection' style={{ left: `${minPercent}%`, width: `${maxPercent - minPercent}%` }} />
        {SIZE_RANGE_OPTIONS.map((option, index) => (
          <button key={option.label} style={{ left: `${(index / denominator) * 100}%` }} type='button' onClick={() => selectIndex(index)}>{option.label}</button>
        ))}
        <img className='materials-v14-range__thumb is-max' src={rangeMaxIcon} alt='' style={{ left: `${maxPercent}%` }} />
        <img className='materials-v14-range__thumb is-min' src={rangeMinIcon} alt='' style={{ left: `${minPercent}%` }} />
      </div>
    </div>
  )
}

async function returnToCreation(url = '/pages/home/index') {
  if (Taro.getCurrentPages().length > 1) {
    await Taro.navigateBack()
    return
  }
  await Taro.redirectTo({ url })
}

interface MaterialPreviewCanvasProps {
  work: MaterialGalleryWork
}

const MaterialPreviewCanvas = memo(function MaterialPreviewCanvas({
  work
}: MaterialPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (work.imageUrl) {
      return
    }
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      return
    }

    canvas.width = work.width
    canvas.height = work.height
    context.clearRect(0, 0, work.width, work.height)
    context.imageSmoothingEnabled = false

    try {
      const matrix = decodeMaterialPaletteIndices(work)
      for (let y = 0; y < matrix.length; y += 1) {
        const row = matrix[y]
        for (let x = 0; x < row.length; x += 1) {
          const paletteIndex = row[x]
          if (paletteIndex === null) {
            continue
          }
          context.fillStyle = work.palette[paletteIndex]
          context.fillRect(x, y, 1, 1)
        }
      }
    } catch {
      context.fillStyle = '#CBD5E1'
      context.fillRect(0, 0, work.width, work.height)
    }
  }, [work])

  if (work.imageUrl) {
    return <img className='material-card__source-image' src={work.imageUrl} alt={`${work.title} 原始素材`} />
  }

  return (
    <canvas
      ref={canvasRef}
      className='material-card__canvas'
      style={
        work.width >= work.height
          ? { width: '92%', height: 'auto' }
          : { width: 'auto', height: '92%' }
      }
      role='img'
      aria-label={`${work.title} 拼豆图纸预览`}
    />
  )
})

function initialBoardId() {
  const current = usePatternStore.getState().boardSize
  return (
    BOARD_SIZE_OPTIONS.find(
      (item) => item.width === current.width && item.height === current.height
    )?.id ?? BOARD_SIZE_OPTIONS[0].id
  )
}

export default function MaterialsPageH5() {
  const [works, setWorks] = useState<MaterialGalleryWork[]>([])
  const [total, setTotal] = useState(0)
  const [delivery, setDelivery] = useState<'remote' | 'offline'>('offline')
  const [archiveTotal, setArchiveTotal] = useState(0)
  const [bundledTotal, setBundledTotal] = useState(0)
  const [fallbackReason, setFallbackReason] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [page, setPage] = useState(1)
  const [queryInput, setQueryInput] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [boardId, setBoardId] = useState(initialBoardId)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [applyingId, setApplyingId] = useState<number | null>(null)
  const [savingId, setSavingId] = useState<number | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const didShowRef = useRef(false)
  const [feed, setFeed] = useState<'recommended' | 'latest'>('recommended')
  const [minSizeIndex, setMinSizeIndex] = useState(0)
  const [maxSizeIndex, setMaxSizeIndex] = useState(SIZE_RANGE_OPTIONS.length - 1)
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    readPersistedState<string[]>(SEARCH_HISTORY_STORAGE_KEY, [])
  )
  const [nativeSize, setNativeSize] = useState(false)
  const selectedBoard = getBoardSize(boardId)
  const visibleWorks = useMemo(() => {
    return feed === 'latest'
      ? [...works].sort((left, right) => right.id - left.id)
      : works
  }, [feed, works])

  useEffect(() => {
    let active = true
    setIsLoading(true)
    setErrorMessage('')

    void listMaterialGallery({
      page,
      perPage: PAGE_SIZE,
      query,
      category,
      boardSize: nativeSize ? selectedBoard : undefined,
      sizeRange: nativeSize ? undefined : {
        min: SIZE_RANGE_OPTIONS[minSizeIndex].value,
        max: Number.isFinite(SIZE_RANGE_OPTIONS[maxSizeIndex].value)
          ? SIZE_RANGE_OPTIONS[maxSizeIndex].value
          : undefined
      }
    }).then(
      (response) => {
        if (!active) return
        setWorks(response.works)
        setTotal(response.total)
        setHasMore(response.hasMore)
        setDelivery(response.delivery ?? 'remote')
        setArchiveTotal(response.archiveTotal ?? 0)
        setBundledTotal(response.bundledTotal ?? 0)
        setFallbackReason(response.fallbackReason ?? '')
        setIsLoading(false)
      },
      (error) => {
        if (!active) return
        setWorks([])
        setTotal(0)
        setHasMore(false)
        setErrorMessage(error instanceof Error ? error.message : '素材库加载失败')
        setIsLoading(false)
      }
    )

    return () => {
      active = false
    }
  }, [category, maxSizeIndex, minSizeIndex, page, query, reloadToken, boardId, nativeSize])

  useDidShow(() => {
    if (!didShowRef.current) {
      didShowRef.current = true
      return
    }
    clearMaterialGalleryCache()
    setReloadToken((value) => value + 1)
  })

  function commitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalizedQuery = normalizeMaterialSearchQuery(queryInput)
    const nextHistory = recordMaterialSearch(searchHistory, normalizedQuery)
    setQueryInput(normalizedQuery)
    setSearchHistory(nextHistory)
    writePersistedState(SEARCH_HISTORY_STORAGE_KEY, nextHistory)
    setPage(1)
    setQuery(normalizedQuery)
    if (normalizedQuery === query && page === 1) {
      setReloadToken((value) => value + 1)
    }
  }

  function selectSearchHistory(value: string) {
    setQueryInput(value)
    setQuery(value)
    setPage(1)
    const nextHistory = recordMaterialSearch(searchHistory, value)
    setSearchHistory(nextHistory)
    writePersistedState(SEARCH_HISTORY_STORAGE_KEY, nextHistory)
  }

  function clearSearchHistory() {
    setSearchHistory([])
    writePersistedState(SEARCH_HISTORY_STORAGE_KEY, [])
  }

  async function prepareMaterial(workId: number) {
    const response = await getMaterialGalleryWork(workId)
    let patternState = usePatternStore.getState()
    if (patternState.fullPaletteList.length === 0) {
      await patternState.loadPalette()
      patternState = usePatternStore.getState()
    }
    if (response.work.imageUrl) {
      patternState.setBoardSize(selectedBoard)
      patternState.setLedSize(Math.max(selectedBoard.width, selectedBoard.height))
      const generated = await usePatternStore.getState().generateFromFile(
        response.work.imageUrl,
        {
          fileName: response.work.title,
          gridWidth: selectedBoard.width,
          gridHeight: selectedBoard.height,
          palettePreset: patternState.palettePreset
        }
      )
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
            originalSize: { width: response.work.width, height: response.work.height }
          },
          boardSize: { ...generated.grid_size },
          palettePreset: generated.palette_preset,
          pixelMatrix: generated.pixel_matrix,
          colorSummary: generated.color_summary,
          totalBeads: generated.total_beads,
          colorMapping: []
        },
        patternState: usePatternStore.getState()
      }
    }
    const targetColors = getPresetColors(
      patternState.fullPaletteList,
      patternState.presets,
      patternState.palettePreset
    )
    return {
      work: response.work,
      payload: buildMaterialPatternImport(response.work, {
        boardSize: selectedBoard,
        colors: targetColors,
        palettePreset: patternState.palettePreset
      }),
      patternState
    }
  }

  async function applyMaterial(workId: number) {
    if (applyingId !== null) {
      return
    }

    setApplyingId(workId)
    Taro.showLoading({ title: '正在适配钉板...' })
    try {
      const { payload, patternState, work } = await prepareMaterial(workId)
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
        if (!backupSaved) {
          throw new Error('当前作品无法自动备份，请先释放应用存储空间后重试')
        }
      }
      if (Taro.getCurrentPages().length > 1) {
        applyMaterialPatternImport(payload)
        await Taro.navigateBack()
      } else {
        savePendingMaterialImport(payload)
        applyMaterialPatternImport(payload)
        await Taro.redirectTo({
          url: '/pages/home/index?materialImport=1'
        })
      }
    } catch (error) {
      Taro.showToast({
        title: error instanceof Error ? error.message : '素材套用失败',
        icon: 'none',
        duration: 2600
      })
    } finally {
      Taro.hideLoading()
      setApplyingId(null)
    }
  }

  async function saveMaterialToLocalGallery(workId: number) {
    if (savingId !== null || applyingId !== null) return
    setSavingId(workId)
    Taro.showLoading({ title: '正在收藏素材...' })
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
      if (!saved) throw new Error('本地图册保存失败，请检查应用存储空间')
      Taro.showToast({ title: '已收藏到本地图册', icon: 'success' })
    } catch (error) {
      Taro.showToast({
        title: error instanceof Error ? error.message : '素材收藏失败',
        icon: 'none',
        duration: 2600
      })
    } finally {
      Taro.hideLoading()
      setSavingId(null)
    }
  }

  return (
    <main className='materials-page'>
      <div className='materials-page__shell'>
        <header className='materials-hero'>
          <button className='materials-hero__round' type='button' onClick={() => void returnToCreation()}>
            <img src={backIcon} alt='返回创作' />
          </button>
          <h1>云素材</h1>
          <button className='materials-hero__round' type='button' onClick={() => setQuery(normalizeMaterialSearchQuery(queryInput))}>
            <img src={searchIcon} alt='搜索素材' />
          </button>
        </header>

        <div className='materials-v14-tabs'>
          <button className={feed === 'recommended' ? 'is-active' : ''} type='button' onClick={() => setFeed('recommended')}>
            <img src={feed === 'recommended' ? recommendActiveIcon : recommendIcon} alt='' />推荐
          </button>
          <button className={feed === 'latest' ? 'is-active' : ''} type='button' onClick={() => setFeed('latest')}>
            <img src={feed === 'latest' ? latestActiveIcon : latestIcon} alt='' />最近
          </button>
        </div>

        {inStore && <div className="pd-size">
          <label className="bear-size-field">目标钉板
            <select aria-label="目标钉板" className="pd-size-select" value={boardId}
              onChange={e=>{setBoardId(e.target.value);setPage(1)}}>
              {BOARD_SIZE_OPTIONS.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <label className="bear-size-field"><input type="checkbox" checked={nativeSize} onChange={e=>{setNativeSize(e.target.checked);setPage(1)}}/> 仅显示原尺寸适配</label>
        </div>}
        {!nativeSize && <MaterialsH5SizeRange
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
        />}

        <form className='materials-filters' onSubmit={commitSearch}>
          <label className='materials-field materials-field--search'>
            <span>关键词</span>
            <input
              className='materials-field__control'
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder='搜索标题、分类或标签，如：皮卡丘'
              type='search'
            />
          </label>
          <label className='materials-field'>
            <span>分类</span>
            <select
              className='materials-field__control'
              value={category}
              onChange={(event) => {
                setCategory(event.target.value)
                setPage(1)
              }}
            >
              <option value=''>全部分类</option>
              {MATERIAL_CATEGORY_OPTIONS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <button className='materials-filters__submit' type='submit'>搜索素材</button>
        </form>

        <div className='materials-history' hidden={inStore && !searchHistory.length} aria-label='素材搜索历史'>
          <div>
            <strong>搜索历史</strong>
            <small>素材可收藏到本地图册，断网后继续编辑。</small>
          </div>
          <div className='materials-history__chips'>
            {searchHistory.length ? searchHistory.slice(0, 8).map((item) => (
              <button key={item} type='button' onClick={() => selectSearchHistory(item)}>{item}</button>
            )) : <span>还没有搜索记录</span>}
          </div>
          {searchHistory.length ? <button type='button' onClick={clearSearchHistory}>清空</button> : null}
        </div>

        <div className='materials-summary' aria-live='polite'>
          <span>{isLoading ? '正在读取素材库…' : `找到 ${total.toLocaleString()} 张可适配图纸`}</span>
          <span title={fallbackReason || undefined}>
            {delivery === 'offline'
              ? `${fallbackReason ? '在线库不可用，已切换 · ' : ''}内置 ${bundledTotal.toLocaleString()} 张 · 母库 ${archiveTotal.toLocaleString()} 张`
              : '在线素材库'}
            {' · '}第 {page} 页
          </span>
        </div>

        {isLoading ? (
          <div className='materials-state'>正在加载并绘制拼豆图纸…</div>
        ) : errorMessage ? (
          <div className='materials-state materials-state--error'>
            <strong>素材库暂时无法加载</strong>
            <span>{errorMessage}</span>
            <button type='button' onClick={() => {
              clearMaterialGalleryCache()
              setReloadToken((value) => value + 1)
            }}>重试</button>
          </div>
        ) : visibleWorks.length === 0 ? (
          <div className='materials-state materials-state--empty'>
            <img src={emptyIcon} alt='' />
            <span>没有符合当前条件的图纸</span>
          </div>
        ) : (
          <section className='materials-grid' aria-label='拼豆素材结果'>
            {visibleWorks.map((work) => (
            <article
              className='material-card'
              key={`${work.source}:${work.id}`}
              onClick={() => void applyMaterial(work.id)}
            >
                <div className='material-card__preview'>
                  <MaterialPreviewCanvas work={work} />
                </div>
                <div className='material-card__body'>
                  <h2 title={getMaterialDisplayTitle(work)}>{getMaterialDisplayTitle(work)}</h2>
                  <div className='material-card__meta'>
                    <span>{work.width} × {work.height}</span>
                    <span>{work.imageUrl ? work.original?.uploadTime.slice(0, 10) : `${work.palette.length} 色`}</span>
                  </div>
                  <div className='material-card__badges'>
                    <span className='material-card__category'>{work.category}</span>
                    {work.tags
                      .filter((tag) => tag !== work.category)
                      .slice(0, 2)
                      .map((tag) => (
                        <span className='material-card__tag' key={tag}>{tag}</span>
                      ))}
                  </div>
                  <button
                    className='material-card__apply'
                    type='button'
                    disabled={applyingId !== null}
                    onClick={(event) => {
                      event.stopPropagation()
                      void applyMaterial(work.id)
                    }}
                  >
                    {applyingId === work.id
                      ? '正在套用…'
                      : `套用到 ${selectedBoard.label} 并编辑`}
                  </button>
                  <button
                    className='material-card__save'
                    type='button'
                    disabled={savingId !== null || applyingId !== null}
                    onClick={(event) => {
                      event.stopPropagation()
                      void saveMaterialToLocalGallery(work.id)
                    }}
                  >
                    {savingId === work.id ? '正在收藏…' : '收藏到本地图册'}
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}

        <nav className='materials-pagination' aria-label='素材分页'>
          <button
            type='button'
            disabled={page <= 1 || isLoading}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            上一页
          </button>
          <span>第 {page} 页</span>
          <button
            type='button'
            disabled={!hasMore || isLoading}
            onClick={() => setPage((value) => value + 1)}
          >
            下一页
          </button>
        </nav>
      </div>
    </main>
  )
}
