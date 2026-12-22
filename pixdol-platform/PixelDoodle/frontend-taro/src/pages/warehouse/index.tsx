import { useEffect, useMemo, useState } from 'react'
import Taro from '@tarojs/taro'
import { Input, Picker, ScrollView, Text, View } from '@tarojs/components'
import { fileAdapter } from '@/adapters/file'
import { AppTabBar } from '@/components/app-tab-bar'
import { V14PageShell } from '@/components/v14-page-shell'
import { V14WarehouseLanding, type WarehouseFeature } from '@/components/v14-warehouse-landing'
import {
  analyzePatternInventory,
  buildInventoryCsv,
  filterInventoryRows,
  parseInventoryCsv,
  type InventoryOperation,
  type InventorySort,
  type InventoryStatusFilter
} from '@/features/bead-warehouse/model'
import { usePatternStore } from '@/store/pattern-store'
import { useUserStore } from '@/store/user-store'
import { useWarehouseStore } from '@/store/warehouse-store'
import { getPrivateApiAccessToken } from '@/services/identity'
import {
  adjustWarehouseCloud,
  enableWarehouseCloud,
  resetWarehouseCloud,
  updateWarehouseCloudSettings,
  type WarehouseCloudState
} from '@/services/warehouse-service'
import './index.scss'
import { getPageContentStyle } from '@/utils/page-chrome'

type WarehouseScreen = 'landing' | 'inventory' | 'counting' | 'adjust' | 'import' | 'settings'

const STATUS_OPTIONS: Array<{ label: string; value: InventoryStatusFilter }> = [
  { label: '全部状态', value: 'all' },
  { label: '有库存', value: 'in-stock' },
  { label: '库存偏低', value: 'low' },
  { label: '已耗尽', value: 'out' }
]

function encodeUtf8(value: string) {
  const encoded = unescape(encodeURIComponent(value))
  return Uint8Array.from(encoded, (char) => char.charCodeAt(0)).buffer
}

async function readTextFile(path: string) {
  const manager = Taro.getFileSystemManager()
  return new Promise<string>((resolve, reject) => {
    manager.readFile({
      filePath: path,
      encoding: 'utf8',
      success: (result) => resolve(String(result.data)),
      fail: reject
    })
  })
}

