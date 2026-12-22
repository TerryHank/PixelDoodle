import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestJson = vi.hoisted(() => vi.fn())
const uploadFile = vi.hoisted(() => vi.fn())

vi.mock('../http', () => ({ requestJson }))
vi.mock('../env', () => ({ getApiBaseUrl: () => 'https://api.example.com' }))
vi.mock('@tarojs/taro', () => ({ default: { uploadFile } }))

import {
  bindAccountContact,
  deactivateAccount,
  loginAccount,
  loginAccountByWechat,
  registerAccount,
  sendAccountVerificationCode,
  uploadAccountAvatar,
  updateAccountPassword
} from '../account-service'

describe('account service API contract', () => {
  beforeEach(() => {
    requestJson.mockReset()
    uploadFile.mockReset()
  })

  it('uses first-party registration and login endpoints', async () => {
    requestJson.mockResolvedValue({})
    await registerAccount({ username: 'creator01', password: 'password-01' })
    await loginAccount('creator01', 'password-01')
    expect(requestJson.mock.calls).toEqual([
      ['/api/auth/register', { method: 'POST', data: { username: 'creator01', password: 'password-01' } }],
      ['/api/auth/login', { method: 'POST', data: { username: 'creator01', password: 'password-01' } }]
    ])
  })

  it('sends the one-time WeChat login code to the server', async () => {
    requestJson.mockResolvedValue({})
    await loginAccountByWechat('wx-login-code')
    expect(requestJson).toHaveBeenCalledWith('/api/auth/wechat-login', {
      method: 'POST',
      data: { code: 'wx-login-code' }
    })
  })

  it('keeps verification, binding, password and deactivation authenticated', async () => {
    requestJson.mockResolvedValue({})
    await sendAccountVerificationCode('email', 'bear@example.com', 'bind')
    await bindAccountContact('token-1', 'email', 'bear@example.com', '123456')
    await updateAccountPassword('token-1', 'old-password', 'new-password')
    await deactivateAccount('token-1', 'creator01')

    expect(requestJson.mock.calls[0][0]).toBe('/api/email/send-code')
    expect(requestJson.mock.calls[1][1].header).toEqual({ authorization: 'Bearer token-1' })
    expect(requestJson.mock.calls[2][1].data).toEqual({
      old_password: 'old-password',
      new_password: 'new-password'
    })
    expect(requestJson.mock.calls[3][0]).toBe('/api/me/deactivate')
  })

  it('uploads the selected avatar with bearer authentication', async () => {
    uploadFile.mockResolvedValue({
      statusCode: 200,
      data: JSON.stringify({ id: 'user-1', avatar_url: 'https://cdn.example/avatar.png' })
    })
    await expect(uploadAccountAvatar('token-1', 'wxfile://avatar.png')).resolves.toMatchObject({
      avatar_url: 'https://cdn.example/avatar.png'
    })
    expect(uploadFile).toHaveBeenCalledWith({
      url: 'https://api.example.com/api/me/avatar',
      filePath: 'wxfile://avatar.png',
      name: 'file',
      header: { authorization: 'Bearer token-1' }
    })
  })
})
