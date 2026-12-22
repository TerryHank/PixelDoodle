// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoot } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tarojs/components', async () => {
  const { createElement } = await import('react')
  const component = (tag: string) =>
    ({ children, scrollX: _scrollX, scrollY: _scrollY, enhanced: _enhanced,
      showScrollbar: _showScrollbar, mode: _mode, catchMove: _catchMove, ...props }:
      { children?: ReactNode } & Record<string, unknown>) =>
      createElement(tag, props, children)
  return {
    Image: component('img'),
    ScrollView: component('div'),
    Text: component('span'),
    View: component('div')
  }
})

vi.mock('@/components/canvas-panel', () => ({
  CanvasPanel: () => null
}))
vi.mock('./pattern-preview', () => ({ ImportPatternPreview: () => null }))

import { V14ImportGuide } from './index'

describe('APK-style import settings', () => {
  it('shows actual fallback engine instead of retaining an ONNX success label', () => {
    const html=renderToStaticMarkup(<V14ImportGuide mode='pixel-art' hasSelection stage='result' pixelMatrix={[["A1"]]}
      recognitionEngine='onnx' generationMetadata={{requestedEngine:'onnx',actualEngine:'quantize',fallback:true,fallbackReason:'timeout',colorMode:'faithful'}}
      paletteOptions={[]} boardOptions={[]} selectedPalette='313' selectedBoard='104x104'
      onCancel={vi.fn()} onChoose={vi.fn()} onRemove={vi.fn()} onPaletteChange={vi.fn()} onBoardChange={vi.fn()} onSave={vi.fn()} onStart={vi.fn()} />)
    expect(html).toContain('实际使用：'); expect(html).toContain('保真颜色匹配'); expect(html).toContain('识别超时')
    expect(html).not.toContain('ONNX 高精度')
  })
  it.each([0, 33, 67, 100])('shows actual stage progress %s in a blocking dialog', (percent) => {
    const html = renderToStaticMarkup(
      <V14ImportGuide
        mode='photo'
        hasSelection={false}
        busy
        progress={{ percent, label: '正在处理图片…' }}
        boardOptions={[]}
        paletteOptions={[]}
        selectedBoard='104x104'
        selectedPalette='313'
        onChoose={vi.fn()}
        onCancel={vi.fn()}
        onStart={vi.fn()}
        onBoardChange={vi.fn()}
        onPaletteChange={vi.fn()}
        onRemove={vi.fn()}
        onSave={vi.fn()}
      />
    )
    expect(html).toContain('aria-label="图片处理进度"')
    expect(html).toContain(`width:${percent}%`)
    expect(html).toContain('阶段进度')
    expect(html).toContain('正在处理图片…')
  })

  it('shares the picker and close actions without invoking processing', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const onChoose = vi.fn()
    const onCancel = vi.fn()
    const onStart = vi.fn()
    try {
      await act(async () => root.render(
        <V14ImportGuide
          mode='pixel-art'
          hasSelection={false}
          boardOptions={[]}
          paletteOptions={[]}
          selectedBoard='104x104'
          selectedPalette='313'
          onChoose={onChoose}
          onCancel={onCancel}
          onStart={onStart}
          onBoardChange={vi.fn()}
          onPaletteChange={vi.fn()}
          onRemove={vi.fn()}
          onSave={vi.fn()}
        />
      ))
      for (const selector of ['.v14-import-guide__preview', '.v14-import-sheet__mask']) {
        await act(async () => container.querySelector<HTMLElement>(selector)!.click())
      }
      expect(onChoose).toHaveBeenCalledOnce()
      expect(onCancel).toHaveBeenCalledOnce()
      expect(onStart).not.toHaveBeenCalled()
    } finally {
      await act(async () => root.unmount())
    }
  })

  it.each(['photo', 'pixel-art'] as const)('uses the same import dialog for %s', (mode) => {
    const html = renderToStaticMarkup(
      <V14ImportGuide
        boardOptions={[{ id: '29x29', label: '29 × 29' }]}
        colorLookup={{}}
        hasSelection={false}
        mode={mode}
        topInset={90}
        paletteOptions={[{ id: '313', label: '313 Full Set', count: 313 }]}
        selectedBoard='29x29'
        selectedPalette='313'
        onBoardChange={vi.fn()}
        onCancel={vi.fn()}
        onChoose={vi.fn()}
        onPaletteChange={vi.fn()}
        onRemove={vi.fn()}
        onSave={vi.fn()}
        onStart={vi.fn()}
      />
    )

    expect(html).not.toContain('完整等比例适配画布')
    expect(html).not.toContain('请避开图纸坐标轴数字区域')
    expect(html).toContain('v14-import-guide--picker')
    expect(html).not.toContain('选择照片后可裁剪')
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-label="导入图片"')
    expect(html).toContain('padding-top:max(12vh, 90px)')
    expect(html).toContain('v14-import-sheet__mask')
    expect(html).toContain('v14-import-guide__body')
    expect(html).not.toContain('图纸 / 像素画')
    expect(html).not.toContain('照片转拼豆')
    expect(html).not.toContain('导入方式')
    expect(html).toContain('选择图片')
    expect(html).not.toContain('选择拼豆图纸')
  })

  it('renders a real grid-calibration step before pixel-art recognition', () => {
    const html = renderToStaticMarkup(
      <V14ImportGuide
        boardOptions={[{ id: '29x29', label: '29 × 29' }]}
        calibrationOffset={{ x: 1, y: -1 }}
        calibrationZoom={1.1}
        colorLookup={{}}
        hasSelection={false}
        mode='pixel-art'
        paletteOptions={[{ id: '313', label: '313 Full Set', count: 313 }]}
        pixelMatrix={[]}
        selectedBoard='29x29'
        selectedPalette='313'
        sourceImagePath='tmp/import.png'
        stage='calibrate'
        onBoardChange={vi.fn()}
        onCalibrationBack={vi.fn()}
        onCalibrationConfirm={vi.fn()}
        onCalibrationNudge={vi.fn()}
        onCalibrationZoom={vi.fn()}
        onCancel={vi.fn()}
        onChoose={vi.fn()}
        onPaletteChange={vi.fn()}
        onRemove={vi.fn()}
        onSave={vi.fn()}
        onStart={vi.fn()}
      />
    )

    expect(html).toContain('步骤2/3：网格校准')
    expect(html).toContain('让网格线与图片像素格准确重合')
    expect(html).toContain('向上微调')
    expect(html).toContain('缩小网格单格')
    expect(html).toContain('应用网格校准')
    expect(html).toContain('background-size:3.793103448275862% 3.793103448275862%')
    expect(html).toContain('background-position:center')
    expect(html).toContain('transform:translate(3.793103448275862%, -3.793103448275862%)')
    expect(html).not.toContain('scale(1.1)')
  })

  it('shows an applying state and disables calibration confirmation while busy', () => {
    const html = renderToStaticMarkup(
      <V14ImportGuide
        boardOptions={[{ id: '29x29', label: '29 × 29' }]}
        busy
        colorLookup={{}}
        hasSelection={false}
        mode='pixel-art'
        paletteOptions={[{ id: '313', label: '313 Full Set', count: 313 }]}
        selectedBoard='29x29'
        selectedPalette='313'
        stage='calibrate'
        onBoardChange={vi.fn()}
        onCalibrationBack={vi.fn()}
        onCalibrationConfirm={vi.fn()}
        onCancel={vi.fn()}
        onChoose={vi.fn()}
        onPaletteChange={vi.fn()}
        onRemove={vi.fn()}
        onSave={vi.fn()}
        onStart={vi.fn()}
      />
    )

    expect(html).toContain('正在应用校准…')
    expect(html).toContain('v14-import-guide__calibration-confirm is-disabled')
  })

  it('renders color packages, board sizes, save and start actions after image selection', () => {
    const html = renderToStaticMarkup(
      <V14ImportGuide
        boardOptions={[
          { id: '104x104', label: '104 × 104' },
          { id: '29x29', label: '29 × 29' }
        ]}
        colorLookup={{ A4: '#F7EC5C' }}
        hasSelection
        mode='photo'
        paletteOptions={[
          { id: '313', label: '313 Full Set', count: 313 },
          { id: '24', label: '24 Colors', count: 24 }
        ]}
        pixelMatrix={[['A4']]}
        selectedBoard='29x29'
        selectedPalette='313'
        onBoardChange={vi.fn()}
        onCancel={vi.fn()}
        onChoose={vi.fn()}
        onPaletteChange={vi.fn()}
        onRemove={vi.fn()}
        onSave={vi.fn()}
        onStart={vi.fn()}
      />
    )

    expect(html).toContain('配色方案')
    expect(html).toContain('颜色套餐（颜色数量）')
    expect(html).toContain('313色(313)')
    expect(html).toContain('24色(24)')
    expect(html).toContain('104×104')
    expect(html).toContain('29×29')
    expect(html).toContain('保存')
    expect(html).toContain('开始创作')
  })

  it('keeps recognition errors visible on the import page', () => {
    const html = renderToStaticMarkup(
      <V14ImportGuide
        boardOptions={[{ id: '104x104', label: '104 × 104' }]}
        colorLookup={{}}
        errorMessage='识别服务返回 HTTP 404：接口不存在'
        hasSelection={false}
        mode='photo'
        paletteOptions={[{ id: '313', label: '313 Full Set', count: 313 }]}
        selectedBoard='104x104'
        selectedPalette='313'
        onBoardChange={vi.fn()}
        onCancel={vi.fn()}
        onChoose={vi.fn()}
        onPaletteChange={vi.fn()}
        onRemove={vi.fn()}
        onSave={vi.fn()}
        onStart={vi.fn()}
      />
    )

    expect(html).toContain('识别服务返回 HTTP 404：接口不存在')
    expect(html).toContain('v14-import-guide__error')
  })
})
