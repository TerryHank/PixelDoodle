import Taro from '@tarojs/taro'
import { requestJson } from './http'
import { getApiBaseUrl } from './env'

export interface AccountUser {
  id: string
  username: string
  nickname: string
  avatar_url: string
  email: string
  phone: string
  active: boolean
  created_at: string
  updated_at: string
}

export interface AccountAuthResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: AccountUser
}

export interface VerificationCodeResponse {
  sent: boolean
  expires_in: number
  debug_code?: string
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` }
}

export function registerAccount(input: {
  username: string
  password: string
  nickname?: string
}) {
  return requestJson<AccountAuthResponse>('/api/auth/register', {
    method: 'POST',
    data: input
  })
}

export function loginAccount(username: string, password: string) {
  return requestJson<AccountAuthResponse>('/api/auth/login', {
    method: 'POST',
    data: { username, password }
  })
}

export function loginAccountByPhone(phone: string, code: string) {
  return requestJson<AccountAuthResponse>('/api/auth/login-by-phone', {
    method: 'POST',
    data: { phone, code }
  })
}

export function loginAccountByWechat(code: string) {
  return requestJson<AccountAuthResponse>('/api/auth/wechat-login', {
    method: 'POST',
    data: { code }
  })
}

export function sendAccountVerificationCode(
  channel: 'sms' | 'email',
  destination: string,
  purpose: 'login' | 'bind' | 'reset'
) {
  return requestJson<VerificationCodeResponse>(
    `/api/${channel === 'sms' ? 'sms' : 'email'}/send-code`,
    {
      method: 'POST',
      data: { destination, purpose }
    }
  )
}

export function getAccountProfile(token: string) {
  return requestJson<AccountUser>('/api/me', { header: bearer(token) })
}

export function updateAccountNickname(token: string, nickname: string) {
  return requestJson<AccountUser>('/api/me/nickname', {
    method: 'PUT',
    header: bearer(token),
    data: { nickname }
  })
}

export async function uploadAccountAvatar(token: string, filePath: string) {
  const response = await Taro.uploadFile({
    url: `${getApiBaseUrl()}/api/me/avatar`,
    filePath,
    name: 'file',
    header: bearer(token)
  })
  let data: unknown = response.data
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data)
    } catch {
      throw new Error('头像服务返回了无效数据')
    }
  }
  if (response.statusCode >= 400) {
    const detail = data && typeof data === 'object' && 'detail' in data
      ? String((data as { detail?: unknown }).detail || '')
      : ''
    throw new Error(detail || `头像上传失败（${response.statusCode}）`)
  }
  return data as AccountUser
}

export function bindAccountContact(
  token: string,
  channel: 'sms' | 'email',
  destination: string,
  code: string
) {
  return requestJson<AccountUser>(
    `/api/${channel === 'sms' ? 'phone' : 'email'}/bind`,
    {
      method: 'POST',
      header: bearer(token),
      data: { destination, code }
    }
  )
}

export function updateAccountPassword(
  token: string,
  oldPassword: string,
  newPassword: string
) {
  return requestJson<{ success: boolean }>('/api/me/password', {
    method: 'PUT',
    header: bearer(token),
    data: { old_password: oldPassword, new_password: newPassword }
  })
}

export function resetAccountPassword(
  channel: 'sms' | 'email',
  destination: string,
  code: string,
  newPassword: string
) {
  return requestJson<{ success: boolean }>(
    `/api/auth/${channel === 'sms' ? 'forgot-password-by-phone' : 'forgot-password'}/reset`,
    {
      method: 'POST',
      data: { destination, code, new_password: newPassword }
    }
  )
}

export function deactivateAccount(token: string, usernameConfirmation: string) {
  return requestJson<{ success: boolean }>('/api/me/deactivate', {
    method: 'POST',
    header: bearer(token),
    data: { username_confirmation: usernameConfirmation }
  })
}

export function logoutAccount(token: string) {
  return requestJson<{ success: boolean }>('/api/auth/logout', {
    method: 'POST',
    header: bearer(token)
  })
}
