<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { date, money } from './api'
import { fade, mint, useChart, violet } from './charts'

const props = defineProps<{ report: any; usage?: boolean; ledger: any[] }>()
const mode = ref<'cash' | 'orders'>('cash')
const manualDaily = ref(false)
const days = computed(() => Object.keys(props.report?.trend || {}).sort())
const singleActiveDay = computed(
  () =>
    props.ledger.length > 0 &&
    days.value.filter((d) => {
      const t = props.report.trend[d]
      return t.orders || t.amount
    }).length <= 1
)
const byEntry = computed(() => !props.usage && singleActiveDay.value && !manualDaily.value)
watch(
  () => days.value.join(','),
  () => {
    manualDaily.value = false
  }
)
const entrySeries = computed(() => {
  let cash = 0,
    orders = 0
  return [...props.ledger]
    .sort((a, b) => a.at_ms - b.at_ms || a.id - b.id)
    .map((row, i) => {
      cash += Number(row.total)
      if (row.kind === 'PAY') orders++
      return { cash: cash / 100, orders, at: date(row.at_ms), change: row.total, index: i + 1 }
    })
})
const seriesTitle = computed(
  () => (byEntry.value ? '累计' : '每日') + (mode.value === 'cash' ? '净流水' : '支付订单')
)
const chart = useChart(() => {
  const usage = props.usage,
    entry = byEntry.value,
    order = mode.value === 'orders'
  const records = entry ? entrySeries.value : []
  const labels = entry ? records.map((r) => '第' + r.index + '笔') : days.value.map((d) => d.slice(5))
  const stats = props.report?.usage || []
  const line = (name: string, values: number[], color: string) => ({
    type: 'line',
    name,
    data: values,
    color,
    smooth: 0.28,
    smoothMonotone: 'x',
    symbol: 'circle',
    symbolSize: 7,
    showSymbol: values.length <= 16,
    showAllSymbol: values.length < 10,
    lineStyle: { width: 3, color, cap: 'round' },
    itemStyle: { color: '#fff', borderWidth: 2.5, borderColor: color },
    emphasis: { scale: 1.7 },
    areaStyle: { color: fade(color) }
  })
  const values = entry
    ? records.map((r) => r[mode.value])
    : days.value.map((d) => {
        const t = props.report.trend[d]
        return order ? t.orders || 0 : (t.amount || 0) / 100
      })
  const renderValue = (value: number) =>
    usage ? value + '%' : order ? value + ' 笔' : money(Math.round(value * 100))
  const series = usage
    ? [
        line(
          '台数使用率',
          stats.map((v: any) => v.countRate),
          violet
        ),
        line(
          '时长使用率',
          stats.map((v: any) => v.timeRate),
          mint
        )
      ]
    : [
        order && !entry
          ? {
              type: 'bar',
              name: seriesTitle.value,
              data: values,
              barMaxWidth: 32,
              itemStyle: { color: mint, borderRadius: [6, 6, 0, 0] }
            }
          : line(seriesTitle.value, values, order ? mint : violet)
      ]
  return {
    grid: { top: 15, left: 3, right: 16, bottom: 5, containLabel: true },
    xAxis: {
      type: 'category',
      data: labels,
      boundaryGap: labels.length === 1 || (!entry && order && !usage),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: {
        color: '#85889f',
        fontSize: 11,
        margin: 15,
        hideOverlap: true,
        interval: labels.length > 8 ? Math.ceil((labels.length - 1) / 6) - 1 : 'auto'
      }
    },
    yAxis: {
      type: 'value',
      minInterval: order && !usage ? 1 : undefined,
      splitNumber: 4,
      axisLabel: {
        color: '#85889f',
        fontSize: 11,
        margin: 12,
        formatter: (n: number) =>
          usage ? n + '%' : order ? n : '¥' + (Math.abs(n) >= 10000 ? n / 10000 + '万' : n)
      },
      splitLine: { lineStyle: { type: 'dashed', color: '#e9e9f1' } }
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      padding: [11, 14],
      backgroundColor: '#25273c',
      borderWidth: 0,
      textStyle: { color: '#fff', fontSize: 12 },
      extraCssText: 'border-radius:10px;box-shadow:0 8px 22px #17153222',
      axisPointer: { type: 'line', lineStyle: { color: '#a3a1bf', type: 'dashed' } },
      formatter: (points: any[]) => {
        const i = points[0].dataIndex
        const stamp = entry ? records[i].at : days.value[i]
        const change = entry ? '<br/>本笔收支　' + money(records[i].change) : ''
        return (
          stamp + change + points.map((p) => '<br/>' + p.seriesName + '　' + renderValue(p.value)).join('')
        )
      }
    },
    series
  }
})
</script>

<template>
  <section class="panel trend">
    <div class="panel-title">
      <h2>{{ usage ? '设备使用率' : '交易趋势' }}</h2>
      <div class="segments mini" v-if="!usage" aria-label="交易指标">
        <button :aria-pressed="mode === 'cash'" @click="mode = 'cash'">净流水</button>
        <button :aria-pressed="mode === 'orders'" @click="mode = 'orders'">订单量</button>
      </div>
    </div>
    <div class="chart-note" v-if="usage"
      ><span><i></i>台数使用率</span><span><i class="mint"></i>时长使用率</span></div
    >
    <div class="chart-note" v-else>
      <span><i :class="{ mint: mode === 'orders' }"></i>{{ seriesTitle }}</span>
      <button v-if="singleActiveDay" class="switch-view" @click="manualDaily = !manualDaily">{{
        byEntry ? '按日查看' : '逐笔查看'
      }}</button>
    </div>
    <div class="chart" ref="chart"></div>
  </section>
</template>
