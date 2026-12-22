import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestJson = vi.hoisted(() => vi.fn())
vi.mock('./http', () => ({ requestJson }))

import {
  createPatternShareToken,
  createServerPatternShareToken,
  parsePatternShareToken,
  resolveServerPatternShareToken
} from './share-token'

const entry = {
  id: 'one',
  title: '小熊图纸',
  createdAt: '2026-09-01T00:00:00.000Z',
  sourceLabel: '本地',
  gridSize: { width: 2, height: 1 },
  totalBeads: 2,
  palettePreset: '默认',
  pixelMatrix: [['A1', 'B2']],
  colorSummary: [
    { code: 'A1', name: 'White', name_zh: '白色', hex: '#ffffff', rgb: [255, 255, 255] as [number, number, number], count: 1 },
    { code: 'B2', name: 'Black', name_zh: '黑色', hex: '#000000', rgb: [0, 0, 0] as [number, number, number], count: 1 }
  ]
}

describe('share token', () => {
  beforeEach(() => requestJson.mockReset().mockResolvedValue({}))

  it('round trips a pattern with Chinese text', () => {
    vi.spyOn(Date, 'now').mockReturnValue(123)
    const parsed = parsePatternShareToken(createPatternShareToken(entry))
    expect(parsed.title).toBe('小熊图纸')
    expect(parsed.id).toBe('shared-123')
    expect(parsed.sourceLabel).toBe('分享口令')
  })

  it('rejects unrelated text', () => {
    expect(() => parsePatternShareToken('hello')).toThrow('未识别到创物集分享口令')
  })

  it('creates and resolves authenticated HTAPP server tokens', async () => {
    await createServerPatternShareToken('token-1', entry, 3600)
    await resolveServerPatternShareToken('转发 HTAPP#abc123')

    expect(requestJson.mock.calls).toEqual([
      ['/api/share-tokens', {
        method: 'POST',
        header: { authorization: 'Bearer token-1' },
        data: { name: '小熊图纸', pattern: entry, ttl_seconds: 3600 }
      }],
      ['/api/share-tokens/resolve', {
        method: 'POST',
        data: { token: '转发 HTAPP#abc123' }
      }]
    ])
  })
})
