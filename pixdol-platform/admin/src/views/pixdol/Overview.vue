<script setup lang="ts">
import { computed } from 'vue'
import {
  ArrowUpRight,
  ChevronRight,
  Store,
  Grid2X2,
  ReceiptText,
  CircleCheck,
  Banknote,
  Hourglass
} from 'lucide-vue-next'
import { money, label, date } from './api'
import Income from './Income.vue'
import Trend from './Trend.vue'
import wallet from './art/wallet.png'
import receipt from './art/receipt.png'
import coins from './art/coins.png'
import board from './art/board.png'

const props = defineProps<{
  report: any
  hq: boolean
  reports: boolean
  oneStore: boolean
}>()
const emit = defineEmits<{ navigate: [page: string]; detail: [id: string] }>()
const total = computed(() => props.report?.total || {})
const health = computed(() => props.report?.health || {})
const byStore = computed(() => props.hq && !props.oneStore && !props.reports)
const ranking = computed(() =>
  Object.entries<number>((byStore.value ? props.report?.stores : props.report?.devices) || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
)
const recent = computed(() => props.report?.recent ?? [])
const channels = computed(() => {
  const paid = total.value.orders || 0
  return ['WX', 'ALI'].map((key) => {
    const count = props.report?.channels?.[key] ?? 0
    return { key, count, percent: paid ? (count / paid) * 100 : 0 }
  })
})
const metrics = computed(() => {
  const t = total.value,
    h = health.value
  const share = props.hq ? t.hq : t.shop
  return [
    {
      label: '净流水',
      amount: money(t.net),
      image: wallet,
      page: 'finance',
      caption: '实付 ' + money(t.paid) + ' · 退款 ' + money(t.refund)
    },
    {
      label: '支付订单',
      amount: (t.orders || 0).toLocaleString('zh-CN'),
      unit: '笔',
      image: receipt,
      page: 'orders',
      caption: '平均实付 ' + money(t.orders ? Math.round(t.paid / t.orders) : 0)
    },
    {
      label: props.hq ? '总部收益' : '门店收益',
      amount: money(share),
      image: coins,
      page: 'finance',
      caption: '已扣除已确认的手续费'
    },
    {
      label: '在线设备',
      amount: String(h.online || 0),
      unit: '/ ' + (h.devices || 0) + ' 台',
      image: board,
      page: 'devices',
      caption: '离线 ' + ((h.devices || 0) - (h.online || 0)) + ' 台 · 故障 ' + (h.faults || 0) + ' 台'
    }
  ]
})
const settlements = [
  ['WAITING', '待结算', Hourglass],
  ['PROCESSING', '结算中', Banknote],
  ['SETTLED', '已结算', CircleCheck]
] as const
function nameOf(key: string) {
  return byStore.value ? key.replace(/ · [\da-f]{6}$/i, '') : key
}
</script>
<template>
  <section class="metrics" aria-label="关键指标">
    <button v-for="m in metrics" :key="m.label" class="metric panel" @click="emit('navigate', m.page)">
      <span class="metric-label">{{ m.label }} <ChevronRight :size="14" /></span>
      <span class="metric-number" :class="{ wide: m.amount.length > 8 }"
        ><strong>{{ m.amount }}</strong
        ><span v-if="m.unit">{{ m.unit }}</span></span
      >
      <span class="metric-caption">{{ m.caption }}</span>
      <img :src="m.image" alt="" />
    </button>
  </section>
  <div class="dashboard-grid">
    <Trend :trend="report.trend" :ledger="report.entries" />
    <Income :total="total" @ledger="emit('navigate', 'finance')" />
    <section v-if="!reports" class="panel latest">
      <div class="panel-title">
        <h2>最新流水</h2>
        <button class="more" @click="emit('navigate', 'finance')"
          >全部流水 <ArrowUpRight :size="15"
        /></button>
      </div>
      <div class="entry-list" v-if="recent.length">
        <div class="entry entry-head">
          <span>门店 / 设备</span><span>支付渠道</span><span>记账时间</span><span>结算状态</span
          ><span>金额</span>
        </div>
        <button v-for="r in recent" :key="r.id" class="entry" @click="emit('detail', r.order_id)">
          <div class="entity"
            ><span class="entity-icon" :class="{ refund: r.total < 0 }"><ReceiptText :size="16" /></span
            ><div
              ><strong>{{ r.store_name }}</strong
              ><small>{{ r.device_id }}</small></div
            ></div
          >
          <span class="channel">{{ label(r.channel) }}</span>
          <time>{{ date(r.at_ms).slice(5) }}</time>
          <span class="entry-status" :class="{ refund: r.total < 0 }">{{
            r.total < 0 ? '已退款' : label(r.settlement)
          }}</span>
          <strong class="amount" :class="{ refund: r.total < 0 }"
            >{{ r.total < 0 ? '−' : '+' }}{{ money(Math.abs(r.total)) }}</strong
          >
        </button>
      </div>
      <el-empty v-else :image-size="60" description="所选日期暂无流水" />
    </section>
    <Trend v-else :trend="report.trend" :ledger="report.entries" :daily="report.usage" usage />
    <section class="panel ranking">
      <div class="panel-title">
        <h2>{{ byStore ? '门店' : '设备' }}流水排行</h2>
        <button class="more" @click="emit('navigate', byStore ? 'stores' : 'devices')"
          >{{ byStore ? '门店' : '设备' }}管理 <ArrowUpRight :size="15"
        /></button>
      </div>
      <ol v-if="ranking.length">
        <li v-for="([id, amount], idx) in ranking" :key="id">
          <span class="rank-place">{{ idx + 1 }}</span>
          <span class="entity-icon"><component :is="byStore ? Store : Grid2X2" :size="17" /></span>
          <div class="rank-body">
            <div
              ><strong>{{ nameOf(id) }}</strong
              ><b>{{ money(amount) }}</b></div
            >
            <div class="rank-track"
              ><i :style="{ width: (Math.max(0, amount) / Math.max(ranking[0][1], 1)) * 100 + '%' }"></i
            ></div>
          </div>
        </li>
      </ol>
      <el-empty v-else :image-size="60" description="所选日期暂无流水" />
      <div v-if="!reports && ranking.length <= 3 && total.orders" class="payment-mix">
        <h2>支付渠道</h2>
        <div class="mix-track" aria-hidden="true">
          <i v-for="item in channels" :key="item.key" :style="{ flex: item.count }"></i>
        </div>
        <div class="mix-labels">
          <div v-for="item in channels" :key="item.key">
            <span><i></i>{{ label(item.key) }}</span>
            <strong>{{ item.count }} 笔</strong><small>{{ Number(item.percent.toFixed(1)) }}%</small>
          </div>
        </div>
      </div>
    </section>
    <template v-if="reports">
      <section class="panel daily">
        <div class="panel-title"><h2>每日设备运营明细</h2></div>
        <el-table :data="report?.usage" empty-text="暂无运营数据">
          <el-table-column
            v-for="(v, k) in {
              day: '日期',
              devices: '运营台数',
              used: '使用台数',
              minutes: '使用分钟',
              countRate: '台数使用率',
              timeRate: '时长使用率'
            }"
            :key="k"
            :prop="k"
            :label="v"
            :min-width="k === 'day' ? 125 : 106"
          >
            <template #default="{ row }">{{ row[k] }}{{ String(k).endsWith('Rate') ? '%' : '' }}</template>
          </el-table-column>
        </el-table>
      </section>
      <section class="panel">
        <div class="panel-title"><h2>结算流水</h2></div>
        <div class="balance" v-for="[key, name, icon] in settlements" :key="key">
          <component :is="icon" :size="17" />{{ name }}<strong>{{ money(total[key]) }}</strong>
        </div>
        <div class="panel-title subheading"><h2>故障与离线次数</h2></div>
        <div class="balance" v-for="row in report?.faults" :key="row.object_id">
          {{ row.object_id }}<strong>{{ row.incidents }} 次</strong>
        </div>
        <small v-if="!report?.faults?.length">所选日期暂无故障或离线记录</small>
      </section>
    </template>
    <section class="panel usage-panel" v-else>
      <Trend :trend="report.trend" :ledger="report.entries" :daily="report.usage" usage />
    </section>
  </div>
</template>
