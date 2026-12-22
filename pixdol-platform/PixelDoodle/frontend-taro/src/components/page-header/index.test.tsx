import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
vi.mock('@/utils/page-chrome', () => ({ getPageChrome: () => ({ buttonTop: 14, buttonSize: 52, headerBottom: 74, centerY: 40, rightInset: 104 }) }))
vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) => ({ children, mode: _mode, ...props }: any) => createElement(tag, props, children)
  return { View: component('div'), Text: component('span'), Image: component('img') }
})
import { PageHeader } from './index'

it('keeps both button and icon square even before dynamic position arrives', () => {
  const css = readFileSync(new URL('./index.scss', import.meta.url), 'utf8')
  const rule = css.match(/\.page-header__back\s*\{([^}]+)\}/)![1]
  for (const property of ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height']) {
    expect(rule).toContain(`${property}: 104rpx`)
  }
  expect(rule).toContain('flex: none')
  expect(css.match(/\.page-header__back image\s*\{([^}]+)\}/)![1]).toContain('width: 104rpx')
  const html = renderToStaticMarkup(<PageHeader title='参数选择' onBack={vi.fn()} />)
  expect(html).toContain('style="top:14px"')
  expect(html).not.toContain('width:52px')
})
