import { useMemo, useState } from 'react'
import Taro from '@tarojs/taro'
import { Image, Input, ScrollView, Text, View } from '@tarojs/components'
import brandLogo from '@/assets/v13/home/logo.png'
import { closeV14Page, V14PageShell } from '@/components/v14-page-shell'
import {
  loginAccountByWechat,
  loginAccount,
  loginAccountByPhone,
  registerAccount,
  resetAccountPassword,
  sendAccountVerificationCode,
  uploadAccountAvatar
} from '@/services/account-service'
import { setPrivateApiAccessToken } from '@/services/identity'
import { useUserStore } from '@/store/user-store'
import { getRuntimeEnv } from '@/utils/runtime-env'
import './index.scss'

type AuthMode = 'login' | 'register'
type LoginType = 'wechat' | 'username' | 'phone'

function routeAfterAuth() {
  const next = Taro.getCurrentInstance().router?.params?.next
  const url = typeof next === 'string' && next.startsWith('/pages/')
    ? decodeURIComponent(next)
    : '/pages/profile/index'
  return Taro.redirectTo({ url })
}

export default function AuthPage() {
  const currentEnv = getRuntimeEnv()
  const isWeapp = currentEnv === 'weapp'
  const applyAuthenticatedUser = useUserStore((state) => state.applyAuthenticatedUser)
  const setAvatarPath = useUserStore((state) => state.setAvatarPath)
  const persistedAvatar = useUserStore((state) => state.avatarPath)
  const [mode, setMode] = useState<AuthMode>('login')
  const [loginType, setLoginType] = useState<LoginType>(isWeapp ? 'wechat' : 'username')
  const [username, setUsername] = useState('')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [agreement, setAgreement] = useState(false)
  const [avatarPath, setLocalAvatarPath] = useState(persistedAvatar)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetDestination, setResetDestination] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [resetPassword, setResetPassword] = useState('')

  const submitLabel = mode === 'register' ? '注册并登录' : '登录'
  const canSubmit = useMemo(() => {
    if (!agreement) return false
    if (loginType === 'wechat') return true
    if (loginType === 'phone') return /^1\d{10}$/.test(phone) && /^\d{6}$/.test(code)
    if (!/^[A-Za-z0-9]{5,20}$/.test(username) || password.length < 8) return false
    return mode === 'login' || password === confirmPassword
  }, [agreement, code, confirmPassword, loginType, mode, password, phone, username])

  async function chooseAvatar() {
    const result = await Taro.chooseImage({ count: 1, sourceType: ['album', 'camera'] }).catch(() => null)
    const path = result?.tempFilePaths?.[0]
    if (!path) return
    setLocalAvatarPath(path)
    setAvatarPath(path)
  }

  async function sendCode() {
    if (busy) return
    if (!/^1\d{10}$/.test(phone)) {
      setNotice('请输入正确的 11 位手机号')
      return
    }
    setBusy(true)
    try {
      const result = await sendAccountVerificationCode('sms', phone, 'login')
      setNotice(result.debug_code
        ? `验证码已生成，本地验收码：${result.debug_code}`
        : '验证码已发送，请在 10 分钟内完成登录')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '验证码发送失败')
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (busy) return
    if (!canSubmit) {
      setNotice('请完整填写信息，并阅读同意隐私说明与免责声明')
      return
    }
    setBusy(true)
    setNotice('')
    try {
      const result = loginType === 'phone'
        ? await loginAccountByPhone(phone, code)
        : loginType === 'wechat'
          ? await (async () => {
            const loginResult = await Taro.login()
            if (!loginResult.code) throw new Error('微信登录凭证获取失败，请重试')
            return loginAccountByWechat(loginResult.code)
          })()
        : mode === 'register'
          ? await registerAccount({ username, password, nickname: username })
          : await loginAccount(username, password)
      setPrivateApiAccessToken(result.access_token)
      const authenticatedUser = avatarPath
        ? await uploadAccountAvatar(result.access_token, avatarPath)
        : result.user
      applyAuthenticatedUser(authenticatedUser)
      Taro.showToast({ title: mode === 'register' ? '注册成功' : '登录成功', icon: 'success' })
      await routeAfterAuth()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '登录失败')
    } finally {
      setBusy(false)
    }
  }

  function resetChannel() {
    return resetDestination.includes('@') ? 'email' as const : 'sms' as const
  }

  async function sendResetCode() {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const result = await sendAccountVerificationCode(
        resetChannel(),
        resetDestination,
        'reset'
      )
      setNotice(result.debug_code
        ? `验证码已生成，本地验收码：${result.debug_code}`
        : '验证码已发送，请在 10 分钟内完成重置')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '验证码发送失败')
    } finally {
      setBusy(false)
    }
  }

  async function submitReset() {
    if (busy) return
    if (!/^\d{6}$/.test(resetCode) || resetPassword.length < 8) {
      setNotice('请输入 6 位验证码和至少 8 位的新密码')
      return
    }
    setBusy(true)
    setNotice('')
    try {
      await resetAccountPassword(
        resetChannel(),
        resetDestination,
        resetCode,
        resetPassword
      )
      setResetOpen(false)
      setPassword('')
      setNotice('密码已重置，请使用新密码登录')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '密码重置失败')
    } finally {
      setBusy(false)
    }
  }

  if (resetOpen) {
    return (
      <V14PageShell title='重置密码' onBack={() => {
        setResetOpen(false)
        setNotice('')
      }}>
        <View className='v14-panel auth-panel auth-reset-panel'>
          <View className='v14-field'>
            <Text className='v14-field__label'>手机号或邮箱</Text>
            <Input aria-label='重置账号' placeholder='输入已绑定的手机号或邮箱' value={resetDestination} onInput={(event) => setResetDestination(event.detail.value)} />
          </View>
          <View className='auth-code-row'>
            <View className='v14-field'>
              <Text className='v14-field__label'>验证码</Text>
              <Input aria-label='重置验证码' maxlength={6} type='number' value={resetCode} onInput={(event) => setResetCode(event.detail.value)} />
            </View>
            <View className='auth-code-button' onClick={() => void sendResetCode()}><Text>{busy ? '请稍候' : '获取验证码'}</Text></View>
          </View>
          <View className='v14-field'>
            <Text className='v14-field__label'>新密码</Text>
            <Input aria-label='重置新密码' password maxlength={128} placeholder='至少 8 位' value={resetPassword} onInput={(event) => setResetPassword(event.detail.value)} />
          </View>
          {notice ? <Text className='auth-notice' role='status'>{notice}</Text> : null}
          <View className='v14-primary-button' onClick={() => void submitReset()}><Text>{busy ? '处理中…' : '确认重置'}</Text></View>
        </View>
      </V14PageShell>
    )
  }

  return (
    <V14PageShell title='登录/注册' onBack={() => void closeV14Page('/pages/profile/index')}>
      <ScrollView className='auth-page__scroll' scrollY>
        <View className='auth-avatar' onClick={() => void chooseAvatar()}>
          <Image mode='aspectFill' src={avatarPath || brandLogo} />
          <View className='auth-avatar__camera'><Text>✦</Text></View>
        </View>

        <View className={`auth-type-switch ${isWeapp ? 'auth-type-switch--wechat' : ''}`}>
          {isWeapp ? <View className={loginType === 'wechat' ? 'is-active' : ''} onClick={() => setLoginType('wechat')}><Text>微信登录</Text></View> : null}
          <View className={loginType === 'username' ? 'is-active' : ''} onClick={() => setLoginType('username')}><Text>用户名登录</Text></View>
          <View className={loginType === 'phone' ? 'is-active' : ''} onClick={() => setLoginType('phone')}><Text>手机号登录</Text></View>
        </View>

        <View className='v14-panel auth-panel'>
          {loginType === 'wechat' ? (
            <View className='auth-wechat-panel'>
              <Text className='auth-wechat-panel__title'>使用当前微信身份快速登录</Text>
              <Text className='auth-wechat-panel__copy'>仅获取微信登录凭证，不读取微信昵称、头像或手机号。</Text>
            </View>
          ) : loginType === 'username' ? (
            <>
              <View className='v14-field'>
                <Text className='v14-field__label'>用户名</Text>
                <Input aria-label='用户名' maxlength={20} placeholder='字母和数字，5–20 位' value={username} onInput={(event) => setUsername(event.detail.value)} />
              </View>
              <View className='v14-field'>
                <Text className='v14-field__label'>{mode === 'register' ? '设置密码' : '密码'}</Text>
                <Input aria-label='密码' password maxlength={128} placeholder='至少 8 位' value={password} onInput={(event) => setPassword(event.detail.value)} />
              </View>
              {mode === 'register' ? (
                <View className='v14-field'>
                  <Text className='v14-field__label'>确认密码</Text>
                  <Input aria-label='确认密码' password maxlength={128} placeholder='再次输入密码' value={confirmPassword} onInput={(event) => setConfirmPassword(event.detail.value)} />
                </View>
              ) : null}
            </>
          ) : (
            <>
              <View className='v14-field'>
                <Text className='v14-field__label'>手机号</Text>
                <Input aria-label='手机号' maxlength={11} type='number' placeholder='输入手机号' value={phone} onInput={(event) => setPhone(event.detail.value)} />
              </View>
              <View className='auth-code-row'>
                <View className='v14-field'>
                  <Text className='v14-field__label'>验证码</Text>
                  <Input aria-label='验证码' maxlength={6} type='number' placeholder='6 位验证码' value={code} onInput={(event) => setCode(event.detail.value)} />
                </View>
                <View className='auth-code-button' onClick={() => void sendCode()}><Text>{busy ? '请稍候' : '获取验证码'}</Text></View>
              </View>
            </>
          )}

          <View className='auth-agreement' onClick={() => setAgreement(!agreement)}>
            <View className={agreement ? 'is-checked' : ''}><Text>{agreement ? '✓' : ''}</Text></View>
            <Text>我已阅读并同意</Text>
            <Text className='auth-agreement__link' onClick={(event) => {
              event.stopPropagation()
              void Taro.navigateTo({ url: '/pages/settings/index?section=disclaimer' })
            }}>《隐私说明与免责声明》</Text>
          </View>

          {notice ? <Text className='auth-notice' role='status'>{notice}</Text> : null}
          <View className={`v14-primary-button ${canSubmit && !busy ? '' : 'v14-primary-button--disabled'}`} onClick={() => void submit()}><Text>{busy ? '处理中…' : loginType === 'wechat' ? '微信登录' : submitLabel}</Text></View>
          {loginType !== 'wechat' ? (
            <View className='auth-mode-actions'>
              <Text onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? '没有账号？立即注册' : '已有账号？返回登录'}</Text>
              {mode === 'login' ? <Text onClick={() => {
                setResetOpen(true)
                setNotice('')
              }}>重置密码</Text> : null}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </V14PageShell>
  )
}
