import { useEffect, useRef } from 'react'
import Taro from '@tarojs/taro'
import { Image, ScrollView, Text, View } from '@tarojs/components'
import { AppTabBar } from '@/components/app-tab-bar'
import clearIcon from '@/assets/v14/profile/clear.png'
import deviceIcon from '@/assets/v14/profile/device.png'
import disclaimerIcon from '@/assets/v14/profile/disclaimer.png'
import languageIcon from '@/assets/v14/profile/language.png'
import loginAvatar from '@/assets/v14/profile/not-logged-in.png'
import appAvatar from '@/assets/v14/profile/app-avatar.png'
import chevronIcon from '@/assets/v14/profile/chevron.png'
import permissionIcon from '@/assets/v14/profile/permission.png'
import shareCodeIcon from '@/assets/v14/profile/share-code.png'
import updateIcon from '@/assets/v14/profile/update.png'
import { bleAdapter } from '@/adapters/ble'
import { useDeviceStore } from '@/store/device-store'
import { useUserStore } from '@/store/user-store'
import { getAccountProfile } from '@/services/account-service'
import {
  clearPrivateApiAccessToken,
  getPrivateApiAccessToken
} from '@/services/identity'
import { activateAppLicense } from '@/services/app-management-service'
import './index.scss'
import { getPageContentStyle } from '@/utils/page-chrome'

interface ProfileMenuItem {
  key: string
  label: string
  icon: string
  showChevron?: boolean
  trailing?: string
  onClick: () => void | Promise<void>
}

