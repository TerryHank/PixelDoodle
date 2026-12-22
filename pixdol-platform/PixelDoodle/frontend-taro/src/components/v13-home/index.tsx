import { Image, Text, View } from '@tarojs/components'
import { PageHeader } from '@/components/page-header'
import linkIcon from '@/assets/v13/common/link.png'
import homeBackground from '@/assets/v13/home/background.png'
import cardFreeCreate from '@/assets/v13/home/card-free-create.png'
import cardLibrary from '@/assets/v13/home/card-library.png'
import cardPhotoImport from '@/assets/v13/home/card-photo-import.png'
import cardPixelImport from '@/assets/v13/home/card-pixel-import.png'
import homeHero from '@/assets/v13/home/hero.png'
import homeLogo from '@/assets/v13/home/logo.png'
import buttonFreeCreate from '@/assets/v13/home/button-free-create.png'
import buttonLibrary from '@/assets/v13/home/button-library.png'
import buttonPhotoImport from '@/assets/v13/home/button-photo-import.png'
import buttonPixelImport from '@/assets/v13/home/button-pixel-import.png'
import './index.scss'

interface V13HomeLandingProps {
  connectionCenterY?: number
  hasLocalDraft: boolean
  onCreate: () => void
  onPixelImport: () => void
  onPhotoImport: () => void
  onOpenLibrary: () => void
  onOpenConnection: () => void
  onRestoreDraft: () => void
}

const HOME_ACTIONS = [
  {
    key: 'free-create',
    title: '自由创作',
    subtitle: '激发想象，随心创作',
    card: cardFreeCreate,
    button: buttonFreeCreate
  },
  {
    key: 'pixel-import',
    title: '导入像素画',
    subtitle: '保留硬边，不平滑原像素',
    card: cardPixelImport,
    button: buttonPixelImport
  },
  {
    key: 'photo-import',
    title: '照片转拼豆',
    subtitle: '等比取样，量化为拼豆色',
    card: cardPhotoImport,
    button: buttonPhotoImport
  },
  {
    key: 'library',
    title: '素材库',
    subtitle: '优秀作品，随时搜索',
    card: cardLibrary,
    button: buttonLibrary
  }
] as const

export function V13HomeLanding({
  connectionCenterY,
  hasLocalDraft,
  onCreate,
  onPixelImport,
  onPhotoImport,
  onOpenLibrary,
  onOpenConnection,
  onRestoreDraft
}: V13HomeLandingProps) {
  const handlers = {
    'free-create': onCreate,
    'pixel-import': onPixelImport,
    'photo-import': onPhotoImport,
    library: onOpenLibrary
  }

  return (
    <View className='v13-home'>
      <Image className='v13-home__background' mode='widthFix' src={homeBackground} />
      <View className='v13-home__header'>
        <Image className='v13-home__logo' mode='aspectFit' src={homeLogo} />
      </View>

      <Image className='v13-home__hero' mode='aspectFit' src={homeHero} />

      <View className='v13-home__action-panel'>
        <View className='v13-home__action-grid'>
          {HOME_ACTIONS.map((action) => (
            <View
              key={action.key}
              className={`v13-entry-card v13-entry-card--${action.key}`}
              hoverClass='v13-entry-card--hover'
              hoverStayTime={40}
              onClick={handlers[action.key]}
            >
              <Image className='v13-entry-card__background' mode='scaleToFill' src={action.card} />
              <View className='v13-entry-card__copy'>
                <Text className='v13-entry-card__title'>{action.title}</Text>
                <Text className='v13-entry-card__subtitle'>{action.subtitle}</Text>
              </View>
              <Image className='v13-entry-card__button' mode='aspectFit' src={action.button} />
            </View>
          ))}
        </View>
        {hasLocalDraft ? (
          <View className='v13-home__restore' hoverClass='v13-tap-hover' onClick={onRestoreDraft}>
            <Text>恢复上次本地草稿</Text>
          </View>
        ) : null}
      </View>
      <View
        className='v13-home__connection'
        style={connectionCenterY === undefined ? undefined : { top: `calc(${connectionCenterY}px - 52rpx)` }}
        hoverClass='v13-tap-hover'
        onClick={onOpenConnection}
      >
        <Image mode='aspectFit' src={linkIcon} />
      </View>
    </View>
  )
}

interface SetupOption {
  id: string
  label: string
}

interface V13CreationSetupProps {
  boardOptions: SetupOption[]
  paletteOptions: SetupOption[]
  selectedBoard: string
  selectedPalette: string
  onBack: () => void
  onBoardChange: (value: string) => void
  onPaletteChange: (value: string) => void
  onStart: () => void
}

export function V13CreationSetup({
  boardOptions,
  paletteOptions,
  selectedBoard,
  selectedPalette,
  onBack,
  onBoardChange,
  onPaletteChange,
  onStart
}: V13CreationSetupProps) {
  return (
    <View className='v13-setup'>
      <PageHeader title='参数选择' onBack={onBack} />

      <View className='v13-setup__panel'>
        <View className='v13-choice-group'>
          <Text className='v13-choice-group__legend'>配色方案</Text>
          <View className='v13-choice-group__options'>
            {paletteOptions.map((option) => (
              <View
                key={option.id}
                className={`v13-choice-button ${selectedPalette === option.id ? 'is-active' : ''}`}
                hoverClass='v13-tap-hover'
                onClick={() => onPaletteChange(option.id)}
              >
                <Text>{option.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className='v13-choice-group'>
          <Text className='v13-choice-group__legend'>钉板尺寸</Text>
          <View className='v13-choice-group__options'>
            {boardOptions.map((option) => (
              <View
                key={option.id}
                className={`v13-choice-button ${selectedBoard === option.id ? 'is-active' : ''}`}
                hoverClass='v13-tap-hover'
                onClick={() => onBoardChange(option.id)}
              >
                <Text>{option.label}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      <View className='v13-setup__start' hoverClass='v13-tap-hover' onClick={onStart}>
        <Text>开始创作</Text>
      </View>
    </View>
  )
}
