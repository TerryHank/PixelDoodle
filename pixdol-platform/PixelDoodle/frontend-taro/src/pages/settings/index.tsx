import { useMemo, useState } from 'react'
import Taro from '@tarojs/taro'
import { Image, Input, ScrollView, Text, View } from '@tarojs/components'
import { buildPatternStateFromHistory } from '@/features/pixel-editor/history'
import { bleAdapter } from '@/adapters/ble'
import { V14PageShell } from '@/components/v14-page-shell'
import {
  createServerPatternShareToken,
  parsePatternShareToken,
  resolveServerPatternShareToken
} from '@/services/share-token'
import { getPrivateApiAccessToken } from '@/services/identity'
import {
  EXTERNAL_IMAGE_IMPORT_STORAGE_KEY,
  getXiaohongshuImageUrl,
  parseXiaohongshuShare
} from '@/services/xiaohongshu-service'
import { checkFirmware, type FirmwareInfo } from '@/services/app-management-service'
import { useDeviceStore } from '@/store/device-store'
import { useHistoryStore } from '@/store/history-store'
import { usePatternStore } from '@/store/pattern-store'
import { type AppLanguage, useUserStore } from '@/store/user-store'
import type { PatternHistoryEntry } from '@/types/community'
import './index.scss'

type SettingsSection = 'language' | 'permission' | 'device' | 'share-token' | 'disclaimer'

const SECTION_TITLES: Record<SettingsSection, string> = {
  language: '语言',
  permission: '权限检查',
  device: '设备信息',
  'share-token': '识别分享口令',
  disclaimer: '隐私说明与免责声明'
}

function currentSection(): SettingsSection {
  const section = Taro.getCurrentInstance().router?.params?.section
  return section && section in SECTION_TITLES ? section as SettingsSection : 'language'
}

function LanguageSettings() {
  const language = useUserStore((state) => state.language)
  const setLanguage = useUserStore((state) => state.setLanguage)
  const options: Array<{ value: AppLanguage; label: string; detail: string }> = [
    { value: 'zh-CN', label: '简体中文', detail: 'Chinese (Simplified)' },
    { value: 'en', label: 'English', detail: '英语' }
  ]
  return (
    <View className='settings-list'>
      {options.map((option) => (
        <View className={`settings-list__row ${language === option.value ? 'is-selected' : ''}`} key={option.value} onClick={() => {
          setLanguage(option.value)
          Taro.showToast({ title: '语言设置已保存', icon: 'success' })
          setTimeout(() => {
            if (typeof window !== 'undefined') window.location.reload()
            else void Taro.reLaunch({ url: '/pages/profile/index' })
          }, 350)
        }}>
          <View><Text>{option.label}</Text><Text>{option.detail}</Text></View>
          <Text className='settings-list__check'>{language === option.value ? '✓' : ''}</Text>
        </View>
      ))}
    </View>
  )
}

function PermissionSettings() {
  const isOnline = typeof navigator === 'undefined' || navigator.onLine
  const hasBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator
  const items = [
    { label: '蓝牙', detail: hasBluetooth ? '浏览器支持，连接时请求授权' : '当前浏览器不支持 Web Bluetooth', ready: hasBluetooth },
    { label: '相机/相册', detail: '选择图片时由系统请求授权', ready: typeof Taro.chooseImage === 'function' },
    { label: '本地存储', detail: '用于作品、豆仓和设置数据', ready: typeof Taro.setStorageSync === 'function' },
    { label: '网络', detail: isOnline ? '网络已连接' : '当前离线，仍可本地创作', ready: isOnline }
  ]
  return (
    <>
      <View className='settings-list'>
        {items.map((item) => (
          <View className='settings-list__row' key={item.label}>
            <View><Text>{item.label}</Text><Text>{item.detail}</Text></View>
            <Text className={item.ready ? 'settings-status is-ready' : 'settings-status'}>{item.ready ? '可用' : '待开启'}</Text>
          </View>
        ))}
      </View>
      <View className='v14-secondary-button' onClick={() => void Taro.redirectTo({ url: '/pages/home/index?openConnection=1' })}><Text>检查蓝牙并连接设备</Text></View>
      <View className='v14-secondary-button' onClick={() => void Taro.chooseImage({ count: 1, sourceType: ['album', 'camera'] }).then(() => Taro.showToast({ title: '图片权限可用', icon: 'success' })).catch(() => undefined)}><Text>检查相机/相册权限</Text></View>
    </>
  )
}