export default function WarehousePage() {
  const isLoggedIn = useUserStore((state) => state.isLoggedIn)
  const nickname = useUserStore((state) => state.nickname)
  const colors = usePatternStore((state) => state.fullPaletteList)
  const loadPalette = usePatternStore((state) => state.loadPalette)
  const colorSummary = usePatternStore((state) => state.colorSummary)
  const totalBeads = usePatternStore((state) => state.totalBeads)
  const warehouse = useWarehouseStore()
  const [screen, setScreen] = useState<WarehouseScreen>('landing')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<InventoryStatusFilter>('all')
  const [series, setSeries] = useState('all')
  const [sort, setSort] = useState<InventorySort>('code')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [displayUnit, setDisplayUnit] = useState<'bead' | 'gram'>('bead')
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [operation, setOperation] = useState<InventoryOperation>('in')
  const [adjustUnit, setAdjustUnit] = useState<'bead' | 'gram'>('bead')
  const [amount, setAmount] = useState('500')
  const [message, setMessage] = useState('')
  const [importDraft, setImportDraft] = useState<Record<string, number>>({})
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [manualCode, setManualCode] = useState('')
  const [manualAmount, setManualAmount] = useState('')
  const [draftThreshold, setDraftThreshold] = useState(String(warehouse.lowThreshold))
  const [draftBeadsPerGram, setDraftBeadsPerGram] = useState(String(warehouse.beadsPerGram))
  const [cloudState, setCloudState] = useState<'idle' | 'syncing' | 'synced' | 'offline'>('idle')

  function applyCloudState(state: WarehouseCloudState) {
    useWarehouseStore.getState().applyCloudState({
      quantities: Object.fromEntries(state.items.map((item) => [item.color_code, item.quantity])),
      lowThreshold: state.low_threshold,
      beadsPerGram: state.beads_per_gram
    })
    setDraftThreshold(String(state.low_threshold))
    setDraftBeadsPerGram(String(state.beads_per_gram))
    setCloudState('synced')
  }

  function accountToken() {
    return getPrivateApiAccessToken()
  }

  useEffect(() => {
    if (!colors.length) void loadPalette()
  }, [colors.length, loadPalette])

  useEffect(() => {
    if (!manualCode && colors[0]) setManualCode(colors[0].code)
  }, [colors, manualCode])

  useEffect(() => {
    if (!isLoggedIn) {
      setCloudState('idle')
      return
    }
    const token = accountToken()
    if (!token) {
      setCloudState('offline')
      return
    }
    setCloudState('syncing')
    void enableWarehouseCloud(token)
      .then(applyCloudState)
      .catch(() => setCloudState('offline'))
  }, [isLoggedIn])

  const seriesOptions = useMemo(
    () => ['all', ...Array.from(new Set(colors.map((color) => color.code.match(/^[A-Z]+/)?.[0]).filter(Boolean) as string[]))],
    [colors]
  )
  const rows = useMemo(() => filterInventoryRows(colors, warehouse.quantities, {
    query,
    status,
    series,
    sort,
    lowThreshold: warehouse.lowThreshold
  }), [colors, query, series, sort, status, warehouse.lowThreshold, warehouse.quantities])
  const requirements = useMemo(
    () => analyzePatternInventory(colorSummary, warehouse.quantities),
    [colorSummary, warehouse.quantities]
  )
  const shortages = requirements.filter((item) => item.shortage > 0)
  const inventoryTotal = Object.values(warehouse.quantities).reduce((sum, value) => sum + Math.max(0, value), 0)
  const managedCount = Object.values(warehouse.quantities).filter((value) => value > 0).length
  const shortageCount = colors.filter((color) => (warehouse.quantities[color.code] ?? 0) <= warehouse.lowThreshold).length

  function openFeature(feature: WarehouseFeature) {
    if (!isLoggedIn) {
      void Taro.navigateTo({ url: '/pages/auth/index?next=%2Fpages%2Fwarehouse%2Findex' })
      return
    }
    setMessage('')
    if (feature === 'counting') {
      setScreen('counting')
      return
    }
    setStatus(feature === 'shortage' ? 'low' : 'all')
    setScreen('inventory')
  }

  function displayQuantity(value: number) {
    return displayUnit === 'bead'
      ? `${value} 颗`
      : `${(value / warehouse.beadsPerGram).toFixed(1)} 克`
  }

  function toggleSelected(code: string) {
    setSelectedCodes((current) => current.includes(code)
      ? current.filter((item) => item !== code)
      : [...current, code])
  }

  async function submitAdjustment() {
    const numericAmount = Number(amount)
    if (!selectedCodes.length) return setMessage('请先选择至少一个色号')
    if (!Number.isFinite(numericAmount) || numericAmount < 0) return setMessage('请输入非负数量')
    const token = accountToken()
    if (token && cloudState !== 'offline') {
      try {
        setCloudState('syncing')
        applyCloudState(await adjustWarehouseCloud(token, selectedCodes.map((code) => ({
          color_code: code,
          operation,
          amount: numericAmount,
          unit: adjustUnit
        }))))
        setMessage(`已同步调整 ${selectedCodes.length} 个色号`)
      } catch (error) {
        setCloudState('offline')
        setMessage(error instanceof Error ? `云同步失败：${error.message}` : '云同步失败，本次未修改库存')
      }
      return
    }
    selectedCodes.forEach((code) => warehouse.adjust(code, operation, numericAmount, adjustUnit))
    setMessage(`已在本机调整 ${selectedCodes.length} 个色号`)
  }

  async function chooseCsv() {
    try {
      const selected = await Taro.chooseMessageFile({
        count: 1,
        type: 'file',
        extension: ['csv']
      })
      const file = selected.tempFiles?.[0]
      if (!file) return
      const result = parseInventoryCsv(
        await readTextFile(file.path),
        new Set(colors.map((color) => color.code))
      )
      setImportDraft(result.values)
      setImportErrors(result.errors)
      setMessage(result.errors.length ? 'CSV 中存在需要修正的数据' : `已读取 ${Object.keys(result.values).length} 个色号`)
    } catch (error) {
      if (!String(error).includes('cancel')) setMessage('CSV 文件读取失败')
    }
  }

  function addImportRow() {
    const quantity = Number(manualAmount)
    if (!manualCode || !Number.isFinite(quantity) || quantity < 0) {
      setImportErrors(['请选择色号并填写非负数量'])
      return
    }
    setImportDraft((current) => ({ ...current, [manualCode]: quantity }))
    setManualAmount('')
    setImportErrors([])
  }

  async function applyImport(nextOperation: 'in' | 'out') {
    const entries = Object.entries(importDraft)
    if (!entries.length || importErrors.length) return setMessage('请先导入或添加有效库存数据')
    const token = accountToken()
    if (token && cloudState !== 'offline') {
      try {
        setCloudState('syncing')
        applyCloudState(await adjustWarehouseCloud(token, entries.map(([code, value]) => ({
          color_code: code,
          operation: nextOperation,
          amount: value,
          unit: adjustUnit
        }))))
        setMessage(`已同步${nextOperation === 'in' ? '入库' : '出库'} ${entries.length} 个色号`)
        setScreen('inventory')
      } catch (error) {
        setCloudState('offline')
        setMessage(error instanceof Error ? `云同步失败：${error.message}` : '云同步失败，本次未修改库存')
      }
      return
    }
    entries.forEach(([code, value]) => warehouse.adjust(code, nextOperation, value, adjustUnit))
    setMessage(`已在本机${nextOperation === 'in' ? '入库' : '出库'} ${entries.length} 个色号`)
    setScreen('inventory')
  }

  async function exportCsv(template = false) {
    const csv = buildInventoryCsv(colors, template ? {} : warehouse.quantities)
    await fileAdapter.saveBinaryFile(
      template ? '创物集-豆仓导入模板.csv' : `创物集-豆仓-${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8',
      encodeUtf8(`\uFEFF${csv}`)
    )
    setMessage(template ? '导入模板已保存' : '豆仓 CSV 已导出')
  }

  async function consumeCurrentPattern() {
    if (!requirements.length) return setMessage('请先生成或打开一张拼豆图纸')
    if (shortages.length) return setMessage(`库存不足：${shortages.slice(0, 4).map((item) => `${item.code} 缺 ${item.shortage}`).join('，')}`)
    const result = await Taro.showModal({
      title: '扣减当前作品用量',
      content: `将扣减 ${totalBeads} 颗、${requirements.length} 种颜色，是否继续？`,
      confirmText: '确认扣减',
      confirmColor: '#9a4b0d'
    })
    if (!result.confirm) return
    const token = accountToken()
    if (token && cloudState !== 'offline') {
      try {
        setCloudState('syncing')
        applyCloudState(await adjustWarehouseCloud(token, requirements.map((item) => ({
          color_code: item.code,
          operation: 'out',
          amount: item.required,
          unit: 'bead'
        }))))
        setMessage(`已从云豆仓扣减 ${totalBeads} 颗`)
      } catch (error) {
        setCloudState('offline')
        setMessage(error instanceof Error ? `云同步失败：${error.message}` : '云同步失败，本次未扣减库存')
      }
      return
    }
    if (warehouse.consumePattern(requirements)) setMessage(`已从本机扣减 ${totalBeads} 颗，可撤销`)
  }

  async function resetWarehouse() {
    const result = await Taro.showModal({
      title: '重置豆仓',
      content: '所有库存数量将清零，此操作无法撤销。是否继续？',
      confirmText: '确认重置',
      confirmColor: '#b5482f'
    })
    if (result.confirm) {
      const token = accountToken()
      if (token && cloudState !== 'offline') {
        try {
          setCloudState('syncing')
          applyCloudState(await resetWarehouseCloud(token))
          setMessage('云豆仓已重置')
        } catch (error) {
          setCloudState('offline')
          setMessage(error instanceof Error ? `云同步失败：${error.message}` : '云同步失败，豆仓未重置')
          return
        }
      } else {
        warehouse.resetInventory()
        setMessage('本机豆仓已重置')
      }
      setScreen('inventory')
    }
  }

  async function saveSettings() {
    const threshold = Number(draftThreshold)
    const ratio = Number(draftBeadsPerGram)
    if (!Number.isFinite(threshold) || threshold < 0 || !Number.isFinite(ratio) || ratio < 1) {
      setMessage('请输入正确的换算比例和预警阈值')
      return
    }
    const token = accountToken()
    if (token && cloudState !== 'offline') {
      try {
        setCloudState('syncing')
        applyCloudState(await updateWarehouseCloudSettings(token, {
          beads_per_gram: ratio,
          low_threshold: threshold
        }))
        setMessage('豆仓设置已同步')
      } catch (error) {
        setCloudState('offline')
        setMessage(error instanceof Error ? `云同步失败：${error.message}` : '云同步失败，设置未保存')
        return
      }
    } else {
      warehouse.setLowThreshold(threshold)
      warehouse.setBeadsPerGram(ratio)
      setMessage('豆仓设置已保存到本机')
    }
    setScreen('inventory')
  }

  if (screen === 'landing' || !isLoggedIn) {
    return (
      <View className='warehouse-page warehouse-page--landing'>
        <ScrollView className='warehouse-page__scroll' scrollY>
          <View style={getPageContentStyle()}>
          <V14WarehouseLanding
            loggedIn={isLoggedIn}
            nickname={nickname}
            onFeature={openFeature}
            onLogin={() => void Taro.navigateTo({ url: isLoggedIn ? '/pages/user-profile/index' : '/pages/auth/index?next=%2Fpages%2Fwarehouse%2Findex' })}
          />
          </View>
        </ScrollView>
        <AppTabBar current='warehouse' />
      </View>
    )
  }

  if (screen === 'counting') {
    return (
      <V14PageShell title='自动算量' onBack={() => setScreen('landing')}>
        <ScrollView className='warehouse-screen-scroll' scrollY>
          <View className='warehouse-pattern-summary'><Text>当前图纸</Text><Text>{totalBeads ? `${totalBeads} 颗 · ${requirements.length} 色` : '尚未打开图纸'}</Text></View>
          <View className='warehouse-requirements'>
            {requirements.length ? requirements.map((item) => (
              <View className={item.shortage ? 'is-short' : ''} key={item.code}>
                <View style={{ backgroundColor: item.hex }} /><Text>{item.code}</Text><Text>需要 {item.required}</Text><Text>库存 {item.available}</Text><Text>{item.shortage ? `缺 ${item.shortage}` : `余 ${item.remaining}`}</Text>
              </View>
            )) : <Text className='warehouse-empty'>请先从首页生成或打开一张拼豆图纸</Text>}
          </View>
          {message ? <Text className='warehouse-message'>{message}</Text> : null}
          <View className={`v14-primary-button ${requirements.length ? '' : 'v14-primary-button--disabled'}`} onClick={() => void consumeCurrentPattern()}><Text>按图纸扣减库存</Text></View>
          {warehouse.lastDeduction ? <View className='v14-secondary-button' onClick={() => {
            if (warehouse.undoLastDeduction()) setMessage('已撤销上一次扣减')
          }}><Text>撤销上一次扣减</Text></View> : null}
        </ScrollView>
      </V14PageShell>
    )
  }

  if (screen === 'adjust') {
    const adjustRows = rows.slice(0, 120)
    return (
      <V14PageShell title='库存调整' onBack={() => setScreen('inventory')}>
        <ScrollView className='warehouse-screen-scroll warehouse-adjust-screen' scrollY>
          <View className='warehouse-top-actions'>
            <Input aria-label='搜索待调整色号' placeholder='搜索色号或颜色名' value={query} onInput={(event) => setQuery(event.detail.value)} />
            <View className='warehouse-mini-button' onClick={() => setScreen('import')}><Text>导入文件</Text></View>
          </View>
          <View className='warehouse-select-tools'><Text>已选 {selectedCodes.length}</Text><Text onClick={() => setSelectedCodes(adjustRows.map((row) => row.color.code))}>全选</Text><Text onClick={() => setSelectedCodes([])}>取消选择</Text></View>
          <View className='warehouse-adjust-colors'>
            {adjustRows.map((row) => (
              <View className={selectedCodes.includes(row.color.code) ? 'is-selected' : ''} key={row.color.code} onClick={() => toggleSelected(row.color.code)}>
                <View style={{ backgroundColor: row.color.hex }} /><Text>{row.color.code}</Text><Text>{row.quantity} 颗</Text><Text>{selectedCodes.includes(row.color.code) ? '✓' : ''}</Text>
              </View>
            ))}
          </View>
          <View className='warehouse-adjust-panel'>
            <Text className='warehouse-section-title'>调整方式</Text>
            <View className='warehouse-segments'>{(['in', 'out', 'set'] as InventoryOperation[]).map((item) => <Text className={operation === item ? 'is-active' : ''} key={item} onClick={() => setOperation(item)}>{item === 'in' ? '入库' : item === 'out' ? '出库' : '盘点'}</Text>)}</View>
            <Text className='warehouse-section-title'>单位</Text>
            <View className='warehouse-segments warehouse-segments--two'><Text className={adjustUnit === 'bead' ? 'is-active' : ''} onClick={() => setAdjustUnit('bead')}>颗</Text><Text className={adjustUnit === 'gram' ? 'is-active' : ''} onClick={() => setAdjustUnit('gram')}>克</Text></View>
            <Input aria-label='库存调整数量' type='number' value={amount} onInput={(event) => setAmount(event.detail.value)} />
            <View className='warehouse-quantity-buttons'>{[500, 1000, -500, -1000].map((delta) => <View key={delta} onClick={() => setAmount(String(Math.max(0, Number(amount || 0) + delta)))}><Text>{delta > 0 ? `+${delta}` : delta}</Text></View>)}<View onClick={() => setAmount('0')}><Text>清空</Text></View></View>
            {message ? <Text className='warehouse-message'>{message}</Text> : null}
            <View className='v14-primary-button' onClick={submitAdjustment}><Text>确认调整</Text></View>
          </View>
        </ScrollView>
      </V14PageShell>
    )
  }

  if (screen === 'import') {
    const importTotal = Object.values(importDraft).reduce((sum, value) => sum + value, 0)
    const colorLabels = colors.map((color) => color.code)
    return (
      <V14PageShell title='导入库存' onBack={() => setScreen('adjust')}>
        <ScrollView className='warehouse-screen-scroll' scrollY>
          <View className='v14-panel warehouse-import-card'>
            <Text className='warehouse-section-title'>CSV 库存文件</Text>
            <Text>每行填写 colorCode,quantity，例如 A1,500。</Text>
            <View className='warehouse-import-actions'><View onClick={() => void exportCsv(true)}><Text>下载模板</Text></View><View onClick={() => void chooseCsv()}><Text>选择文件</Text></View></View>
          </View>
          <View className='warehouse-manual-row'>
            <Picker mode='selector' range={colorLabels} value={Math.max(0, colorLabels.indexOf(manualCode))} onChange={(event) => setManualCode(colorLabels[Number(event.detail.value)] || manualCode)}><View className='warehouse-picker'><Text>{manualCode || '选择色号'}</Text></View></Picker>
            <Input aria-label='手动添加数量' type='number' placeholder='数量' value={manualAmount} onInput={(event) => setManualAmount(event.detail.value)} />
            <View className='warehouse-mini-button' onClick={addImportRow}><Text>添加</Text></View>
          </View>
          <View className='warehouse-import-summary'><Text>{Object.keys(importDraft).length}</Text><Text>色号数</Text><Text>{importTotal}</Text><Text>豆数</Text></View>
          {message ? <Text className='warehouse-message'>{message}</Text> : null}
          {importErrors.length ? <Text className='warehouse-message'>{importErrors.slice(0, 4).join('；')}</Text> : null}
          <View className='warehouse-import-preview'>{Object.entries(importDraft).map(([code, quantity]) => <View key={code}><Text>{code}</Text><Text>{quantity}</Text></View>)}</View>
          <View className='warehouse-import-footer'><View onClick={() => applyImport('in')}><Text>批量入库</Text></View><View onClick={() => applyImport('out')}><Text>批量出库</Text></View></View>
        </ScrollView>
      </V14PageShell>
    )
  }

  if (screen === 'settings') {
    return (
      <V14PageShell title='豆仓设置' onBack={() => setScreen('inventory')}>
        <ScrollView className='warehouse-screen-scroll' scrollY>
          <View className='v14-panel warehouse-settings-card'><Text className='warehouse-section-title'>克重换算</Text><View><Text>1 克等于</Text><Input aria-label='每克豆数' type='number' value={draftBeadsPerGram} onInput={(event) => setDraftBeadsPerGram(event.detail.value)} /><Text>颗</Text></View></View>
          <View className='v14-panel warehouse-settings-card'><Text className='warehouse-section-title'>缺豆预警阈值</Text><View><Text>低于</Text><Input aria-label='低库存阈值' type='number' value={draftThreshold} onInput={(event) => setDraftThreshold(event.detail.value)} /><Text>颗</Text></View></View>
          {message ? <Text className='warehouse-message'>{message}</Text> : null}
          <View className='v14-danger-button' onClick={() => void resetWarehouse()}><Text>重置豆仓</Text></View>
          <View className='v14-primary-button' onClick={saveSettings}><Text>保存设置</Text></View>
        </ScrollView>
      </V14PageShell>
    )
  }

  const statusIndex = Math.max(0, STATUS_OPTIONS.findIndex((item) => item.value === status))
  const seriesLabels = seriesOptions.map((item) => item === 'all' ? '全部系列' : `${item} 系列`)
  return (
    <V14PageShell title='豆仓' onBack={() => setScreen('landing')}>
      <ScrollView className='warehouse-screen-scroll warehouse-inventory-screen' scrollY>
        <Text className={`warehouse-sync-state is-${cloudState}`}>{cloudState === 'synced' ? '账户云豆仓已同步' : cloudState === 'syncing' ? '云豆仓同步中…' : cloudState === 'offline' ? '云服务不可用，当前使用本机豆仓' : '本机豆仓'}</Text>
        <View className='warehouse-stats'><View><Text>{managedCount}</Text><Text>色号总数</Text></View><View><Text>{displayQuantity(inventoryTotal)}</Text><Text>库存总量</Text></View><View onClick={() => setStatus('low')}><Text>{shortageCount}</Text><Text>缺豆预警</Text></View></View>
        <Input className='warehouse-search' aria-label='搜索库存色号' placeholder='搜索色号或颜色名' value={query} onInput={(event) => setQuery(event.detail.value)} />
        <View className='warehouse-filter-row'>
          <Picker mode='selector' range={STATUS_OPTIONS.map((item) => item.label)} value={statusIndex} onChange={(event) => setStatus(STATUS_OPTIONS[Number(event.detail.value)]?.value || 'all')}><View className='warehouse-picker'><Text>{STATUS_OPTIONS[statusIndex].label}</Text></View></Picker>
          <Picker mode='selector' range={seriesLabels} value={Math.max(0, seriesOptions.indexOf(series))} onChange={(event) => setSeries(seriesOptions[Number(event.detail.value)] || 'all')}><View className='warehouse-picker'><Text>{seriesLabels[Math.max(0, seriesOptions.indexOf(series))]}</Text></View></Picker>
        </View>
        <View className='warehouse-mode-row'><Text onClick={() => setSort(sort === 'quantity-desc' ? 'quantity-asc' : 'quantity-desc')}>{sort === 'quantity-asc' ? '数量升序' : '数量排序'}</Text><Text onClick={() => setView(view === 'grid' ? 'list' : 'grid')}>{view === 'grid' ? '列表' : '网格'}</Text><Text onClick={() => setDisplayUnit(displayUnit === 'bead' ? 'gram' : 'bead')}>{displayUnit === 'bead' ? '颗' : '克'}</Text></View>
        {message ? <Text className='warehouse-message'>{message}</Text> : null}
        <View className={`warehouse-color-grid is-${view}`}>{rows.map((row) => <View className={`is-${row.status}`} key={row.color.code} onClick={() => { setSelectedCodes([row.color.code]); setScreen('adjust') }}><View style={{ backgroundColor: row.color.hex }} /><Text>{row.color.code}</Text><Text>{displayQuantity(row.quantity)}</Text><Text>{row.status === 'out' ? '已缺货' : row.status === 'low' ? '库存偏低' : '库存正常'}</Text></View>)}</View>
        {!rows.length ? <Text className='warehouse-empty'>没有符合筛选条件的色号</Text> : null}
        <View className='warehouse-inventory-footer'><View onClick={() => setScreen('adjust')}><Text>库存调整</Text></View><View aria-label='豆仓设置' onClick={() => setScreen('settings')}><Text>⚙</Text></View><View onClick={() => void exportCsv(false)}><Text>导出 CSV</Text></View></View>
      </ScrollView>
    </V14PageShell>
  )
}
