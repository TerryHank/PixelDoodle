<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUpRight, Info } from 'lucide-vue-next'
import { apricot, lavender, mint, useChart, violet } from './charts'
import { money } from './api'
const props = defineProps<{ total: Record<string, number> }>()
defineEmits<{ ledger: [] }>()
const shares = computed(() => [
  { name: '门店收益', value: props.total.shop || 0, color: violet },
  { name: '总部收益', value: props.total.hq || 0, color: mint },
  { name: '代理收益', value: props.total.agent || 0, color: apricot },
  { name: '手续费', value: props.total.fee || 0, color: lavender }
])
const hasShares = computed(() => props.total.net > 0 && shares.value.every((s) => s.value >= 0))
const chart = useChart(() => ({
  tooltip: {
    trigger: 'item',
    confine: true,
    formatter: (p: any) => p.name + '　' + money(p.value) + ' · ' + p.percent + '%'
  },
  series: [
    {
      type: 'pie',
      radius: ['69%', '94%'],
      label: { show: false },
      startAngle: 90,
      avoidLabelOverlap: false,
      animationType: 'scale',
      emphasis: { scaleSize: 3 },
      data: hasShares.value
        ? shares.value.map((s) => ({
            ...s,
            itemStyle: {
              color: s.color,
              borderColor: '#fff',
              borderWidth: s.value / props.total.net < 0.01 ? 0 : 2,
              borderRadius: 4
            }
          }))
        : [{ value: 1, itemStyle: { color: '#edeef5' }, tooltip: { show: false } }]
    }
  ]
}))
</script>
<template>
  <section class="panel income">
    <div class="panel-title"
      ><h2>收益构成</h2>
      <el-tooltip content="收益按记账日汇总。尚未核对的手续费暂按零计算。" placement="top">
        <button class="hint" aria-label="收益计算说明"><Info :size="15" /></button>
      </el-tooltip>
      <button class="more" @click="$emit('ledger')">查看账本 <ArrowUpRight :size="15" /></button>
    </div>
    <div class="income-body">
      <div class="donut">
        <div ref="chart" class="donut-graph"></div>
        <div class="donut-center"
          ><span>净流水</span
          ><strong :class="{ long: money(total.net).length > 10 }">{{ money(total.net) }}</strong></div
        >
      </div>
      <div class="share-list">
        <div v-for="s in shares" :key="s.name">
          <i :style="{ background: s.color }"></i><span>{{ s.name }}</span
          ><strong>{{ money(s.value) }}</strong>
        </div>
      </div>
    </div>
  </section>
</template>