function DeviceSettings() {
  const targetDeviceUuid = useDeviceStore((state) => state.targetDeviceUuid)
  const connectionMode = useDeviceStore((state) => state.connectionMode)
  const bleConnectionStatus = useDeviceStore((state) => state.bleConnectionStatus)
  const bleCharacteristicStatus = useDeviceStore((state) => state.bleCharacteristicStatus)
  const wifiDevice = useDeviceStore((state) => state.registeredWifiDevice)
  const [status, setStatus] = useState<Awaited<ReturnType<NonNullable<typeof bleAdapter.readStatus>>> | null>(null)
  const [brightness, setBrightness] = useState('50')
  const [deviceName, setDeviceName] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [firmwareInfo, setFirmwareInfo] = useState<FirmwareInfo | null>(null)
  const isReady = bleConnectionStatus === 'connected' && bleCharacteristicStatus === 'ready'

  async function run(operation: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      await operation()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '设备操作失败')
    } finally {
      setBusy(false)
    }
  }

  function refreshStatus() {
    void run(async () => {
      if (!isReady || !bleAdapter.readStatus) throw new Error('请先连接设备')
      const next = await bleAdapter.readStatus()
      setStatus(next)
      setBrightness(String(next.brightness))
      setNotice('设备状态已刷新')
    })
  }

  function applyBrightness() {
    void run(async () => {
      if (!isReady || !bleAdapter.setBrightness) throw new Error('当前设备不支持亮度控制')
      const value = Number(brightness)
      if (!Number.isFinite(value) || value < 10 || value > 100) throw new Error('亮度请输入 10–100')
      await bleAdapter.setBrightness(value)
      setStatus((current) => current ? { ...current, brightness: Math.round(value) } : current)
      setNotice('亮度已同步到实体屏')
    })
  }

  function controlPower(enabled: boolean) {
    void run(async () => {
      if (!isReady || !bleAdapter.setScreenPower) throw new Error('当前设备不支持屏幕电源控制')
      await bleAdapter.setScreenPower(enabled)
      setNotice(enabled ? '实体屏已开启' : '实体屏已关闭')
    })
  }

  function clearHardware() {
    void run(async () => {
      if (!isReady || !bleAdapter.clearScreen) throw new Error('当前设备不支持硬件清屏')
      const result = await Taro.showModal({ title: '清除实体屏', content: '确定清除实体拼豆屏显示内容吗？' })
      if (!result.confirm) return
      await bleAdapter.clearScreen()
      setNotice('实体屏已清除')
    })
  }

  function rotateHardware() {
    void run(async () => {
      if (!isReady || !bleAdapter.setRotation) throw new Error('当前设备不支持硬件旋转')
      const next = ((((status?.rotationDegrees ?? 0) + 90) % 360) as 0 | 90 | 180 | 270)
      await bleAdapter.setRotation(next)
      setStatus((current) => current ? { ...current, rotationDegrees: next } : current)
      setNotice(`实体屏已旋转到 ${next}°`)
    })
  }

  function renameHardware() {
    void run(async () => {
      if (!targetDeviceUuid || !bleAdapter.renameDevice) throw new Error('请先连接设备')
      await bleAdapter.renameDevice(targetDeviceUuid, deviceName)
      setNotice('设备昵称已保存到当前小程序')
    })
  }

  function checkHardwareFirmware() {
    void run(async () => {
      if (status?.cid === undefined || status.pid === undefined) {
        throw new Error('请先刷新设备状态，获取 CID/PID')
      }
      const result = await checkFirmware({
        cid: status.cid,
        pid: status.pid,
        currentVersion: status.firmwareVersion
      })
      setFirmwareInfo(result)
      setNotice(result.available
        ? `发现固件 ${result.version}${result.mandatory ? '（必须升级）' : ''}`
        : '当前设备暂无可用固件更新')
    })
  }

  return (
    <>
      <View className='v14-panel device-info-card'>
        <View><Text>设备类型</Text><Text>{targetDeviceUuid ? '创物集拼豆显示板' : '未连接'}</Text></View>
        <View><Text>连接方式</Text><Text>{connectionMode === 'ble' ? 'BLE 蓝牙' : 'Wi-Fi'}</Text></View>
        <View><Text>设备编号</Text><Text>{targetDeviceUuid || '—'}</Text></View>
        <View><Text>连接状态</Text><Text>{bleConnectionStatus === 'connected' ? '已连接' : '未连接'}</Text></View>
        <View><Text>数据通道</Text><Text>{bleCharacteristicStatus === 'ready' ? '已就绪' : '未就绪'}</Text></View>
        <View><Text>Wi-Fi 地址</Text><Text>{wifiDevice?.ip || '—'}</Text></View>
        <View><Text>协议</Text><Text>{status?.protocol || '—'}</Text></View>
        <View><Text>板型</Text><Text>{status?.boardWidth ? `${status.boardWidth}×${status.boardHeight}` : '—'}</Text></View>
        <View><Text>固件版本</Text><Text>{status?.firmwareVersion || '—'}</Text></View>
        <View><Text>CID / PID</Text><Text>{status?.cid === undefined ? '—' : `${status.cid} / ${status.pid}`}</Text></View>
        <View><Text>亮度 / 旋转</Text><Text>{status ? `${status.brightness}% / ${status.rotationDegrees ?? 0}°` : '—'}</Text></View>
      </View>
      {notice ? <Text className='settings-status-message'>{notice}</Text> : null}
      <View className='v14-primary-button' onClick={() => void Taro.redirectTo({ url: '/pages/home/index?openConnection=1' })}><Text>连接设备</Text></View>
      <View className='v14-secondary-button' onClick={refreshStatus}><Text>{busy ? '处理中…' : '刷新实体设备状态'}</Text></View>
      <View className='v14-secondary-button' onClick={checkHardwareFirmware}><Text>检查设备固件</Text></View>
      {firmwareInfo?.available ? (
        <View className='v14-panel firmware-info-card'>
          <Text>最新版本：{firmwareInfo.version}</Text>
          <Text>{firmwareInfo.release_notes || '暂无更新说明'}</Text>
          <Text>固件已通过 SHA-256 固定；小程序端 JL OTA 传输需配套升级协议与固件包后启用。</Text>
        </View>
      ) : null}
      <View className='v14-panel device-control-card'>
        <Text>实体屏控制</Text>
        <View className='device-control-card__row'><View onClick={() => controlPower(true)}><Text>开屏</Text></View><View onClick={() => controlPower(false)}><Text>关屏</Text></View><View onClick={clearHardware}><Text>清屏</Text></View><View onClick={rotateHardware}><Text>旋转 90°</Text></View></View>
        <View className='device-control-card__input-row'><Input aria-label='实体屏亮度' type='number' value={brightness} onInput={(event) => setBrightness(event.detail.value)} /><View onClick={applyBrightness}><Text>设置亮度</Text></View></View>
        <View className='device-control-card__input-row'><Input aria-label='设备昵称' maxlength={20} placeholder='设备昵称' value={deviceName} onInput={(event) => setDeviceName(event.detail.value)} /><View onClick={renameHardware}><Text>保存昵称</Text></View></View>
      </View>
      <View className='v14-secondary-button' onClick={() => void Taro.navigateTo({ url: '/pages/account/index' })}><Text>打开设备与云端中心</Text></View>
    </>
  )
}

