<script setup lang="ts">
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import {
  LayoutDashboard,
  Store,
  Users,
  Grid2X2,
  Wallet,
  ReceiptText,
  PieChart,
  Bell,
  LogOut,
  ChevronRight,
  Plus,
  RefreshCw,
  ArrowDownToLine,
  ChartNoAxesCombined,
  ScanLine,
  Menu,
  Check,
  LockKeyhole,
  UserRound,
  PanelLeft,
  Search,
  X,
  Info,
  ArrowRight
} from 'lucide-vue-next'
import { ElMessage, ElMessageBox } from 'element-plus'
import QRCode from 'qrcode'
import dayjs from 'dayjs'
import { user, remember, money, date, label, api, getDashboard, save } from './api'
import Overview from './Overview.vue'
import Brand from './Brand.vue'
import Beads from './Beads.vue'
const nav: any[] = [
  ['home', '经营概览', LayoutDashboard],
  ['stores', '门店管理', Store],
  ['devices', '设备管理', Grid2X2],
  ['orders', '订单流水', ReceiptText],
  ['finance', '收益账本', Wallet],
  ['profit-rules', '分润方案', PieChart],
  ['agents', '代理管理', Users],
  ['reports', '运营报表', ChartNoAxesCombined],
  ['devices/reclaims', '撤回记录', LockKeyhole],
  ['alerts', '预警中心', Bell]
]
const hq = computed(() => user.value?.id === 'HQ'),
  page = ref('home'),
  mobile = ref(false)
const alertResolutions = ['已恢复正常', '已修复故障', '已核对订单或账目', '无需处理', '误报', '其他处理']
const title = computed(() => nav.find((n) => n[0] === page.value)?.[1])
const inputs = ref({ login: '', password: '' }),
  demo = ref(false),
  loading = ref(false),
  saving = ref(false)
const stores = ref<any[]>([]),
  agents = ref<any[]>([]),
  rows = shallowRef<any[]>([]),
  report = shallowRef<any>(),
  dialog = ref(''),
  form = ref<any>({}),
  warn = ref(0),
  qrs = ref<any[]>([])
const range = ref<[string, string]>([
  dayjs().subtract(6, 'day').format('YYYY-MM-DD'),
  dayjs().format('YYYY-MM-DD')
])
const store = ref(''),
  filter = ref(''),
  channel = ref(''),
  agent = ref(''),
  device = ref(''),
  connected = ref(false)
const storeNames = computed(() => new Map(stores.value.map(store => [store.id, store.name])))
const storeName = (id: string) => storeNames.value.get(id) || id
const query = computed(() => {
  const p = new URLSearchParams()
  if (store.value) p.set('store', store.value)
  if (['orders', 'finance', 'home', 'reports'].includes(page.value)) {
    p.set('from', range.value[0])
    p.set('to', range.value[1])
  }
  if (['orders', 'finance'].includes(page.value)) {
    if (channel.value) p.set('channel', channel.value)
    if (agent.value) p.set('agent', agent.value)
    if (device.value) p.set('device', device.value)
  }
  return '?' + p.toString()
})
const options: any = {
  stores: '开通门店',
  devices: '批量绑定',
  agents: '添加代理',
  'profit-rules': '新建分润方案'
}
let socket: WebSocket,
  seq = 0,
  timer: number
