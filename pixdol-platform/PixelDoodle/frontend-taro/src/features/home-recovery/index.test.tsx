// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ show: () => {}, hide: () => {}, query: vi.fn(), log: vi.fn(() => 'H-test') }))
vi.mock('@/services/home-diagnostics', () => ({ recordHomeDiagnostic: mocks.log, homePageStack: () => ['pages/home/index'], diagnosticErrorKind: () => 'unknown' }))
vi.mock('@tarojs/taro', () => ({ useDidShow: (fn: () => void) => { mocks.show = fn }, useDidHide: (fn: () => void) => { mocks.hide = fn }, default: { nextTick: (fn: () => void) => fn(), createSelectorQuery: mocks.query } }))
vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  return { View: ({ children, ...props }: any) => createElement('div', props, children), Text: ({ children }: any) => createElement('span', {}, children) }
})
import { HomeDisplayBoundary, HomeRecoveryNotice, useHomeRecovery } from './index'
let root: ReturnType<typeof createRoot>, container: HTMLDivElement
function Harness({ stage = 'landing', overlay = false, enabled = true, broken = false }) {
  const r = useHomeRecovery(stage, overlay, enabled)
  function Content() { if (broken) throw new Error('private-image-path'); return <div data-content={r.revision} /> }
  return <><HomeDisplayBoundary key={r.revision} onError={r.renderFailed}><Content /></HomeDisplayBoundary><HomeRecoveryNotice id={r.failure} onRetry={r.retry} /></>
}
beforeEach(() => {
  vi.useFakeTimers(); mocks.log.mockClear(); mocks.query.mockReset()
  const query = { select: () => query, selectAll: () => query, boundingClientRect: () => query, exec: (cb: (rows: unknown[]) => void) => cb([null, [], null]) }
  mocks.query.mockReturnValue(query)
  container = document.createElement('div'); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers() })
it.each([{ stage: 'tool' }, { stage: 'setup' }, { overlay: true }, { enabled: false }])('does not inspect or rebuild in excluded state %o', async props => {
  await act(async () => root.render(<Harness {...props} />)); await act(async () => mocks.show()); await act(async () => vi.advanceTimersByTime(3000))
  expect(mocks.query).not.toHaveBeenCalled(); expect(container.querySelector('[data-content]')?.getAttribute('data-content')).toBe('0')
})
it('rebuilds once, displays the diagnostic, and gives an explicit retry', async () => {
  await act(async () => root.render(<Harness />)); await act(async () => mocks.show())
  await act(async () => vi.advanceTimersByTime(2100))
  expect(container.querySelector('[data-content]')?.getAttribute('data-content')).toBe('1')
  expect(container.textContent).toContain('首页内容未恢复'); expect(container.textContent).toContain('H-test')
  await act(async () => container.querySelector<HTMLElement>('.home-recovery-notice__retry')!.click())
  expect(container.querySelector('.home-recovery-notice')).toBeNull()
  await act(async () => vi.advanceTimersByTime(2100))
  expect(container.querySelector('[data-content]')?.getAttribute('data-content')).toBe('2')
})
it('hiding cancels pending checks; showing with an overlay cannot trigger recovery', async () => {
  await act(async () => root.render(<Harness />)); await act(async () => mocks.show()); await act(async () => mocks.hide())
  await act(async () => vi.advanceTimersByTime(3000)); expect(mocks.query).not.toHaveBeenCalled()
  await act(async () => root.render(<Harness overlay />)); await act(async () => mocks.show()); await act(async () => vi.advanceTimersByTime(3000))
  expect(mocks.query).not.toHaveBeenCalled()
})
it('ignores an outstanding native query after an overlay opens', async () => {
  let reply!: (rows: unknown[]) => void
  const query = { select: () => query, selectAll: () => query, boundingClientRect: () => query, exec: (cb: (rows: unknown[]) => void) => { reply = cb } }
  mocks.query.mockReturnValue(query)
  await act(async () => root.render(<Harness />)); await act(async () => mocks.show())
  await act(async () => vi.advanceTimersByTime(60))
  await act(async () => root.render(<Harness overlay />))
  mocks.log.mockClear()
  await act(async () => { reply([null, [], null]); vi.advanceTimersByTime(3000) })
  expect(mocks.log).not.toHaveBeenCalled()
  expect(container.querySelector('[data-content]')?.getAttribute('data-content')).toBe('0')
  expect(container.querySelector('.home-recovery-notice')).toBeNull()
})
it('catches rendering errors and does not expose their private message', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const suppressExpected = (event: ErrorEvent) => { if (event.message.includes('private-image-path')) event.preventDefault() }
  window.addEventListener('error', suppressExpected)
  try {
    await act(async () => root.render(<Harness broken />));
    expect(container.textContent).toContain('首页内容未恢复'); expect(container.textContent).not.toContain('private-image-path')
    expect(mocks.log).toHaveBeenCalledWith('home-render-error', expect.objectContaining({ errorKind: 'unknown' }))
  } finally { window.removeEventListener('error', suppressExpected); quiet.mockRestore() }
})