function ShareTokenSettings() {
  const [externalImages, setExternalImages] = useState<string[]>([])
  const [externalTitle, setExternalTitle] = useState('小红书素材')
  const addEntry = useHistoryStore((state) => state.addEntry)
  const entries = useHistoryStore((state) => state.entries)
  const [token, setToken] = useState('')
  const [entry, setEntry] = useState<PatternHistoryEntry | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function parse() {
    if (busy) return
    setBusy(true)
    try {
      if (token.includes('CWJ1.')) {
        setEntry(parsePatternShareToken(token))
        setExternalImages([])
        setNotice('分享口令识别成功')
      } else if (token.includes('HTAPP#')) {
        setEntry((await resolveServerPatternShareToken(token)).pattern)
        setExternalImages([])
        setNotice('分享口令识别成功')
      } else {
        const result = await parseXiaohongshuShare(token)
        setEntry(null)
        setExternalTitle(result.title)
        setExternalImages(result.images)
        setNotice(`已解析 ${result.images.length} 张小红书图片，请选择一张`)
      }
    } catch (error) {
      setEntry(null)
      setExternalImages([])
      setNotice(error instanceof Error ? error.message : '分享口令识别失败')
    } finally {
      setBusy(false)
    }
  }

  async function createToken() {
    if (busy) return
    const latest = entries[0]
    const accessToken = getPrivateApiAccessToken()
    if (!latest) return setNotice('请先保存一张本地图纸')
    if (!accessToken) return setNotice('请先登录账号再生成服务端分享口令')
    setBusy(true)
    try {
      const result = await createServerPatternShareToken(accessToken, latest)
      setToken(result.token)
      await Taro.setClipboardData({ data: result.token })
      setNotice(`分享口令已生成并复制，有效期至 ${new Date(result.expire_time).toLocaleDateString()}`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '分享口令生成失败')
    } finally {
      setBusy(false)
    }
  }

  async function paste() {
    const result = await Taro.getClipboardData().catch(() => null)
    if (result?.data) setToken(result.data)
  }

  async function importEntry() {
    if (!entry) return
    addEntry(entry)
    usePatternStore.setState(buildPatternStateFromHistory(entry))
    Taro.showToast({ title: '图纸已导入', icon: 'success' })
    await Taro.redirectTo({ url: '/pages/home/index' })
  }

  async function importExternalImage(imageUrl: string) {
    Taro.setStorageSync(EXTERNAL_IMAGE_IMPORT_STORAGE_KEY, {
      imageUrl,
      title: externalTitle
    })
    await Taro.redirectTo({ url: '/pages/home/index?externalImport=1' })
  }

  return (
    <View className='v14-panel share-token-card'>
      <Text className='share-token-card__lead'>支持本地 CWJ1、带有效期的 HTAPP 服务端分享口令，以及小红书链接/分享文本。</Text>
      <View className='v14-secondary-button' onClick={() => void createToken()}><Text>{busy ? '处理中…' : '为最近保存的图纸生成 HTAPP 分享口令'}</Text></View>
      <Input aria-label='分享口令' placeholder='CWJ1…' value={token} onInput={(event) => setToken(event.detail.value)} />
      <View className='share-token-card__actions'><View onClick={() => void paste()}><Text>粘贴</Text></View><View onClick={() => void parse()}><Text>{busy ? '识别中…' : '立即识别'}</Text></View></View>
      {notice ? <Text className='share-token-card__notice' role='status'>{notice}</Text> : null}
      {entry ? (
        <View className='share-token-result'>
          <Text>{entry.title}</Text>
          <Text>{entry.gridSize.width}×{entry.gridSize.height} · {entry.totalBeads} 颗 · {entry.colorSummary.length} 色</Text>
          <View className='v14-primary-button' onClick={() => void importEntry()}><Text>导入并编辑</Text></View>
        </View>
      ) : null}
      {externalImages.length ? (
        <View className='external-image-grid'>
          {externalImages.map((imageUrl, index) => (
            <View key={imageUrl} onClick={() => void importExternalImage(imageUrl)}>
              <Image mode='aspectFit' src={getXiaohongshuImageUrl(imageUrl)} />
              <Text>选择第 {index + 1} 张</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

function DisclaimerSettings() {
  return (
    <View className='v14-panel disclaimer-card'>
      <Text className='disclaimer-card__title'>创物集 DIY 拼豆隐私说明与免责声明</Text>
      <Text>微信登录仅向本应用服务端发送一次性登录凭证，由服务端向微信换取当前小程序用户的 OpenID，并用它建立本应用账号。</Text>
      <Text>本应用不向小程序返回 session_key 或微信 AppSecret，也不主动读取微信昵称、头像和手机号；头像、邮箱、手机号仅在用户主动操作时处理。</Text>
      <Text>1. 用户应确保上传、导入及分享的图片、文字和图纸合法合规，不侵犯第三方知识产权、肖像权、隐私权等合法权益。</Text>
      <Text>2. 作品默认仅保存在本机；好友分享与分享口令由用户主动发起，不提供公开作品列表、公开发布或公开评论服务。</Text>
      <Text>3. 本地创作、豆仓库存及设备配置默认保存在当前设备。卸载、清理浏览器数据或更换设备可能造成数据丢失，请及时导出备份。</Text>
      <Text>4. 蓝牙、Wi-Fi 与实体显示板功能受浏览器、微信版本、系统权限和硬件状态影响。发送图案前请确认设备型号和尺寸一致。</Text>
      <Text>5. 继续使用即表示您已阅读并同意本声明。</Text>
    </View>
  )
}

export default function SettingsPage() {
  const section = useMemo(currentSection, [])
  return (
    <V14PageShell title={SECTION_TITLES[section]} fallbackUrl='/pages/profile/index'>
      <ScrollView className='settings-page__scroll' scrollY>
        {section === 'language' ? <LanguageSettings /> : null}
        {section === 'permission' ? <PermissionSettings /> : null}
        {section === 'device' ? <DeviceSettings /> : null}
        {section === 'share-token' ? <ShareTokenSettings /> : null}
        {section === 'disclaimer' ? <DisclaimerSettings /> : null}
      </ScrollView>
    </V14PageShell>
  )
}
