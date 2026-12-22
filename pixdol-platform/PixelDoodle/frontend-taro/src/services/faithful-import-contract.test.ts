import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
it('opts both mini-program imports into faithful matching and guards preview hardware sync', () => {
  const source = readFileSync('src/pages/home/index.shared.tsx','utf8')
  expect(source).toContain("setWeappRecognitionEngine('quantize')")
  expect(source).not.toContain("setWeappRecognitionEngine('onnx')")
  const preview=source.slice(source.indexOf('async function generateWeappImportPreview'),source.indexOf('async function renderWeappCalibratedImage'))
  expect(preview).toContain("colorMode: 'faithful'")
  expect(preview).toContain("preserveDetail: pending.mode === 'pixel-art'")
  expect(preview).not.toContain('clearHighlightCodes')
  expect(source).toContain("if (currentEnv === 'weapp' && weappImportMode) return\n    if (weappObservedMatrixRef.current === pixelMatrix) return")
})

it('saves the editor to history and the photo album while preventing concurrent duplicates', () => {
  const source = readFileSync('src/pages/home/index.shared.tsx','utf8')
  const save = source.slice(source.indexOf('async function handleSaveWeappEditor'), source.indexOf('async function handleSendCurrentPattern'))
  expect(save).toContain('if (isSavingEditorRef.current) return')
  expect(save).toContain('rememberGeneratedPattern({')
  expect(save).toContain('await saveEditorPatternToAlbum(patternState)')
  expect(save).toContain("showToast('作品已保存到本地图库和手机相册')")
  expect(save).toContain('isSavingEditorRef.current = false')
})

it('restores a selected local-gallery work when the cached home page becomes visible again', () => {
  const source = readFileSync('src/pages/home/index.shared.tsx','utf8')
  const show = source.slice(source.indexOf('useDidShow(() => {'), source.indexOf('useEffect(() => {', source.indexOf('useDidShow(() => {')))
  expect(show).toContain("if (restoreLocalGalleryEditHandoff()) { setIsFreeCreation(false); setWeappHomeStage('tool') }")
})

it('keeps aspect-fit board padding transparent while rendering empty cells white in the mini-program', () => {
  const source = readFileSync('src/pages/home/index.shared.tsx', 'utf8')
  const calibration = source.slice(source.indexOf('async function renderWeappCalibratedImage'), source.indexOf('async function confirmWeappCalibration'))
  expect(calibration).toContain('context.clearRect(0, 0, layout.outputWidth, layout.outputHeight)')
  expect(calibration).not.toContain("context.fillStyle = '#FFFFFF'")
  expect(calibration).not.toContain('context.fillRect(0, 0, layout.outputWidth, layout.outputHeight)')
  const preview = readFileSync('src/components/v14-import-guide/pattern-preview.tsx', 'utf8')
  expect(preview).toContain("blankCellStyle='white'")
})
