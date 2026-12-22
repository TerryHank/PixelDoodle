import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startHomeRecovery, type HomeLayoutResult } from './controller'
const healthy = { root: true, cards: 4, tab: true }
const missing = { root: true, cards: 0, tab: false }
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
function options(results: HomeLayoutResult[]) {
  return { inspect: vi.fn((done: (r: HomeLayoutResult) => void) => done(results.shift() || missing)), rebuild: vi.fn(), fail: vi.fn(), record: vi.fn() }
}
it('does not rebuild a healthy landing', () => {
  const o = options([healthy]); startHomeRecovery(o); vi.advanceTimersByTime(3000)
  expect(o.inspect).toHaveBeenCalledOnce(); expect(o.rebuild).not.toHaveBeenCalled(); expect(o.fail).not.toHaveBeenCalled()
})
it('recovers missing views once, then stops', () => {
  const o = options([missing, healthy]); startHomeRecovery(o); vi.advanceTimersByTime(3000)
  expect(o.rebuild).toHaveBeenCalledOnce(); expect(o.inspect).toHaveBeenCalledTimes(2); expect(o.fail).not.toHaveBeenCalled()
})
it('shows failure at two seconds and never rebuilds repeatedly', () => {
  const o = options([]); startHomeRecovery(o); vi.advanceTimersByTime(1999)
  expect(o.fail).not.toHaveBeenCalled(); vi.advanceTimersByTime(1)
  expect(o.fail).toHaveBeenCalledOnce(); expect(o.rebuild).toHaveBeenCalledOnce()
  const queries = o.inspect.mock.calls.length; vi.advanceTimersByTime(5000)
  expect(o.inspect).toHaveBeenCalledTimes(queries)
})
it('ends a stalled native query at the deadline', () => {
  const o = options([]); o.inspect.mockImplementation(() => undefined)
  startHomeRecovery(o); vi.advanceTimersByTime(2000); expect(o.fail).toHaveBeenCalledOnce()
})
it('ignores a native result received after hiding or after the deadline', () => {
  const o = options([]); let done!: (r: HomeLayoutResult) => void
  o.inspect.mockImplementation(cb => { done = cb })
  const cancel = startHomeRecovery(o); vi.advanceTimersByTime(50); cancel(); done(missing); vi.advanceTimersByTime(3000)
  expect(o.rebuild).not.toHaveBeenCalled(); expect(o.fail).not.toHaveBeenCalled(); expect(o.record).not.toHaveBeenCalled()
})
