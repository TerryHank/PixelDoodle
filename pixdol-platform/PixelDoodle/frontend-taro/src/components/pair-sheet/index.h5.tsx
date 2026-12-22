import { useState } from 'react'
import type { BleKnownDevice } from '@/adapters/ble/types'
import backIcon from '@/assets/v13/device-connection/back.png'
import cancelIcon from '@/assets/v13/device-connection/cancel.png'
import editIcon from '@/assets/v13/device-connection/edit.png'
import refreshIcon from '@/assets/v13/device-connection/refresh.png'
import submitIcon from '@/assets/v13/device-connection/submit.png'
import switchOffIcon from '@/assets/v13/device-connection/switch-off.png'
import switchOnIcon from '@/assets/v13/device-connection/switch-on.png'
import './index.h5.scss'

export interface PairSheetBleOption extends BleKnownDevice {
  meta: string
  connected: boolean
  remembered: boolean
  requiresPairing?: boolean
}

export interface PairSheetH5Props {
  open: boolean
  statusMessage: string
  statusTone: 'default' | 'ready' | 'connected'
  bleAvailable: boolean
  devices: PairSheetBleOption[]
  onClose: () => void
  onSelectDevice: (deviceKey: string) => void
  onAddDevice: () => void
  onRenameDevice?: (deviceKey: string, name: string) => Promise<void> | void
}

export function PairSheetH5({
  open,
  statusMessage,
  statusTone,
  bleAvailable,
  devices,
  onClose,
  onSelectDevice,
  onAddDevice,
  onRenameDevice
}: PairSheetH5Props) {
  const [editingDevice, setEditingDevice] = useState<PairSheetBleOption | null>(null)
  const [editingName, setEditingName] = useState('')
  const [isRenaming, setIsRenaming] = useState(false)
  const isBusy = statusMessage.includes('正在') || statusMessage.includes('连接中')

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

  return (
    <div
      id='ble-pair-dialog'
      className='apk-device-overlay'
      style={{ display: open ? 'flex' : 'none' }}
      role='dialog'
      aria-modal='true'
      aria-label='设备连接'
    >
      <button className='apk-device-overlay__mask' aria-label='关闭设备连接' onClick={onClose} type='button' />
      <section className='apk-device-panel'>
        <header className='apk-device-toolbar'>
          <button className='apk-device-toolbar__icon' aria-label='返回' onClick={onClose} type='button'>
            <img alt='' src={backIcon} />
          </button>
          <h3>设备连接</h3>
          <button
            className={`apk-device-toolbar__icon apk-device-toolbar__refresh${isBusy ? ' is-scanning' : ''}`}
            aria-label='刷新设备列表'
            onClick={onAddDevice}
            type='button'
            disabled={!bleAvailable || isBusy}
          >
            <img alt='' src={refreshIcon} />
          </button>
        </header>

        <main className='apk-device-content'>
          <p className={`apk-device-status apk-device-status--${statusTone}`}>{statusMessage}</p>
          <div className='apk-device-list' role='radiogroup' aria-label='拼豆板设备列表'>
            {devices.length === 0 ? (
              <div className='apk-device-empty'>
                <strong>{!bleAvailable ? '当前浏览器不支持蓝牙' : '还没有已授权的拼豆板设备'}</strong>
                <span>{!bleAvailable
                  ? '请使用支持 Web Bluetooth 的浏览器打开本页面'
                  : '点击右上角刷新按钮，授权并连接 BeadCraft / PDD 设备'}</span>
              </div>
            ) : (
              devices.map((device) => (
                <div
                  key={device.key}
                  className={`apk-device-item${device.connected ? ' is-connected' : ''}${device.remembered ? ' is-remembered' : ''}`}
                  role='radio'
                  aria-checked={device.connected ? 'true' : 'false'}
                  data-device-key={device.key}
                  onClick={() => onSelectDevice(device.key)}
                >
                  <span className='apk-device-item__copy'>
                    <span className='apk-device-item__name-row'>
                      <strong>{device.name || device.uuid || '拼豆板'}</strong>
                      {onRenameDevice ? (
                        <span
                          className='apk-device-item__edit'
                          role='button'
                          aria-label={`编辑 ${device.name || device.uuid || '拼豆板'} 名称`}
                          tabIndex={0}
                          onClick={(event) => {
                            event.stopPropagation()
                            beginRename(device)
                          }}
                        ><img alt='' src={editIcon} /></span>
                      ) : null}
                    </span>
                    <small>{device.meta}</small>
                  </span>
                  <img
                    className='apk-device-item__switch'
                    alt={device.connected ? '已连接' : '未连接'}
                    src={device.connected ? switchOnIcon : switchOffIcon}
                  />
                </div>
              ))
            )}
          </div>
          <p className='apk-device-footnote'>点击设备右侧开关连接或断开；点击铅笔可编辑本机显示名称。</p>
        </main>

        {editingDevice ? (
          <div className='apk-device-rename-layer'>
            <div className='apk-device-rename-dialog'>
              <h4>编辑设备名称</h4>
              <input
                aria-label='设备名称'
                maxLength={20}
                placeholder='请输入设备名称'
                value={editingName}
                onChange={(event) => setEditingName(event.target.value)}
              />
              <div className='apk-device-rename-actions'>
                <button aria-label='保存设备名称' onClick={() => void submitRename()} type='button'>
                  <img alt='' src={submitIcon} />
                </button>
                <button
                  aria-label='取消编辑设备名称'
                  onClick={() => {
                    if (!isRenaming) setEditingDevice(null)
                  }}
                  type='button'
                >
                  <img alt='' src={cancelIcon} />
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
