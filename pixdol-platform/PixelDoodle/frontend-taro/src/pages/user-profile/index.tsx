import { useState } from 'react'
import Taro from '@tarojs/taro'
import { Image, Input, ScrollView, Text, View } from '@tarojs/components'
import appAvatar from '@/assets/v14/profile/app-avatar.png'
import chevronIcon from '@/assets/v14/profile/chevron.png'
import { closeV14Page, V14PageShell } from '@/components/v14-page-shell'
import {
  bindAccountContact,
  deactivateAccount,
  logoutAccount,
  sendAccountVerificationCode,
  updateAccountNickname,
  updateAccountPassword,
  uploadAccountAvatar
} from '@/services/account-service'
import {
  clearPrivateApiAccessToken,
  getPrivateApiAccessToken
} from '@/services/identity'
import { useUserStore } from '@/store/user-store'
import './index.scss'

type ProfileScreen = 'main' | 'nickname' | 'email' | 'phone' | 'password' | 'deactivate'

const TITLES: Record<ProfileScreen, string> = {
  main: '个人资料',
  nickname: '修改昵称',
  email: '绑定邮箱',
  phone: '绑定手机',
  password: '修改密码',
  deactivate: '注销账号'
}

export default function UserProfilePage() {
  const user = useUserStore()
  const [screen, setScreen] = useState<ProfileScreen>('main')
  const [value, setValue] = useState('')
  const [code, setCode] = useState('')
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  function open(next: ProfileScreen, initial = '') {
    setScreen(next)
    setValue(initial)
    setCode('')
    setNotice('')
  }

  function back() {
    if (screen !== 'main') {
      setScreen('main')
      return
    }
    void closeV14Page('/pages/profile/index')
  }

  async function chooseAvatar() {
    const result = await Taro.chooseImage({ count: 1, sourceType: ['album', 'camera'] }).catch(() => null)
    const path = result?.tempFilePaths?.[0]
    if (!path) return
    setBusy(true)
    setNotice('')
    try {
      const updated = await uploadAccountAvatar(requireToken(), path)
      user.applyAuthenticatedUser(updated)
      Taro.showToast({ title: '头像已同步', icon: 'success' })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '头像上传失败')
    } finally {
      setBusy(false)
    }
  }

  function requireToken() {
    const token = getPrivateApiAccessToken()
    if (!token) throw new Error('登录状态已失效，请重新登录')
    return token
  }

  async function sendBindingCode() {
    if (busy || (screen !== 'email' && screen !== 'phone')) return
    setBusy(true)
    setNotice('')
    try {
      const result = await sendAccountVerificationCode(
        screen === 'phone' ? 'sms' : 'email',
        value,
        'bind'
      )
      setNotice(result.debug_code
        ? `验证码已生成，本地验收码：${result.debug_code}`
        : '验证码已发送，请在 10 分钟内完成绑定')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '验证码发送失败')
    } finally {
      setBusy(false)
    }
  }

  async function saveValue() {
    if (busy) return
    const normalized = value.trim()
    setBusy(true)
    setNotice('')
    try {
      let updated
    if (screen === 'nickname') {
        if (!normalized || normalized.length > 30) throw new Error('昵称长度应为 1–30 个字符')
        updated = await updateAccountNickname(requireToken(), normalized)
    } else if (screen === 'email') {
        if (!/^\S+@\S+\.\S+$/.test(normalized) || !/^\d{6}$/.test(code)) throw new Error('请输入正确邮箱和 6 位验证码')
        updated = await bindAccountContact(requireToken(), 'email', normalized, code)
    } else if (screen === 'phone') {
        if (!/^1\d{10}$/.test(normalized) || !/^\d{6}$/.test(code)) throw new Error('请输入正确手机号和 6 位验证码')
        updated = await bindAccountContact(requireToken(), 'sms', normalized, code)
    }
      if (updated) user.applyAuthenticatedUser(updated)
    Taro.showToast({ title: '保存成功', icon: 'success' })
    setScreen('main')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  async function savePassword() {
    if (busy) return
    if (oldPassword.length < 8) return setNotice('请输入当前密码')
    if (newPassword.length < 8 || newPassword !== confirmPassword) return setNotice('新密码至少 8 位且两次输入必须一致')
    setBusy(true)
    setNotice('')
    try {
      await updateAccountPassword(requireToken(), oldPassword, newPassword)
    setOldPassword('')
    setNewPassword('')
    setConfirmPassword('')
    Taro.showToast({ title: '密码已更新', icon: 'success' })
    setScreen('main')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '密码修改失败')
    } finally {
      setBusy(false)
    }
  }

  async function deactivate() {
    if (busy) return
    if (value.trim() !== user.username) return setNotice('请输入当前用户名确认注销')
    setBusy(true)
    setNotice('')
    try {
      await deactivateAccount(requireToken(), value)
      clearPrivateApiAccessToken()
      user.deactivate()
      Taro.showToast({ title: '账号已注销', icon: 'success' })
      await Taro.redirectTo({ url: '/pages/profile/index' })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '账号注销失败')
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    if (busy) return
    setBusy(true)
    const token = getPrivateApiAccessToken()
    try {
      if (token) await logoutAccount(token)
    } catch {} finally {
      clearPrivateApiAccessToken()
      user.logout()
      setBusy(false)
      await Taro.redirectTo({ url: '/pages/profile/index' })
    }
  }

  if (screen !== 'main') {
    return (
      <V14PageShell title={TITLES[screen]} onBack={back}>
        <View className='v14-panel profile-form'>
          {screen === 'deactivate' ? (
            <>
              <View className='profile-warning'>
                <Text className='profile-warning__icon'>!</Text>
                <View><Text>注销后无法恢复</Text><Text>本地账号资料会被清除；本地作品和豆仓库存仍保留在当前设备。</Text></View>
              </View>
              <View className='v14-field'><Text className='v14-field__label'>输入用户名「{user.username}」确认</Text><Input aria-label='注销确认用户名' value={value} onInput={(event) => setValue(event.detail.value)} /></View>
              {notice ? <Text className='profile-form__notice'>{notice}</Text> : null}
              <View className='v14-danger-button' onClick={() => void deactivate()}><Text>{busy ? '处理中…' : '永久注销账号'}</Text></View>
            </>
          ) : screen === 'password' ? (
            <>
              <View className='v14-field'><Text className='v14-field__label'>当前密码</Text><Input aria-label='当前密码' password value={oldPassword} onInput={(event) => setOldPassword(event.detail.value)} /></View>
              <View className='v14-field'><Text className='v14-field__label'>新密码</Text><Input aria-label='新密码' password value={newPassword} onInput={(event) => setNewPassword(event.detail.value)} /></View>
              <View className='v14-field'><Text className='v14-field__label'>确认新密码</Text><Input aria-label='确认新密码' password value={confirmPassword} onInput={(event) => setConfirmPassword(event.detail.value)} /></View>
              {notice ? <Text className='profile-form__notice'>{notice}</Text> : null}
              <View className='v14-primary-button' onClick={() => void savePassword()}><Text>{busy ? '处理中…' : '确认修改'}</Text></View>
            </>
          ) : (
            <>
              <View className='v14-field'>
                <Text className='v14-field__label'>{screen === 'nickname' ? '昵称' : screen === 'email' ? '邮箱' : '手机号'}</Text>
                <Input
                  aria-label={screen === 'nickname' ? '昵称' : screen === 'email' ? '邮箱' : '手机号'}
                  maxlength={screen === 'nickname' ? 30 : 60}
                  type={screen === 'phone' ? 'number' : 'text'}
                  value={value}
                  onInput={(event) => setValue(event.detail.value)}
                />
              </View>
              {screen === 'email' || screen === 'phone' ? (
                <View className='profile-code-row'>
                  <Input aria-label='绑定验证码' maxlength={6} type='number' placeholder='6 位验证码' value={code} onInput={(event) => setCode(event.detail.value)} />
                  <View onClick={() => void sendBindingCode()}><Text>{busy ? '请稍候' : '获取验证码'}</Text></View>
                </View>
              ) : null}
              {notice ? <Text className='profile-form__notice'>{notice}</Text> : null}
              <View className='v14-primary-button' onClick={() => void saveValue()}><Text>{busy ? '处理中…' : '确认保存'}</Text></View>
            </>
          )}
        </View>
      </V14PageShell>
    )
  }

  const rows = [
    { key: 'avatar', label: '头像', value: '', action: chooseAvatar },
    { key: 'username', label: '用户名', value: user.username, action: undefined },
    { key: 'nickname', label: '昵称', value: user.nickname, action: () => open('nickname', user.nickname) },
    { key: 'email', label: '邮箱', value: user.email || '未绑定', action: () => open('email', user.email) },
    { key: 'phone', label: '手机', value: user.phone || '未绑定', action: () => open('phone', user.phone) },
    { key: 'password', label: '修改密码', value: '', action: () => open('password') },
    { key: 'deactivate', label: '注销账号', value: '', action: () => open('deactivate') }
  ]

  return (
    <V14PageShell title='个人资料' onBack={back}>
      <ScrollView className='user-profile__scroll' scrollY>
        <View className='user-profile__rows'>
          {rows.map((row) => (
            <View className={`user-profile__row user-profile__row--${row.key}`} key={row.key} onClick={() => void row.action?.()}>
              <Text>{row.label}</Text>
              <View>
                {row.key === 'avatar' ? <Image mode='aspectFill' src={user.avatarPath || appAvatar} /> : <Text>{row.value}</Text>}
                {row.action ? <Image className='user-profile__chevron-image' mode='aspectFit' src={chevronIcon} /> : null}
              </View>
            </View>
          ))}
        </View>
        <View className='v14-primary-button' onClick={() => void logout()}><Text>{busy ? '退出中…' : '退出登录'}</Text></View>
      </ScrollView>
    </V14PageShell>
  )
}