function connect() {
  socket?.close()
  if (!user.value) return
  const ws = new WebSocket(
    (location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws/pixdol'
  )
  socket = ws
  ws.onopen = () => {
    if (socket !== ws || !user.value) return
    connected.value = true
    ws.send(user.value?.token)
  }
  let last = ''
  ws.onmessage = (e) => {
    if (socket !== ws || !user.value) return
    warn.value = JSON.parse(e.data).warnings
    if (last && last !== e.data) {
      load(true)
      if (dialog.value === '订单详情') detail(form.value.order.id)
    }
    last = e.data
  }
  ws.onclose = () => {
    if (socket === ws) {
      connected.value = false
      if (user.value) timer = window.setTimeout(connect, 4500)
    }
  }
}
async function init() {
  if (!user.value) return
  const token = user.value.token
  const [storeList, agentList] = await Promise.all([
    api('/stores'), hq.value ? api('/agents') : [], load()
  ])
  if (token !== user.value?.token) return
  stores.value = storeList
  agents.value = agentList
  connect()
}
async function login() {
  loading.value = true
  try {
    remember(await api('/login', inputs.value))
    inputs.value.password = ''
    await init()
  } finally {
    loading.value = false
  }
}
async function logout() {
  try {
    await api('/logout', {})
  } finally {
    remember(null)
  }
}
let lastDashboard: { params: string; etag?: string; ledgerTag: string | null } | undefined
async function load(silent = false) {
  if (!user.value) return
  const n = ++seq,
    p = page.value
  if (!silent) loading.value = true
  try {
    const params = query.value
    if (dashboard.value) {
      const etag = lastDashboard?.params === params ? lastDashboard.etag : undefined
      const update = await getDashboard(params, etag)
      if (n !== seq || !update) return
      const { data, etag: nextTag, ledgerTag } = update
      if (ledgerTag && lastDashboard?.params === params && ledgerTag === lastDashboard.ledgerTag) {
        const { health, faults, usage } = data
        report.value = { ...report.value, health, faults, usage }
      } else {
        report.value = data
      }
      lastDashboard = { params, etag: nextTag, ledgerTag }
      return
    }
    const res = await api('/' + p + params)
    if (n !== seq) return
    rows.value = res
    if (p === 'stores') stores.value = res
    if (p === 'agents') agents.value = res
  } finally {
    if (n === seq) loading.value = false
  }
}
function go(p: string) {
  mobile.value = false
  if (dashboard.value) {
    agent.value = ''
    channel.value = ''
    device.value = ''
  }
  filter.value = ''
  status.value = 'all'
  currentPage.value = 1
  rows.value = []
  page.value = p
  load()
}
function open(name: string, row: any = {}) {
  form.value = {
    store_id: store.value || stores.value[0]?.id,
    price: 1990,
    deposit: 0,
    metric: 'COUNT',
    minutes_day: 720,
    collector: 'STORE',
    hq_bp: 2000,
    shop_bp: 7000,
    agent_bp: 1000,
    ...row
  }
  const f = form.value
  for (const k of ['price', 'deposit', 'hq_bp', 'shop_bp', 'agent_bp', 'threshold_bp', 'fee'])
    if (f[k] != null) f[k] = f[k] / 100
  dialog.value = name
}
const cents = (k: string) => Math.round(Number(form.value[k] || 0) * 100)
async function submit() {
  const f = form.value,
    n = dialog.value,
    s = f.id,
    b = '/stores/' + s
  if (saving.value) return
  saving.value = true
  try {
    if (n === '开通门店') await api('/stores', { ...f, price: cents('price') })
    if (n === '店铺资料') await api(b, { name: f.name, wx: f.wx, ali: f.ali }, 'PATCH')
    if (n === '设置售价') await api(b, { price: cents('price') }, 'PATCH')
    if (n === '重置密码') await api(b, { password: f.password }, 'PATCH')
    if (n === '考核设置')
      await api(
        b,
        {
          metric: f.metric,
          period_days: f.period_days,
          periods: f.periods,
          minutes_day: f.minutes_day,
          threshold_bp: cents('threshold_bp')
        },
        'PATCH'
      )
    if (n === '新建分润方案')
      await api('/profit-rules', {
        store_id: f.store_id,
        agent_id: f.agent_id || '',
        collector: f.collector,
        hq_bp: cents('hq_bp'),
        shop_bp: cents('shop_bp'),
        agent_bp: cents('agent_bp'),
        effective: f.effective || 0
      })
    if (n === '添加代理' || n === '编辑代理') await api('/agents', f)
    if (n === '批量绑定') {
      const result = await api('/devices/bind', {
        serials: f.serials,
        store_id: f.store_id,
        deposit: cents('deposit')
      })
      save(new Blob([JSON.stringify(result, null, 2)]), '设备接入凭据.json')
    }
    if (n === '处理预警') {
      const note = f.resolutionNote?.trim()
      const resolution = note ? f.resolutionChoice + '：' + note : f.resolutionChoice
      await api('/alerts/' + s + '/resolve', { resolution })
    }
    if (n === '原路退款') await api('/finance/' + s + '/refund', { reason: f.reason })
    if (n === '核对账单')
      await api('/finance/' + s + '/reconcile', {
        trade_no: f.trade_no,
        amount: cents('price'),
        fee: cents('fee')
      })
    if (n === '撤回预览') await api(b + '/reclaim', { preview: f.preview })
    dialog.value = ''
    ElMessage.success('操作已完成')
    await load()
  } finally {
    saving.value = false
  }
}
async function action(text: string, path: string, body: any = {}, method = 'POST') {
  if (
    !(await ElMessageBox.confirm(text, '确认操作', {
      confirmButtonText: '确认',
      cancelButtonText: '取消'
    }).catch(() => false))
  )
    return
  await api(path, body, method)
  ElMessage.success('操作已提交')
  await load()
}
async function preview(d: any) {
  open('撤回预览', { ...d, ...(await api('/stores/' + d.id + '/assessment')) })
}
async function detail(id: string) {
  form.value = await api('/orders/' + id)
  dialog.value = '订单详情'
}
async function exportFile(fmt: string) {
  save(
    await api(
      '/reports/export' + query.value + '&format=' + fmt + '&type=' + page.value,
      undefined,
      'GET',
      true
    ),
    'PixDol-' + title.value + '.' + fmt
  )
}
async function qr(data: any[], ch = '') {
  const out = []
  for (const d of data) {
    let url = d.url,
      id = d.id
    if (ch) {
      const res = await api('/app-api/pixdol/orders', {
        code: url.split('/').pop(),
        key: crypto.randomUUID(),
        scene: 'DYNAMIC',
        channel: ch
      })
      id = res.id
      url = res.pay_data.qr
    }
    out.push({ id, url, image: await QRCode.toDataURL(url, { width: 230, margin: 2 }) })
  }
  qrs.value = out
  dialog.value = ch ? '动态付款码' : '设备贴码'
}
function printCodes() {
  window.print()
}
const table: any = {
  stores: [
    ['name', '门店'],
    ['login', '登录账号'],
    ['price', '单次售价', 'money'],
    ['state', '状态', 'label'],
    ['metric', '考核方式', 'label'],
    ['threshold_bp', '达标线', 'pct']
  ],
  agents: [
    ['name', '代理名称'],
    ['wx', '微信商户号'],
    ['ali', '支付宝账号']
  ],
  devices: [
    ['id', '设备编号'],
    ['store_id', '门店', 'store'],
    ['online', '在线状态', 'online'],
    ['authority', '运营权限', 'label'],
    ['stage', '当前订单', 'label'],
    ['fault', '故障'],
    ['deposit', '押金', 'money'],
    ['deposit_state', '押金状态', 'label'],
    ['last_seen', '最后心跳', 'date']
  ],
  orders: [
    ['id', '订单号'],
    ['store_name', '门店'],
    ['device_id', '设备'],
    ['channel', '渠道', 'label'],
    ['scene', '入口', 'label'],
    ['amount', '实付 / 应付', 'money'],
    ['stage', '订单状态', 'label'],
    ['settlement', '结算状态', 'label'],
    ['created', '下单时间', 'date']
  ],
  finance: [
    ['order_id', '订单号'],
    ['store_name', '门店'],
    ['kind', '类型', 'label'],
    ['total', '流水', 'money'],
    ['shop', '门店分润', 'money'],
    ['hq', '总部分润', 'money'],
    ['agent', '代理分润', 'money'],
    ['collector', '收款方', 'label'],
    ['fee', '手续费', 'money'],
    ['settlement', '结算状态', 'label'],
    ['at_ms', '记账时间', 'date']
  ],
  'profit-rules': [
    ['store_id', '门店', 'store'],
    ['collector', '收款方', 'label'],
    ['hq_bp', '总部', 'pct'],
    ['shop_bp', '门店', 'pct'],
    ['agent_bp', '代理', 'pct'],
    ['agent_name', '合作代理'],
    ['effective', '生效时间', 'date']
  ],
  'devices/reclaims': [
    ['store_id', '门店', 'store'],
    ['devices', '已撤回设备'],
    ['total', '不退押金', 'money'],
    ['at_ms', '处理时间', 'date'],
    ['id', '批次编号']
  ],
  alerts: [
    ['kind', '预警类型', 'label'],
    ['store_id', '门店', 'store'],
    ['object_id', '关联对象'],
    ['note', '预警内容'],
    ['created', '发生时间', 'date'],
    ['resolution', '处理结果']
  ]
}
function value(r: any, c: string[]) {
  const v = r[c[0]]
  if (v == null) return '—'
  switch (c[2]) {
    case 'store':
      return storeName(v)
    case 'label':
      return label(v)
    case 'online':
      return v ? '在线' : '离线'
    case 'date':
      return date(v)
    case 'money':
      return money(v)
    case 'pct':
      return v / 100 + '%'
    default:
      return v || '—'
  }
}
const groups: Record<number, string> = { 0: '运营工作台', 3: '交易与结算', 7: '数据与监控' }
const groupName = computed(() => {
  const index = nav.findIndex((n) => n[0] === page.value)
  return groups[index < 3 ? 0 : index < 7 ? 3 : 7]
})
const dashboard = computed(() => ['home', 'reports'].includes(page.value))
const hasDate = computed(() => dashboard.value || ['orders', 'finance'].includes(page.value))
const collapsed = ref(false)
const status = ref('all')
const currentPage = ref(1)
const pageSize = 12
const hasActions = computed(() => !['profit-rules', 'devices/reclaims'].includes(page.value))
const tabLabels: Record<string, string[][]> = {
  alerts: [
    ['open', '待处理'],
    ['resolved', '已处理']
  ],
  devices: [
    ['online', '在线'],
    ['offline', '离线'],
    ['fault', '故障']
  ],
  stores: [
    ['ACTIVE', '正常'],
    ['SUSPENDED', '已停用'],
    ['CLOSED', '已注销']
  ]
}
function matchesStatus(row: any, key: string) {
  switch (key) {
    case 'all':
      return true
    case 'open':
      return !row.resolved
    case 'resolved':
      return !!row.resolved
    case 'online':
      return row.online
    case 'offline':
      return !row.online
    case 'fault':
      return !!row.fault
    default:
      return row.state === key
  }
}
const tabs = computed(() => {
  const categories = tabLabels[page.value]
  if (!categories) return []
  const counts = categories.map(([key, name]) => ({ key, name, count: 0 }))
  for (const row of rows.value) {
    for (const item of counts) if (matchesStatus(row, item.key)) item.count++
  }
  return [{ key: 'all', name: '全部', count: rows.value.length }, ...counts]
})
// Build once per response, only when a search is requested.
const searchIndex = computed(() => {
  const columns: string[][] = table[page.value] || []
  return rows.value.map(row => [
    ...columns.map(column => String(value(row, column)).toLowerCase()),
    JSON.stringify(row).toLowerCase()
  ])
})
const list = computed(() => {
  const needle = filter.value.trim().toLowerCase()
  const current = status.value
  if (!needle && current === 'all') return rows.value
  const index = needle ? searchIndex.value : null
  return rows.value.filter((row, i) =>
    matchesStatus(row, current) && (!index || index[i].some(field => field.includes(needle)))
  )
})
const visibleRows = computed(() =>
  list.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize)
)
watch([filter, status, store, channel, agent, device, range], () => {
  currentPage.value = 1
})
watch(
  () => list.value.length,
  (length) => {
    currentPage.value = Math.min(currentPage.value, Math.max(1, Math.ceil(length / pageSize)))
  }
)
const shortCode = (text: string) => (text.length > 22 ? text.slice(0, 8) + '…' + text.slice(-6) : text)
function cellClass(row: any, col: string[]) {
  const [key, , type] = col
  if (row[key] == null) return 'subtle'
  if (type === 'online') return row.online ? 'pill good' : 'pill neutral'
  if (['stage', 'authority', 'settlement', 'state', 'deposit_state'].includes(key)) {
    if (['REFUNDED', 'REVERSED', 'NONE', 'CLOSED'].includes(row[key])) return 'pill neutral'
    if (['LOCKED', 'REVOKED', 'FORFEITED', 'SUSPENDED'].includes(row[key])) return 'pill error'
    if (['WAITING', 'PENDING', 'REFUNDING'].includes(row[key])) return 'pill amber'
    if (['RUNNING', 'PROCESSING', 'READY'].includes(row[key])) return 'pill purple'
    return 'pill good'
  }
  if (key === 'kind')
    return page.value === 'alerts'
      ? row.resolved
        ? 'pill neutral'
        : 'pill amber'
      : row.kind === 'PAY'
        ? 'pill good'
        : 'pill neutral'
  if (type === 'date') return 'timestamp'
  if (type === 'money' && row[key] < 0) return 'refund'
  if (['resolution', 'note', 'devices', 'fault'].includes(key)) return 'notes'
  return ''
}
const presets = ['今日', '近7天', '本周', '本月']
const activeDate = ref('近7天')
function selectDates(name: string) {
  const today = dayjs()
  const start = {
    今日: today,
    近7天: today.subtract(6, 'day'),
    本周: today.subtract((today.day() + 6) % 7, 'day'),
    本月: today.startOf('month')
  }[name]
  activeDate.value = name
  range.value = [start.format('YYYY-MM-DD'), today.format('YYYY-MM-DD')]
  load()
}
function customDates() {
  activeDate.value = ''
  load()
}
function eventInfo(event: { kind: string; info: string }) {
  const text = event.info || ''
  if (event.kind === 'CREATED') {
    const match = /^(FIXED|DYNAMIC) (WX|ALI) (\d+)$/.exec(text)
    if (match) return [label(match[1]), label(match[2]), money(Number(match[3]))].join(' · ')
  }
  if (event.kind === 'COMMAND') {
    return text.replace(' UNLOCK ', ' · 解锁 · ').replace(' LOCK ', ' · 锁机 · ')
  }
  return text
}

