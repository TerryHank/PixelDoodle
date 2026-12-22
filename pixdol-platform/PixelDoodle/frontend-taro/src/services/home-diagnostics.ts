import Taro from '@tarojs/taro'

export const HOME_DIAGNOSTICS_KEY = 'pixeldoodle.home-diagnostics.v1'
export interface HomeDiagnosticDetails {
  target?: string
  before?: string[]
  after?: string[]
  stage?: string
  overlay?: boolean
  recovery?: number
  root?: boolean
  cards?: number
  tab?: boolean
  errorKind?: string
  elapsedMs?: number
}
export interface HomeDiagnosticEntry extends HomeDiagnosticDetails { id: string; time: number; event: string }
let entries: HomeDiagnosticEntry[] = []
let loaded = false
let sequence = 0
const route = (value: string) => value.split(/[?#]/)[0].replace(/^\//, '').match(/^pages\/[a-z-]+\/index$/)?.[0] || 'unknown'

export function diagnosticErrorKind(error: unknown) {
  const message = String((error as { errMsg?: string; message?: string })?.errMsg || (error as Error)?.message || '')
  if (/timeout/i.test(message)) return 'timeout'
  if (/cancel/i.test(message)) return 'cancelled'
  if (/permission|denied|auth/i.test(message)) return 'permission'
  return 'unknown'
}

export function recordHomeDiagnostic(event: string, details: HomeDiagnosticDetails = {}) {
  if (!loaded) {
    loaded = true
    try {
      const saved = Taro.getStorageSync(HOME_DIAGNOSTICS_KEY)
      if (Array.isArray(saved)) entries = saved.slice(-100)
    } catch {}
  }
  // Explicit projection: never persist error messages, URLs with queries, images or store state.
  const entry: HomeDiagnosticEntry = {
    id: `H${Date.now().toString(36)}-${++sequence}`, time: Date.now(), event,
    ...(details.target === undefined ? {} : { target: route(details.target) }),
    ...(details.before === undefined ? {} : { before: details.before.map(route).slice(-10) }),
    ...(details.after === undefined ? {} : { after: details.after.map(route).slice(-10) }),
    stage: details.stage, overlay: details.overlay, recovery: details.recovery,
    root: details.root, cards: details.cards, tab: details.tab,
    errorKind: details.errorKind, elapsedMs: details.elapsedMs
  }
  entries = [...entries, entry].slice(-100)
  try { Taro.setStorageSync(HOME_DIAGNOSTICS_KEY, entries) } catch {}
  return entry.id
}

export function homePageStack() {
  try { return Taro.getCurrentPages().map(page => route(page.route || '')) } catch { return [] }
}