export default function ProfilePage() {
  const isLoggedIn = useUserStore((state) => state.isLoggedIn)
  const nickname = useUserStore((state) => state.nickname)
  const avatarPath = useUserStore((state) => state.avatarPath)
  const applyAuthenticatedUser = useUserStore((state) => state.applyAuthenticatedUser)
  const logout = useUserStore((state) => state.logout)
  const bleConnectionStatus = useDeviceStore((state) => state.bleConnectionStatus)
  const bleCharacteristicStatus = useDeviceStore((state) => state.bleCharacteristicStatus)
  const licenseTapRef = useRef({ count: 0, lastAt: 0 })

  useEffect(() => {
    if (!isLoggedIn) return
    const token = getPrivateApiAccessToken()
    if (!token) {
      logout()
      return
    }
    void getAccountProfile(token)
      .then(applyAuthenticatedUser)
      .catch(() => {
        clearPrivateApiAccessToken()
        logout()
      })
  }, [applyAuthenticatedUser, isLoggedIn, logout])

  async function handleClearScreen() {
    if (
      bleConnectionStatus !== 'connected' ||
      bleCharacteristicStatus !== 'ready' ||
      !bleAdapter.clearScreen
    ) {
      Taro.showToast({ title: '请先连接支持硬件清屏的 PDD 设备', icon: 'none' })
      return
    }
    const result = await Taro.showModal({
      title: '清除实体屏',
      content: '将清除已连接实体拼豆屏的显示内容，本地作品不会删除。是否继续？',
      confirmText: '清空',
      confirmColor: '#b86116'
    })
    if (!result.confirm) return
    try {
      await bleAdapter.clearScreen()
      Taro.showToast({ title: '实体屏已清除', icon: 'success' })
    } catch (error) {
      Taro.showToast({ title: error instanceof Error ? error.message : '硬件清屏失败', icon: 'none' })
    }
  }

  function handleUpdate() {
    if (typeof Taro.getUpdateManager !== 'function') {
      Taro.showToast({ title: '当前已是最新版本', icon: 'none' })
      return
    }
    const updateManager = Taro.getUpdateManager()
    updateManager.onCheckForUpdate((result) => {
      Taro.showToast({
        title: result.hasUpdate ? '发现新版本，下载后将提示重启' : '当前已是最新版本',
        icon: 'none'
      })
    })
  }

  async function handleHiddenLicenseTap() {
    const now = Date.now()
    const previous = licenseTapRef.current
    const count = now - previous.lastAt <= 2_000 ? previous.count + 1 : 1
    licenseTapRef.current = { count, lastAt: now }
    if (count < 5) return
    licenseTapRef.current = { count: 0, lastAt: 0 }
    const token = getPrivateApiAccessToken()
    if (!isLoggedIn || !token) {
      Taro.showToast({ title: '请先登录账号', icon: 'none' })
      return
    }
    const result = await Taro.showModal({
      title: 'License Key',
      content: '',
      editable: true,
      placeholderText: '请输入 License Key'
    })
    if (!result.confirm || !result.content?.trim()) return
    try {
      await activateAppLicense(token, result.content)
      Taro.showToast({ title: 'License 已激活', icon: 'success' })
    } catch (error) {
      Taro.showToast({
        title: error instanceof Error ? error.message : 'License 激活失败',
        icon: 'none'
      })
    }
  }

  const menuItems: ProfileMenuItem[] = [
    { key: 'language', label: '语言', icon: languageIcon, showChevron: true, onClick: () => Taro.navigateTo({ url: '/pages/settings/index?section=language' }) },
    { key: 'clear', label: '清空屏幕', icon: clearIcon, onClick: handleClearScreen },
    {
      key: 'device',
      label: '设备信息',
      icon: deviceIcon,
      showChevron: true,
      onClick: () => Taro.navigateTo({ url: '/pages/settings/index?section=device' })
    },
    {
      key: 'share-code',
      label: '识别分享口令',
      icon: shareCodeIcon,
      showChevron: true,
      onClick: () => Taro.navigateTo({ url: '/pages/settings/index?section=share-token' })
    },
    {
      key: 'permission',
      label: '权限检查',
      icon: permissionIcon,
      showChevron: true,
      onClick: () => Taro.navigateTo({ url: '/pages/settings/index?section=permission' })
    },
    {
      key: 'disclaimer',
      label: '免责声明',
      icon: disclaimerIcon,
      showChevron: true,
      onClick: () => Taro.navigateTo({ url: '/pages/settings/index?section=disclaimer' })
    },
    { key: 'update', label: '检查更新', icon: updateIcon, trailing: 'V14.3.45', onClick: handleUpdate }
  ]

  return (
    <View className='profile-page'>
      <ScrollView className='profile-page__scroll' scrollY>
        <View className='profile-page__content' style={getPageContentStyle()}>
          <View
            className='profile-login'
            onClick={() => void Taro.navigateTo({ url: isLoggedIn ? '/pages/user-profile/index' : '/pages/auth/index' })}
          >
            <Image
              className='profile-login__avatar'
              mode='aspectFill'
              src={avatarPath || (isLoggedIn ? appAvatar : loginAvatar)}
              onClick={(event) => {
                event.stopPropagation()
                void handleHiddenLicenseTap()
              }}
            />
            <Text className='profile-login__text'>{isLoggedIn ? nickname : '登录/注册'}</Text>
          </View>

          <View className='profile-menu'>
            {menuItems.map((item) => (
              <View
                key={item.key}
                className='profile-menu__item'
                hoverClass='profile-menu__item--hover'
                onClick={() => void item.onClick()}
              >
                <Image className='profile-menu__icon' mode='aspectFit' src={item.icon} />
                <Text className='profile-menu__label'>{item.label}</Text>
                {item.trailing ? (
                  <Text className='profile-menu__trailing'>{item.trailing}</Text>
                ) : item.showChevron ? (
                  <Image className='profile-menu__chevron' mode='aspectFit' src={chevronIcon} />
                ) : null}
              </View>
            ))}
          </View>

          <View className='profile-disclaimer-link' onClick={() => void Taro.navigateTo({ url: '/pages/settings/index?section=disclaimer' })}>
            <Text>已阅读并同意《隐私说明与免责声明》</Text>
          </View>
        </View>
      </ScrollView>
      <AppTabBar current='profile' />
    </View>
  )
}
