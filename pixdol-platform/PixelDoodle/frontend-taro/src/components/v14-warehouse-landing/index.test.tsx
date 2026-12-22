// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) => ({ children, mode: _mode, hoverClass: _hover, ...props }: any) => createElement(tag, props, children)
  return { Image: component('img'), Text: component('span'), View: component('div') }
})
import { V14WarehouseLanding } from './index'

it('does not reserve a blank hero area until its image loads, and recovers on image failure', async () => {
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => root.render(<V14WarehouseLanding onFeature={vi.fn()} onLogin={vi.fn()} />))
    expect(container.querySelector('.v14-warehouse-landing--compact')).not.toBeNull()
    const hero = container.querySelector('.v14-warehouse-landing__hero')!
    await act(async () => { hero.dispatchEvent(new Event('load')) })
    expect(container.querySelector('.v14-warehouse-landing--compact')).toBeNull()
    await act(async () => { hero.dispatchEvent(new Event('error')) })
    expect(container.querySelector('.v14-warehouse-landing--compact')).not.toBeNull()
    expect(container.querySelectorAll('.v14-warehouse-feature')).toHaveLength(3)
  } finally {
    await act(async () => root.unmount())
  }
})
