import { expect, it, vi } from 'vitest'
const storage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@tarojs/taro', () => ({ default: { getStorageSync: storage.get, setStorageSync: storage.set } }))
import { diagnosticErrorKind, HOME_DIAGNOSTICS_KEY, recordHomeDiagnostic } from './home-diagnostics'
it('bounds persisted records and excludes queries and arbitrary sensitive payloads', () => {
  for (let i = 0; i < 105; i++) recordHomeDiagnostic('navigation-start', { target: '/pages/home/index?token=secret', before: ['pages/profile/index?photo=private'], pixelMatrix: [['secret']], error: 'credential' } as never)
  const [key, entries] = storage.set.mock.calls.at(-1)!
  expect(key).toBe(HOME_DIAGNOSTICS_KEY); expect(entries).toHaveLength(100)
  expect(entries[0].target).toBe('pages/home/index')
  expect(JSON.stringify(entries)).not.toMatch(/secret|private|credential|pixelMatrix/)
})
it('classifies errors without retaining messages', () => {
  expect(diagnosticErrorKind({ errMsg: 'navigateBack:fail timeout token=secret' })).toBe('timeout')
  expect(diagnosticErrorKind(new Error('private unknown error'))).toBe('unknown')
})
