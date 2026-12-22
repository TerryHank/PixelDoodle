import { useState } from 'react'
import { Image, Input, Text, View } from '@tarojs/components'
import type { BleKnownDevice } from '@/adapters/ble/types'
import backIcon from '@/assets/v13/device-connection/back.png'
import cancelIcon from '@/assets/v13/device-connection/cancel.png'
import editIcon from '@/assets/v13/device-connection/edit.png'
import refreshIcon from '@/assets/v13/device-connection/refresh.png'
import submitIcon from '@/assets/v13/device-connection/submit.png'
import switchOffIcon from '@/assets/v13/device-connection/switch-off.png'
import switchOnIcon from '@/assets/v13/device-connection/switch-on.png'
import './index.scss'

export interface PairSheetBleOption extends BleKnownDevice {
  meta: string
  connected: boolean
}

export interface PairSheetProps {
  visible: boolean
  topInset?: number
  bleAvailable: boolean
  bleConnectionStatus: 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error'
  statusMessage: string
  statusTone: 'default' | 'ready' | 'connected'
  devices: PairSheetBleOption[]
  isScanning: boolean
  scanError?: string
  onClose: () => void
  onSelectDevice: (deviceKey: string) => void
  onAddDevice: () => void
  onRenameDevice?: (deviceKey: string, name: string) => Promise<void> | void
}

export function PairSheet({
  visible,
  topInset = 80,
  bleAvailable,
  bleConnectionStatus,
  statusMessage,
  statusTone,
  devices,
  isScanning,
  scanError = '',
  onClose,
  onSelectDevice,
  onAddDevice,
  onRenameDevice
}: PairSheetProps) {
  const [editingDevice, setEditingDevice] = useState<PairSheetBleOption | null>(null)
  const [editingName, setEditingName] = useState('')
  const [isRenaming, setIsRenaming] = useState(false)

  if (!visible) {
    return null
  }

  function beginRename(device: PairSheetBleOption) {
    if (!onRenameDevice) return
    setEditingDevice(device)
    setEditingName(device.name || device.uuid || '拼豆板')
  }

  async function submitRename() {
    const normalized = editingName.trim()
    if (!editingDevice || !normalized || !onRenameDevice || isRenaming) return
    setIsRenaming(true)
    try {
      await onRenameDevice(editingDevice.key, normalized)
      setEditingDevice(null)
    } finally {
      setIsRenaming(false)
    }
  }

  const emptyTitle = !bleAvailable
    ? '当前环境不支持蓝牙'
    : isScanning
      ? '正在搜索拼豆设备…'
      : scanError ? '蓝牙搜索失败' : '暂未发现拼豆板设备'
  const emptyHint = scanError || (!bleAvailable
    ? '请在支持微信蓝牙的小程序环境中使用设备连接功能'
    : '点击右上角刷新按钮，搜索拼豆设备')

  return (
    <View
      className='pair-sheet'
      style={{ paddingTop: `max(12vh, ${topInset}px)` }}
      role='dialog'
      aria-modal='true'
      aria-label='设备连接'
    >
      <View className='pair-sheet__mask' aria-label='关闭设备连接' onClick={onClose} />
      <View className='pair-sheet__panel'>
        <View className='pair-sheet__toolbar'>
          <Image className='pair-sheet__back' mode='aspectFit' src={backIcon} aria-label='返回' onClick={onClose} />
          <Text className='pair-sheet__title'>设备连接</Text>
          <Image
            className={`pair-sheet__refresh${isScanning ? ' is-scanning' : ''}${
              isScanning || bleConnectionStatus === 'connecting' ? ' is-disabled' : ''
            }`}
            mode='aspectFit'
            src={refreshIcon}
            aria-label='刷新设备列表'
            onClick={isScanning || bleConnectionStatus === 'connecting' ? undefined : onAddDevice}
          />
        </View>

        <View className='pair-sheet__content'>
          <Text className={`pair-sheet__status pair-sheet__status--${statusTone}`}>
            {statusMessage}
          </Text>

          <View className='pair-sheet__device-list'>
            {devices.length === 0 ? (
              <View className='pair-sheet__empty'>
                <Text className='pair-sheet__empty-title'>{emptyTitle}</Text>
                <Text className='pair-sheet__empty-hint'>{emptyHint}</Text>
              </View>
            ) : (
              devices.map((device) => (
                <View
                  key={device.key}
                  className={`pair-sheet__device${device.connected ? ' is-connected' : ''}`}
                  role='radio'
                  aria-checked={device.connected ? 'true' : 'false'}
                  onClick={() => onSelectDevice(device.key)}
                >
                  <View className='pair-sheet__device-copy'>
                    <View className='pair-sheet__device-name-row'>
                      <Text className='pair-sheet__device-name'>{device.name || device.uuid || '拼豆板'}</Text>
                      {onRenameDevice ? (
                        <Image
                          className='pair-sheet__edit'
                          mode='aspectFit'
                          src={editIcon}
                          aria-label={`编辑 ${device.name || device.uuid || '拼豆板'} 名称`}
                          onClick={(event) => {
                            event.stopPropagation()
                            beginRename(device)
                          }}
                        />
                      ) : null}
                    </View>
                    <Text className='pair-sheet__device-meta'>{device.meta}</Text>
                  </View>
                  <Image
                    className='pair-sheet__switch'
                    mode='aspectFit'
                    src={device.connected ? switchOnIcon : switchOffIcon}
                    alt={device.connected ? '已连接' : '未连接'}
                  />
                </View>
              ))
            )}
          </View>

          <Text className='pair-sheet__footnote'>点击设备右侧开关连接或断开；点击铅笔可编辑本机显示名称。</Text>
        </View>

        {editingDevice ? (
          <View className='pair-sheet__rename-layer'>
            <View className='pair-sheet__rename-dialog'>
              <Text className='pair-sheet__rename-title'>编辑设备名称</Text>
              <Input
                className='pair-sheet__rename-input'
                aria-label='设备名称'
                maxlength={20}
                value={editingName}
                placeholder='请输入设备名称'
                onInput={(event) => setEditingName(event.detail.value)}
              />
              <View className='pair-sheet__rename-actions'>
                <Image mode='aspectFit' src={submitIcon} aria-label='保存设备名称' onClick={() => void submitRename()} />
                <Image
                  mode='aspectFit'
                  src={cancelIcon}
                  aria-label='取消编辑设备名称'
                  onClick={() => {
                    if (!isRenaming) setEditingDevice(null)
                  }}
                />
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  )
}
