import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { formatDate } from '../../utils/formatTime'
export const user = ref(JSON.parse(sessionStorage.getItem('pd') || 'null'))
export function remember(v: any) {
  user.value = v
  sessionStorage.setItem('pd', JSON.stringify(v))
}
const currency = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const money = (n: any) => '¥' + currency.format(Number(n || 0) / 100)
export const date = (v: any) => (v ? formatDate(v, 'YYYY-MM-DD HH:mm:ss') : '—')
export const labels: any = {
  PENDING: '待支付',
  READY: '已授权',
  RUNNING: '使用中',
  FINISHED: '已完成',
  REFUNDING: '退款中',
  REFUNDED: '已退款',
  CLOSED: '已注销',
  SUSPENDED: '已停用',
  ACTIVE: '正常',
  LOCKED: '已锁定',
  ENABLED: '可运营',
  REVOKED: '已撤回',
  WAITING: '待结算',
  PROCESSING: '结算中',
  REVERSED: '已冲回',
  SETTLED: '已结算',
  NONE: '未入账',
  WX: '微信',
  ALI: '支付宝',
  PAY: '支付',
  REFUND: '退款',
  COUNT: '按台数',
  TIME: '按时长',
  HQ: '总部',
  STORE: '门店',
  HELD: '持有',
  FORFEITED: '不退还',
  OFFLINE: '离线',
  FAULT: '设备故障',
  LOW_USAGE: '使用率偏低',
  NO_ACK: '指令未确认',
  SPLIT: '分账',
  CLOUD: '云存储',
  COMMAND: '设备指令',
  ACK: '指令回执',
  START: '开始使用',
  END: '结束使用',
  PAID: '支付成功',
  CREATED: '下单',
  FIXED: '固定贴码',
  DYNAMIC: '动态码'
}
export const label = (s: any) => labels[s] || s || '—'
async function request(path: string, method: string, payload?: unknown, etag?: string) {
  const token = user.value?.token || ''
  const resp = await fetch(path.startsWith('/app-api') ? path : '/admin-api/pixdol' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
      ...(etag ? { 'If-None-Match': etag } : {})
    },
    cache: 'no-store',
    body: payload ? JSON.stringify(payload) : undefined
  })
  if (etag && resp.status === 304) return resp
  if (!resp.ok) {
    if (resp.status === 401 && user.value?.token === token) remember(null)
    const m = (await resp.json().catch(() => ({}))).msg || '请求失败 ' + resp.status
    ElMessage.error(m)
    throw new Error(m)
  }
  return resp
}

export async function getDashboard(params: string, etag?: string) {
  const response = await request('/reports' + params + '&dashboard=1', 'GET', undefined, etag)
  if (response.status === 304) return null
  return {
    data: await response.json(),
    etag: response.headers.get('ETag') || undefined,
    ledgerTag: response.headers.get('X-PixDol-Ledger')
  }
}

export async function api(path: string, payload?: any, method = payload ? 'POST' : 'GET', download = false) {
  const resp = await request(path, method, payload)
  if (download) return await resp.blob()
  const s = await resp.text()
  return s ? JSON.parse(s) : null
}
export function save(data: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1500)
}
