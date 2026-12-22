import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tarojs/taro', () => ({
  default: { getStorageSync: () => ({ language: 'zh-CN' }) }
}))

import { setRuntimeLanguage, translateText } from './runtime'

describe('runtime i18n', () => {
  beforeEach(() => setRuntimeLanguage('zh-CN'))

  it('uses APK English resources and custom mini-program translations', () => {
    setRuntimeLanguage('en')
    expect(translateText('自由创作')).toBe('Free Create')
    expect(translateText('ONNX 高精度')).toBe('ONNX High Accuracy')
    expect(translateText(' 语言 ')).toBe(' Language ')
  })

  it('keeps the mandated violation message unchanged', () => {
    setRuntimeLanguage('en')
    expect(translateText('所发布内容含违规信息')).toBe('所发布内容含违规信息')
  })
})
