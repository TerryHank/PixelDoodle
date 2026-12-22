import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tarojs/taro', () => ({ default: {
  getEnv: () => 'WEAPP',
  getCurrentInstance: () => ({ router: { params: { section: 'share-token' } } })
} }))
vi.mock('@tarojs/components', () => ({
  Image: 'img', Input: 'input', ScrollView: 'div', Text: 'span', View: 'div'
}))
vi.mock('@/components/v14-page-shell', () => ({
  V14PageShell: ({ children }: { children: ReactNode }) => <main>{children}</main>
}))
vi.mock('@/adapters/ble', () => ({ bleAdapter: {} }))
vi.mock('@/services/share-token', () => ({
  createServerPatternShareToken: vi.fn(), parsePatternShareToken: vi.fn(), resolveServerPatternShareToken: vi.fn()
}))
vi.mock('@/services/identity', () => ({ getPrivateApiAccessToken: vi.fn() }))
vi.mock('@/services/app-management-service', () => ({ checkFirmware: vi.fn() }))
vi.mock('@/store/device-store', () => ({ useDeviceStore: vi.fn() }))
vi.mock('@/store/pattern-store', () => ({ usePatternStore: {} }))
vi.mock('@/store/user-store', () => ({ useUserStore: vi.fn() }))
vi.mock('@/store/history-store', () => ({
  useHistoryStore: (selector: (state: { entries: unknown[]; addEntry: () => void }) => unknown) => selector({ entries: [], addEntry: vi.fn() })
}))

import SettingsPage from './index'

describe('share import page', () => {
  it('opens with its own image state before a link is parsed', () => {
    const markup = renderToStaticMarkup(<SettingsPage />)
    expect(markup).toContain('小红书链接/分享文本')
    expect(markup).toContain('立即识别')
    expect(markup).not.toContain('选择第')
  })
})
