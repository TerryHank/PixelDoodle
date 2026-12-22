import Taro from '@tarojs/taro'
import { buildPatternStateFromHistory } from '@/features/pixel-editor/history'
import { usePatternStore } from '@/store/pattern-store'
import type { PatternHistoryEntry } from '@/types/community'

export const LOCAL_GALLERY_EDIT_HANDOFF_KEY = 'pixeldoodle:local-gallery-edit-handoff:v1'

export function prepareLocalGalleryEdit(entry: PatternHistoryEntry) {
  usePatternStore.setState(buildPatternStateFromHistory(entry))
  Taro.setStorageSync(LOCAL_GALLERY_EDIT_HANDOFF_KEY, entry)
}

export function restoreLocalGalleryEditHandoff() {
  let value: PatternHistoryEntry | null = null
  try {
    const stored = Taro.getStorageSync(LOCAL_GALLERY_EDIT_HANDOFF_KEY)
    Taro.removeStorageSync(LOCAL_GALLERY_EDIT_HANDOFF_KEY)
    if (stored && typeof stored === 'object' && typeof stored.id === 'string' &&
      Array.isArray(stored.pixelMatrix) && Array.isArray(stored.colorSummary) &&
      Number(stored.gridSize?.width) > 0 && Number(stored.gridSize?.height) > 0) {
      value = stored as PatternHistoryEntry
    }
  } catch {}
  if (!value) return false
  usePatternStore.setState(buildPatternStateFromHistory(value))
  return true
}
