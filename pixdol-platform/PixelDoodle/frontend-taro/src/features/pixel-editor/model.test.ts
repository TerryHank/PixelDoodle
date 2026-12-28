import { describe, expect, it } from 'vitest'
import type { PaletteColor, PalettePresetMap } from '@/types/api'
import {
  BOARD_SIZE_OPTIONS,
  applyPaletteToPixelMatrix,
  buildPixelColorSummary,
  createEditSummary,
  maskMutedColors,
  createEmptyPixelMatrix,
  floodFillPixelMatrix,
  getDefaultEditorPartitionSize,
  getBoardSize,
  mirrorPixelMatrixHorizontally,
  rotatePixelMatrixClockwise,
  rasterizeGridLine,
  resolveWeappEditorCanvasMaxDim,
  resizePixelMatrix,
  paintStrokeCell,
  replaceSelectedCells,
  setPixelCell
} from './model'

const colors: PaletteColor[] = [
  { code: 'R', name: 'Red', name_zh: '红', hex: '#ff0000', rgb: [255, 0, 0] },
  { code: 'D', name: 'Dark red', name_zh: '深红', hex: '#cc0000', rgb: [204, 0, 0] },
  { code: 'B', name: 'Blue', name_zh: '蓝', hex: '#0000ff', rgb: [0, 0, 255] }
]

const presets: PalettePresetMap = {
  warm: { label: '暖色', codes: ['D'] },
  all: { label: '全部', codes: null }
}

describe('pixel editor model', () => {
  it('keeps counts accurate across edits, undo, missing codes and board changes', () => {
    const summarize = createEditSummary(colors)
    const first = [['R', 'D'], ['B', 'R']]
    const second = setPixelCell(first, 1, 0, 'R')
    for (const frame of [first, second, first, [['B', null, 'unknown']], [], second]) {
      const result = summarize(frame)
      expect(result.totalBeads).toBe(frame.flat().filter(code => code !== null).length)
      expect(result.colorSummary).toEqual(buildPixelColorSummary(frame, colors))
    }
  })

  it('copies a stroke row once and keeps both earlier snapshots intact', () => {
    const source = [['R', 'B'], ['B', 'R']]
    const first = paintStrokeCell(source, source, 0, 0, null)
    const row = first[0]
    const stroke = paintStrokeCell(source, first, 1, 0, 'D')
    expect(stroke[0]).toBe(row)
    expect(stroke[1]).toBe(source[1])
    const erase = paintStrokeCell(stroke, stroke, 1, 0, null)
    expect(source[0]).toEqual(['R', 'B'])
    expect(stroke[0]).toEqual([null, 'D'])
    expect(erase[0]).toEqual([null, null])
  })

  it('fills connected spans around holes without bridging disconnected regions', () => {
    const input = ['RRRRR', 'RBRBR', 'BBRBB', 'RBRRR'].map(row => [...row])
    const filled = floodFillPixelMatrix(input, 0, 0, 'D')
    expect(filled.map(row => row.join(''))).toEqual(['DDDDD', 'DBDBD', 'BBDBB', 'RBDDD'])
    expect(floodFillPixelMatrix(filled, 0, 0, 'D')).toBe(filled)
  })

  it('updates selected cells without changing the original or copying untouched rows', () => {
    const source = [['R', 'D'], ['B', 'B']]
    const selection = new Set(['0:0', '1:0', '2:0', '0:9'])
    const result = replaceSelectedCells(source, selection, 'B')
    expect(result).toEqual([['B', 'B'], ['B', 'B']])
    expect(source).toEqual([['R', 'D'], ['B', 'B']])
    expect(result[1]).toBe(source[1])
    expect(replaceSelectedCells(result, selection, 'B')).toBe(result)
    expect(replaceSelectedCells(result, selection, null)[0]).toEqual([null, null])
  })
  it('switches hardware colors off without deleting artwork, including switching every color off', () => {
    const source = [['R', 'B', null]]
    expect(maskMutedColors(source, ['R'])).toEqual([[null, 'B', null]])
    expect(maskMutedColors(source, ['R', 'B'])).toEqual([[null, null, null]])
    expect(maskMutedColors(source, [])).toEqual([['R', 'B', null]])
    expect(source).toEqual([['R', 'B', null]])
  })
  it('mirrors and rotates matrices without mutating the source', () => {
    const source = [
      ['A1', 'A2'],
      ['B1', 'B2']
    ]

    expect(mirrorPixelMatrixHorizontally(source)).toEqual([
      ['A2', 'A1'],
      ['B2', 'B1']
    ])
    expect(rotatePixelMatrixClockwise(source)).toEqual([
      ['B1', 'A1'],
      ['B2', 'A2']
    ])
    expect(source).toEqual([
      ['A1', 'A2'],
      ['B1', 'B2']
    ])
  })
  it('keeps the six requested board sizes in product order', () => {
    expect(BOARD_SIZE_OPTIONS.map((option) => option.id)).toEqual([
      '29x29',
      '32x32',
      '52x52',
      '78x78',
      '104x104',
      '104x74'
    ])
  })

  it('exposes the requested rectangular board size', () => {
    expect(getBoardSize('104x74')).toMatchObject({ width: 104, height: 74 })
  })

  it('fits the default mini-program canvas inside the padded editor viewport', () => {
    expect(resolveWeappEditorCanvasMaxDim(368)).toBe(296)
    expect(resolveWeappEditorCanvasMaxDim(320)).toBe(248)
    expect(resolveWeappEditorCanvasMaxDim(0)).toBe(280)
  })

  it('opens a full-board view before switching to hardware-sized partitions', () => {
    expect(getDefaultEditorPartitionSize(createEmptyPixelMatrix(29, 29))).toBe(29)
    expect(getDefaultEditorPartitionSize(createEmptyPixelMatrix(52, 52))).toBe(52)
    expect(getDefaultEditorPartitionSize(createEmptyPixelMatrix(104, 74))).toBe(104)
    expect(getDefaultEditorPartitionSize(createEmptyPixelMatrix(201, 201))).toBe(29)
  })

  it('paints and flood-fills without mutating the source matrix', () => {
    const source = createEmptyPixelMatrix(3, 2)
    const painted = setPixelCell(source, 1, 0, 'R')
    const filled = floodFillPixelMatrix(painted, 0, 0, 'B')

    expect(source).toEqual([
      [null, null, null],
      [null, null, null]
    ])
    expect(filled).toEqual([
      ['B', 'R', 'B'],
      ['B', 'B', 'B']
    ])
  })

  it('remaps unavailable colors to the closest selected palette color', () => {
    expect(applyPaletteToPixelMatrix([['R', 'B', null]], colors, presets, 'warm')).toEqual([
      ['D', 'D', null]
    ])
  })

  it('keeps artwork centered when the board is resized', () => {
    expect(resizePixelMatrix([['R']], 3, 3)).toEqual([
      [null, null, null],
      [null, 'R', null],
      [null, null, null]
    ])
  })

  it('rebuilds bead counts after editing', () => {
    expect(buildPixelColorSummary([['R', 'R', null], ['B', null, null]], colors)).toEqual([
      expect.objectContaining({ code: 'R', count: 2 }),
      expect.objectContaining({ code: 'B', count: 1 })
    ])
  })

  it('fills every grid cell between sparse pointer events', () => {
    expect(rasterizeGridLine({ x: 1, y: 1 }, { x: 5, y: 3 })).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 2 },
      { x: 4, y: 2 },
      { x: 5, y: 3 }
    ])
  })
})
