import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PairSheetH5 } from './index.h5'

describe('APK-style device connection page', () => {
  it('uses the APK toolbar, device card and hardware-style switch', () => {
    const html = renderToStaticMarkup(
      <PairSheetH5
        open
        statusMessage='已连接设备 CB724E'
        statusTone='connected'
        bleAvailable
        devices={[{
          key: 'pdd',
          name: 'PDD_CB724E',
          uuid: 'CB724E',
          meta: '104×104',
          connected: true,
          remembered: true
        }]}
        onClose={vi.fn()}
        onSelectDevice={vi.fn()}
        onAddDevice={vi.fn()}
        onRenameDevice={vi.fn()}
      />
    )

    expect(html).toContain('设备连接')
    expect(html).toContain('aria-label="返回"')
    expect(html).toContain('aria-label="刷新设备列表"')
    expect(html).toContain('PDD_CB724E')
    expect(html).toContain('switch-on')
    expect(html).toContain('编辑 PDD_CB724E 名称')
    expect(html).not.toContain('连接诊断')
    expect(html).not.toContain('添加设备')
  })
})
