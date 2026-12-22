import type { ReactNode } from 'react'
import { Image, Text, View } from '@tarojs/components'
import backIcon from '@/assets/v13/device-connection/back.png'
import { getPageChrome } from '@/utils/page-chrome'
import './index.scss'

export function PageHeader({ title, onBack, actions }: { title: ReactNode; onBack: () => void; actions?: ReactNode }) {
  const chrome = getPageChrome()
  return (
    <View className='page-header'>
      <View className='page-header__bar' style={{ height: `${chrome.headerBottom}px` }}>
        <View className='page-header__back' aria-label='返回' onClick={onBack}
          style={{ top: `${chrome.buttonTop}px` }}>
          <Image mode='aspectFit' src={backIcon} />
        </View>
        <View className='page-header__title' style={{ top: `${chrome.centerY}px`, right: `${chrome.rightInset}px` }}>{typeof title === 'string' ? <Text>{title}</Text> : title}</View>
      </View>
      {actions ? <View className='page-header__actions'>{actions}</View> : null}
    </View>
  )
}