const showDialog = computed({
  get: () => !!dialog.value,
  set: (v) => {
    if (!v) dialog.value = ''
  }
})
const readOnly = computed(() => ['订单详情', '设备贴码', '动态付款码'].includes(dialog.value))
onMounted(async () => {
  const [info] = await Promise.all([api('/info'), init()])
  demo.value = info.demo
  if (demo.value) inputs.value.login = 'admin'
})
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  socket?.close()
})
watch(user, (u) => {
  lastDashboard = undefined
  if (!u) {
    loading.value = false
    socket?.close()
    mobile.value = false
    channel.value = ''
    device.value = ''
    agent.value = ''
    filter.value = ''
    status.value = 'all'
    currentPage.value = 1
    rows.value = []
    stores.value = []
    agents.value = []
    dialog.value = ''
    form.value = {}
    report.value = null
    page.value = 'home'
    store.value = ''
    warn.value = 0
    seq++
  }
})
</script>

<template>
  <div v-if="!user" class="login">
    <section class="cover">
      <Brand />
      <Beads />
      <div class="login-caption">把每一颗拼豆，<br />连成一件作品<span>。</span></div>
    </section>
    <main>
      <form @submit.prevent="login">
        <Brand />
        <h1>登录管理后台</h1>
        <p>使用总部或门店账号进入 PixDol 运营中心</p>
        <label for="account">登录账号</label>
        <el-input
          id="account"
          v-model="inputs.login"
          :prefix-icon="UserRound"
          placeholder="输入登录账号"
          autocomplete="username"
        />
        <label for="password">密码</label>
        <el-input
          id="password"
          v-model="inputs.password"
          type="password"
          :prefix-icon="LockKeyhole"
          placeholder="输入登录密码"
          show-password
          autocomplete="current-password"
        />
        <el-button class="submit" type="primary" native-type="submit" :loading="loading"
          >登录 <ArrowRight :size="18"
        /></el-button>
        <div v-if="demo" class="login-demo"><Info :size="14" /> 本地演示环境，支付采用模拟数据</div>
      </form>
    </main>
  </div>
  <div v-else class="shell" :class="{ compact: collapsed, drawer: mobile }" @keydown.esc="mobile = false">
    <button class="scrim" v-if="mobile" aria-label="关闭侧栏" @click="mobile = false"></button>
    <aside :class="{ expanded: mobile }">
      <div class="side-brand"
        ><Brand /><button class="hamb" aria-label="关闭菜单" @click="mobile = false"><X :size="20" /></button
      ></div>
      <nav aria-label="运营功能">
        <template v-for="(n, i) in nav" :key="n[0]">
          <small v-if="groups[i]">{{ groups[i] }}</small>
          <button
            v-if="n[0] !== 'agents' || hq"
            :class="{ active: n[0] === page }"
            :title="n[1]"
            :aria-current="n[0] === page ? 'page' : undefined"
            @click="go(n[0])"
          >
            <component :is="n[2]" :size="19" :stroke-width="n[0] === page ? 2.2 : 1.85" />
            <span>{{ n[1] }}</span
            ><em v-if="n[0] === 'alerts' && warn">{{ warn }}</em>
          </button>
        </template>
      </nav>
      <div class="side-art"><Beads /></div>
      <div class="account">
        <div class="avatar">{{ hq ? '总' : '店' }}</div>
        <div
          ><strong>{{ user.name }}</strong
          ><small>{{ hq ? '总部管理员' : '门店管理员' }}</small></div
        >
        <button aria-label="退出登录" title="退出登录" @click="logout"><LogOut :size="17" /></button>
      </div>
    </aside>
    <main>
      <header>
        <button class="hamb icon-btn" aria-label="打开菜单" @click="mobile = true"
          ><Menu :size="21"
        /></button>
        <button
          class="fold icon-btn"
          :aria-label="collapsed ? '展开菜单' : '收起菜单'"
          @click="collapsed = !collapsed"
        >
          <PanelLeft :size="19" />
        </button>
        <span class="crumb">{{ groupName }}</span
        ><ChevronRight class="crumb" :size="14" /><strong>{{ title }}</strong>
        <div class="spacer"></div>
        <span v-if="demo" class="flag">模拟环境</span>
        <span class="live"><i :class="{ gray: !connected }"></i>{{ connected ? '实时同步' : '连接中' }}</span>
        <button class="notification icon-btn" aria-label="预警中心" title="预警中心" @click="go('alerts')">
          <Bell :size="19" /><em v-if="warn">{{ warn }}</em>
        </button>
        <div class="shop-picker" v-if="hq && !['stores', 'agents'].includes(page)">
          <Store :size="17" />
          <el-select v-model="store" @change="load()" placeholder="全部门店" aria-label="选择门店" clearable>
            <el-option value="" label="全部门店" />
            <el-option v-for="s in stores" :key="s.id" :value="s.id" :label="s.name" />
          </el-select>
        </div>
        <strong class="user-store" v-else>{{ user.name }}</strong>
      </header>
      <article>
        <div class="heading">
          <h1>{{ title }}</h1>
          <div class="spacer"></div>
          <button class="icon-btn refresh" aria-label="刷新" title="刷新" @click="load()"
            ><RefreshCw :class="{ spin: loading }" :size="16"
          /></button>
          <div v-if="hasDate" class="date-filter">
            <div class="segments">
              <button
                v-for="p in presets"
                :key="p"
                :aria-pressed="activeDate === p"
                @click="selectDates(p)"
                >{{ p }}</button
              >
            </div>
            <el-date-picker
              v-model="range"
              value-format="YYYY-MM-DD"
              format="YYYY/MM/DD"
              type="daterange"
              range-separator="–"
              :clearable="false"
              @change="customDates"
            />
          </div>
          <el-button v-if="page === 'devices' && list.length" @click="qr(list)"
            ><ScanLine :size="16" />批量贴码</el-button
          >
          <el-button
            v-if="options[page] && (hq || page === 'devices')"
            type="primary"
            @click="open(options[page])"
            ><Plus :size="17" />{{ options[page] }}</el-button
          >
        </div>
        <Overview
          v-if="dashboard && report"
          :report="report"
          :reports="page === 'reports'"
          :hq="hq"
          :one-store="!!store"
          @navigate="go"
          @detail="detail"
        />
        <section v-else-if="!dashboard" class="panel table" :key="page" v-loading="loading">
          <div class="toolbar">
            <div v-if="tabs.length" class="list-tabs">
              <button
                v-for="item in tabs"
                :key="item.key"
                :aria-pressed="status === item.key"
                @click="status = item.key"
              >
                {{ item.name }}<small>{{ item.count }}</small>
              </button>
            </div>
            <strong v-else
              >{{ title }} <span>{{ list.length }}</span></strong
            >
            <div class="spacer"></div>
            <el-input
              class="search"
              :prefix-icon="Search"
              placeholder="搜索当前列表"
              v-model="filter"
              clearable
            />
          </div>
          <div v-if="['orders', 'finance'].includes(page)" class="export-row">
            <el-select v-model="channel" clearable @change="load()" placeholder="支付渠道">
              <el-option label="微信" value="WX" /><el-option label="支付宝" value="ALI" />
            </el-select>
            <el-select v-if="hq" v-model="agent" clearable @change="load()" placeholder="合作代理">
              <el-option v-for="a in agents" :key="a.id" :label="a.name" :value="a.id" />
            </el-select>
            <el-input
              class="device-filter"
              placeholder="设备编号"
              v-model="device"
              clearable
              @change="load()"
            />
            <div class="spacer"></div>
            <el-button @click="exportFile('xlsx')"><ArrowDownToLine :size="15" />Excel</el-button>
            <el-button @click="exportFile('csv')"><ArrowDownToLine :size="15" />CSV</el-button>
          </div>
          <div class="record-scroll">
            <table class="records">
              <thead
                ><tr
                  ><th v-for="col in table[page]" :key="col[0]" :class="{ numeric: col[2] === 'money' }">{{
                    col[1]
                  }}</th>
                  <th v-if="hasActions" class="controls">操作</th>
                </tr></thead
              >
              <tbody>
                <tr v-for="r in visibleRows" :key="r.id">
                  <td
                    v-for="c in table[page]"
                    :key="c[0]"
                    :data-label="c[1]"
                    :class="{ numeric: c[2] === 'money' }"
                  >
                    <div v-if="c[0] === 'name' || (page === 'devices' && c[0] === 'id')" class="entity">
                      <span class="entity-icon"
                        ><component
                          :is="page === 'devices' ? Grid2X2 : page === 'stores' ? Store : Users"
                          :size="17"
                      /></span>
                      <strong>{{ value(r, c) }}</strong>
                    </div>
                    <span
                      v-else-if="['id', 'order_id', 'object_id'].includes(c[0])"
                      class="code"
                      :title="String(value(r, c))"
                      >{{ shortCode(String(value(r, c))) }}</span
                    >
                    <span v-else :class="cellClass(r, c)">{{ value(r, c) }}</span>
                  </td>
                  <td v-if="hasActions" class="controls">
                    <div class="actions" v-if="page === 'stores'"
                      ><button @click="open('设置售价', r)">售价</button
                      ><template v-if="hq">
                        <button @click="open('店铺资料', r)">资料</button
                        ><button @click="open('考核设置', r)">考核</button
                        ><button @click="preview(r)">撤回预览</button>
                        <el-dropdown v-if="r.state !== 'CLOSED'" trigger="click"
                          ><button>更多</button
                          ><template #dropdown
                            ><el-dropdown-menu
                              ><el-dropdown-item @click="open('重置密码', r)">重置密码</el-dropdown-item
                              ><el-dropdown-item
                                @click="
                                  action(
                                    '确认变更账号状态？',
                                    '/stores/' + r.id,
                                    { state: r.state === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' },
                                    'PATCH'
                                  )
                                "
                                >{{ r.state === 'ACTIVE' ? '停用' : '启用' }}</el-dropdown-item
                              ><el-dropdown-item
                                @click="
                                  action(
                                    '注销后无法恢复登录，历史账目保留。',
                                    '/stores/' + r.id,
                                    { state: 'CLOSED' },
                                    'PATCH'
                                  )
                                "
                                >注销</el-dropdown-item
                              ></el-dropdown-menu
                            ></template
                          ></el-dropdown
                        ></template
                      ></div
                    >
                    <div class="actions" v-if="page === 'devices'"
                      ><button @click="qr([r])">贴码</button><button @click="qr([r], 'WX')">微信码</button
                      ><button @click="qr([r], 'ALI')">支付宝码</button
                      ><button
                        v-if="hq && r.authority !== 'REVOKED'"
                        @click="
                          action('确认变更设备运营权限？', '/devices/' + r.id + '/permission', {
                            authority: r.authority === 'ENABLED' ? 'LOCKED' : 'ENABLED'
                          })
                        "
                        >{{ r.authority === 'ENABLED' ? '锁定' : '恢复' }}</button
                      ></div
                    >
                    <div v-if="page === 'orders' || page === 'finance'" class="actions"
                      ><button @click="detail(r.order_id || r.id)">详情</button
                      ><button
                        v-if="hq && r.stage === 'PENDING' && demo"
                        @click="action('确认模拟支付？', '/orders/' + r.id + '/simulate-payment')"
                        >模拟支付</button
                      ><button
                        v-if="hq && ['READY', 'FINISHED'].includes(r.stage)"
                        @click="open('原路退款', r)"
                        >退款</button
                      ><button
                        v-if="hq && r.kind === 'PAY'"
                        @click="open('核对账单', { ...r, id: r.order_id, price: r.total })"
                        >对账</button
                      ></div
                    >
                    <button class="link" v-if="page === 'agents'" @click="open('编辑代理', r)">编辑</button
                    ><button class="link" v-if="page === 'alerts' && !r.resolved" @click="open('处理预警', r)"
                      >处理</button
                    >
                    <span v-if="page === 'alerts' && r.resolved" class="done"
                      ><Check :size="14" />已处理</span
                    >
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <el-empty
            v-if="!list.length && !loading"
            :image-size="76"
            :description="filter ? '没有匹配的记录' : '暂无记录'"
          />
          <div class="record-footer">
            <span>共 {{ list.length }} 条</span>
            <el-pagination
              v-if="list.length > pageSize"
              layout="prev, pager, next"
              :pager-count="5"
              :page-size="pageSize"
              :total="list.length"
              v-model:current-page="currentPage"
            />
          </div>
        </section>
      </article>
    </main>
    <el-dialog v-model="showDialog" :title="dialog" width="min(510px,94vw)" align-center destroy-on-close>
      <el-form label-position="top" v-if="dialog">
        <template v-if="['开通门店', '店铺资料', '添加代理', '编辑代理'].includes(dialog)"
          ><el-form-item label="名称"><el-input v-model="form.name" /></el-form-item>
          <el-form-item label="微信商户号"><el-input v-model="form.wx" /></el-form-item
          ><el-form-item label="支付宝商户 PID"><el-input v-model="form.ali" /></el-form-item
        ></template>
        <el-form-item v-if="dialog === '开通门店'" label="登录账号"
          ><el-input v-model="form.login"
        /></el-form-item>
        <el-form-item v-if="['开通门店', '重置密码'].includes(dialog)" label="密码"
          ><el-input v-model="form.password" type="password" show-password
        /></el-form-item>
        <el-form-item v-if="['设置售价', '开通门店'].includes(dialog)" label="单次售价（元）"
          ><el-input-number v-model="form.price" :precision="2" :min="0.01"
        /></el-form-item>
        <el-form-item v-if="['批量绑定', '新建分润方案'].includes(dialog)" label="所属门店"
          ><el-select v-model="form.store_id"
            ><el-option v-for="s in stores" :key="s.id" :value="s.id" :label="s.name" /></el-select
        ></el-form-item>
        <template v-if="dialog === '批量绑定'"
          ><el-form-item label="设备编号，每行一个或逗号分隔"
            ><el-input type="textarea" v-model="form.serials" :rows="5" /></el-form-item
          ><el-form-item v-if="hq" label="单台押金（元）"
            ><el-input-number v-model="form.deposit" :min="0" :precision="2" /></el-form-item
          ><p>绑定成功将下载设备接入凭据，请妥善保存。</p></template
        >
        <template v-if="dialog === '新建分润方案'"
          ><el-form-item label="收款主体"
            ><el-radio-group v-model="form.collector"
              ><el-radio value="STORE">门店收款</el-radio
              ><el-radio value="HQ">总部收款</el-radio></el-radio-group
            ></el-form-item
          >
          <el-form-item
            v-for="(v, k) in { hq_bp: '总部', shop_bp: '门店', agent_bp: '代理' }"
            :key="k"
            :label="v + '比例（%）'"
            ><el-input-number v-model="form[k]" :precision="2" :min="0" :max="100"
          /></el-form-item>
          <el-form-item label="代理"
            ><el-select clearable v-model="form.agent_id"
              ><el-option v-for="a in agents" :key="a.id" :value="a.id" :label="a.name" /></el-select
          ></el-form-item>
          <el-date-picker
            v-model="form.effective"
            type="datetime"
            value-format="x"
            placeholder="留空立即生效"
        /></template>
        <template v-if="dialog === '考核设置'"
          ><el-radio-group v-model="form.metric"
            ><el-radio value="COUNT">按使用台数</el-radio
            ><el-radio value="TIME">按使用时长</el-radio></el-radio-group
          >
          <el-form-item
            v-for="(v, k) in {
              threshold_bp: '达标线（%）',
              period_days: '单周期天数',
              periods: '连续周期数',
              minutes_day: '每日营业分钟数'
            }"
            :label="v"
            :key="k"
            ><el-input-number
              v-model="form[k]"
              :min="k === 'threshold_bp' ? 0 : 1"
              :precision="k === 'threshold_bp' ? 2 : 0" /></el-form-item
          ><p>保存后从当前考核规则重新计算周期。</p></template
        >
        <template v-if="dialog === '撤回预览'"
          ><p>{{ form.reason }}</p
          ><p v-if="form.rates">周期使用率 {{ form.rates.join('% / ') }}%</p
          ><template v-if="form.eligible"
            ><p>拟撤回 {{ form.devices.length }} 台 · {{ form.devices.join('、') }}</p
            ><el-alert
              :closable="false"
              type="warning"
              :title="
                '以上设备押金 ' + money(form.deposit) + ' 将记为不退，使用中订单结束后锁机。'
              " /></template
        ></template>
        <el-input v-if="dialog === '原路退款'" v-model="form.reason" placeholder="请输入全额退款原因" />
        <template v-if="dialog === '处理预警'">
          <div class="alert-context">
            <Bell :size="18" /><div
              ><strong>{{ label(form.kind) }} · {{ form.object_id }}</strong
              ><small>{{ form.note }}</small></div
            >
          </div>
          <el-form-item label="处理情况">
            <el-select v-model="form.resolutionChoice" placeholder="请选择处理情况">
              <el-option v-for="item in alertResolutions" :key="item" :label="item" :value="item" />
            </el-select>
          </el-form-item>
          <el-form-item label="补充说明（选填）">
            <el-input
              v-model="form.resolutionNote"
              type="textarea"
              :rows="3"
              :maxlength="255 - (form.resolutionChoice?.length || 0) - 1"
              placeholder="填写处理细节"
            />
          </el-form-item>
          <small>保存后，这条预警将标记为已处理。</small>
        </template>
        <template v-if="dialog === '核对账单'"
          ><el-form-item label="交易流水号"><el-input v-model="form.trade_no" /></el-form-item
          ><el-form-item label="金额（元）"
            ><el-input-number v-model="form.price" :precision="2" /></el-form-item
          ><el-form-item label="渠道实际手续费（元）"
            ><el-input-number v-model="form.fee" :precision="2" /></el-form-item
        ></template>
        <template v-if="dialog === '订单详情'"
          ><div class="order-summary"
            ><div
              ><small>{{ form.order.store_name }} · {{ form.order.device_id }}</small
              ><strong>{{ money(form.order.amount) }}</strong></div
            ><span class="pill purple">{{ label(form.order.stage) }}</span></div
          >
          <p class="order-id">订单号　{{ form.order.id }}</p
          ><p>渠道流水　{{ form.order.trade_no || '—' }}</p
          ><p>分账回执　{{ form.order.settle_ref || '—' }}</p
          ><div class="order-parts"
            ><span
              >总部<strong>{{ money(form.order.hq_amt) }}</strong></span
            >
            <span
              >门店<strong>{{ money(form.order.shop_amt) }}</strong></span
            >
            <span
              >代理<strong>{{ money(form.order.agent_amt) }}</strong></span
            ></div
          ><el-timeline
            ><el-timeline-item
              v-for="(e, i) in form.events"
              :key="i"
              :timestamp="date(e.at_ms)"
              placement="top"
              >{{ label(e.kind) }} · {{ eventInfo(e) }}</el-timeline-item
            ></el-timeline
          >
          <template v-for="j in form.jobs"
            ><p v-if="j.last_error"
              >{{ label(j.kind) }} · {{ j.last_error }}
              <button
                v-if="hq"
                class="link"
                @click="action('确认重试？', '/finance/' + form.order.id + '/retry')"
                >重试</button
              ></p
            ></template
          ></template
        >
        <div v-if="dialog === '设备贴码' || dialog === '动态付款码'" class="print"
          ><div v-for="q in qrs" :key="q.id"
            ><img :src="q.image" /><p>PixDol · {{ q.id }}</p></div
          ><el-button @click="printCodes">打印二维码</el-button></div
        >
      </el-form>
      <template #footer
        ><el-button @click="dialog = ''">关闭</el-button
        ><el-button
          v-if="!readOnly && (dialog !== '撤回预览' || form.eligible)"
          type="primary"
          :loading="saving"
          :disabled="dialog === '处理预警' && !form.resolutionChoice"
          @click="submit"
          >{{
            dialog === '撤回预览' ? '确认撤回并记账' : dialog === '原路退款' ? '确认退款' : '保存'
          }}</el-button
        ></template
      >
    </el-dialog>
  </div>
</template>
