import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useDeviceMonitorStore } from '@/store/device-monitor-store'
import { useDeviceStore } from '@/store/device-store'
import AccountPage, {
  commerceDeviceBleLookupId,
  commerceDeviceIdsMatch,
  normalizeCommerceDeviceId
} from './index'

vi.mock('@/adapters/ble', () => ({
  bleAdapter: {
    connectTargetDevice: vi.fn(),
    activateDevice: vi.fn(),
    sendImage: vi.fn(),
    sendHighlight: vi.fn(),
    scanWifiNetworks: vi.fn(),
    connectWifiNetwork: vi.fn()
  }
}))

vi.mock('@tarojs/taro', () => ({
  default: {
    redirectTo: vi.fn(),
    setClipboardData: vi.fn()
  }
}))

vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) =>
    ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      createElement(tag, props, children)
  return {
    Button: component('button'),
    Input: component('input'),
    ScrollView: component('div'),
    Text: component('span'),
    View: component('div')
  }
})

describe('cloud and device center', () => {
  beforeEach(() => {
    useDeviceStore.setState({
      targetDeviceUuid: '',
      bleConnectionStatus: 'idle',
      bleCharacteristicStatus: 'idle'
    })
    useDeviceMonitorStore.setState({
      devices: {},
      alerts: [],
      history: [],
      sequence: 0
    })
  })

  it('renders actionable cloud, device and finance sections', () => {
    const html = renderToStaticMarkup(<AccountPage />)

    expect(html).toContain('设备状态中心')
    expect(html).toContain('连接所选设备')
    expect(html).toContain('刷新实时状态')
    expect(html).toContain('我的私有云作品')
    expect(html).toContain('收益与自动分润')
    expect(html).toContain('刷新全部')
  })

  it('matches a full commerce id with the six-byte BLE advertising suffix', () => {
    expect(normalizeCommerceDeviceId('ad:ff:3d:cb:72:4e')).toBe('ADFF3DCB724E')
    expect(commerceDeviceBleLookupId('ADFF3DCB724E')).toBe('CB724E')
    expect(commerceDeviceIdsMatch('ADFF3DCB724E', 'CB724E')).toBe(true)
    expect(commerceDeviceIdsMatch('ADFF3DCB724E', 'CB724F')).toBe(false)
  })
})
