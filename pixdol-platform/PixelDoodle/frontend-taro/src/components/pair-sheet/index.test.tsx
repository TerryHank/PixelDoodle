import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) =>
    ({ children, mode: _mode, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      createElement(tag, props, children)
  return {
    Image: component('img'),
    Input: component('input'),
    Text: component('span'),
    View: component('div')
  }
})

import { PairSheet } from './index'

describe('mini-program APK-style device connection page', () => {
  it('renders the original page hierarchy without the generic diagnostics form', () => {
    const html = renderToStaticMarkup(
      <PairSheet
        visible
        bleAvailable
        bleConnectionStatus='idle'
        devices={[]}
        isScanning={false}
        statusMessage='点击右上角刷新设备'
        statusTone='default'
        onAddDevice={vi.fn()}
        onClose={vi.fn()}
        onRenameDevice={vi.fn()}
        onSelectDevice={vi.fn()}
      />
    )

    expect(html).toContain('设备连接')
    expect(html).toContain('aria-label="设备连接"')
    expect(html).toContain('aria-label="刷新设备列表"')
    expect(html).toContain('暂未发现拼豆板设备')
    expect(html).toContain('点击右上角刷新按钮')
    expect(html).not.toContain('连接诊断')
    expect(html).not.toContain('添加设备')
    expect(html).not.toContain('>×<')
  })
})
