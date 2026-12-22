import type { PropsWithChildren, ReactNode } from 'react'
import Taro from '@tarojs/taro'
import { Image, Text, View } from '@tarojs/components'
import backIcon from '@/assets/v14/materials/back.png'
import './index.scss'
import { PageHeader } from '@/components/page-header'
import { getRuntimeEnv } from '@/utils/runtime-env'

interface V14PageShellProps extends PropsWithChildren {
  title: string
  className?: string
  action?: ReactNode
  fallbackUrl?: string
  onBack?: () => void
}

export function closeV14Page(fallbackUrl = '/pages/profile/index') {
  const pages = Taro.getCurrentPages?.() ?? []
  if (pages.length > 1) {
    return Taro.navigateBack()
  }
  return Taro.redirectTo({ url: fallbackUrl })
}

export function V14PageShell({
  title,
  className = '',
  action,
  fallbackUrl,
  onBack,
  children
}: V14PageShellProps) {
  return (
    <View className={`v14-page-shell ${className}`}>
      {getRuntimeEnv() === 'weapp' ? (
        <PageHeader title={title} onBack={onBack ?? (() => void closeV14Page(fallbackUrl))} actions={action} />
      ) : (
      <View className='v14-page-shell__toolbar'>
        <View
          aria-label='返回'
          className='v14-page-shell__back'
          hoverClass='v14-page-shell__back--hover'
          onClick={onBack ?? (() => void closeV14Page(fallbackUrl))}
        >
          <Image mode='aspectFit' src={backIcon} />
        </View>
        <Text className='v14-page-shell__title'>{title}</Text>
        <View className='v14-page-shell__action'>{action}</View>
      </View>
      )}
      <View className='v14-page-shell__body'>{children}</View>
    </View>
  )
}
