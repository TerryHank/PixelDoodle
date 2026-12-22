import { Image, Text, View } from '@tarojs/components'
import { useState } from 'react'
import inventoryIcon from '@/assets/v14/warehouse/storage.png'
import countingIcon from '@/assets/v14/warehouse/counting.png'
import shortageIcon from '@/assets/v14/warehouse/shortage.png'
import './index.scss'

const WAREHOUSE_ASSET_BASE =
  'https://beadcraft.cvalab.top/static/images/assets/v14/warehouse'
const warehouseBackground = `${WAREHOUSE_ASSET_BASE}/background.png`
const warehouseHero = `${WAREHOUSE_ASSET_BASE}/hero.png`

export type WarehouseFeature = 'inventory' | 'counting' | 'shortage'

interface V14WarehouseLandingProps {
  onFeature: (feature: WarehouseFeature) => void
  onLogin: () => void
  loggedIn?: boolean
  nickname?: string
}

const FEATURES = [
  {
    key: 'inventory',
    title: '库存可视',
    subtitle: '色号豆数筛选查找',
    icon: inventoryIcon
  },
  {
    key: 'counting',
    title: '自动算量',
    subtitle: '按图纸计算用豆量',
    icon: countingIcon
  },
  {
    key: 'shortage',
    title: '缺豆预警',
    subtitle: '库存不足智能提醒',
    icon: shortageIcon
  }
] as const

export function V14WarehouseLanding({ onFeature, onLogin, loggedIn = false, nickname = '' }: V14WarehouseLandingProps) {
  const [heroReady, setHeroReady] = useState(false)
  return (
    <View className={`v14-warehouse-landing ${heroReady ? '' : 'v14-warehouse-landing--compact'}`}>
      <Image className='v14-warehouse-landing__background' mode='widthFix' src={warehouseBackground} />
      <Image className='v14-warehouse-landing__hero' mode='widthFix' src={warehouseHero} onLoad={() => setHeroReady(true)} onError={() => setHeroReady(false)} />
      {!heroReady ? <Text className='v14-warehouse-landing__fallback-title'>豆仓</Text> : null}
      <View className='v14-warehouse-landing__panel'>
        <View className='v14-warehouse-landing__features'>
          {FEATURES.map((feature) => (
            <View
              key={feature.key}
              className='v14-warehouse-feature'
              hoverClass='v14-warehouse-feature--hover'
              onClick={() => onFeature(feature.key)}
            >
              <Image className='v14-warehouse-feature__icon' mode='aspectFit' src={feature.icon} />
              <Text className='v14-warehouse-feature__title'>{feature.title}</Text>
              <Text className='v14-warehouse-feature__subtitle'>{feature.subtitle}</Text>
            </View>
          ))}
        </View>
        <View className='v14-warehouse-landing__login' onClick={onLogin}>
          <Text>{loggedIn ? `${nickname || '已登录'} · 账号资料` : '注册/登录'}</Text>
        </View>
      </View>
    </View>
  )
}
