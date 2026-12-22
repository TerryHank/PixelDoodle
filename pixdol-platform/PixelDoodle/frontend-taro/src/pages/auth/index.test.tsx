import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tarojs/taro', () => ({
  default: {
    getEnv: () => 'WEAPP',
    getCurrentInstance: () => ({ router: { params: {} } }),
    navigateTo: vi.fn(),
    redirectTo: vi.fn(),
    showToast: vi.fn(),
    chooseImage: vi.fn()
  }
}))

vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) =>
    ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      createElement(tag, props, children)
  return {
    Image: component('img'),
    Input: component('input'),
    ScrollView: component('div'),
    Text: component('span'),
    View: component('div')
  }
})

vi.mock('@/components/v14-page-shell', () => ({
  V14PageShell: ({ children }: { children?: ReactNode }) => <main>{children}</main>,
  closeV14Page: vi.fn()
}))

vi.mock('@/services/account-service', () => ({
  loginAccount: vi.fn(),
  loginAccountByPhone: vi.fn(),
  loginAccountByWechat: vi.fn(),
  registerAccount: vi.fn(),
  resetAccountPassword: vi.fn(),
  sendAccountVerificationCode: vi.fn(),
  uploadAccountAvatar: vi.fn()
}))

vi.mock('@/services/identity', () => ({ setPrivateApiAccessToken: vi.fn() }))
vi.mock('@/store/user-store', () => ({
  useUserStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
    applyAuthenticatedUser: vi.fn(),
    setAvatarPath: vi.fn(),
    avatarPath: ''
  })
}))

import AuthPage from './index'

describe('WeChat mini-program authentication', () => {
  it('shows WeChat login first without requesting profile data', () => {
    const html = renderToStaticMarkup(<AuthPage />)

    expect(html).toContain('微信登录')
    expect(html).toContain('使用当前微信身份快速登录')
    expect(html).toContain('仅获取微信登录凭证')
    expect(html).not.toContain('getUserProfile')
  })
})
