import { describe, expect, it } from 'vitest'
import { APK_MATERIAL_GALLERY } from '@/generated/apk-material-gallery'

describe('public offline material gallery', () => {
  it('keeps optional third-party archive empty', () => {
    expect(APK_MATERIAL_GALLERY.works).toEqual([])
    expect(APK_MATERIAL_GALLERY.bundledTotal).toBe(0)
  })
})
