import { requestJson } from './http'

export interface WarehouseCloudItem {
  color_code: string
  quantity: number
  bound: boolean
  updated_at: string
}

export interface WarehouseCloudState {
  enabled: boolean
  default_brand: string
  beads_per_gram: number
  low_threshold: number
  updated_at: string
  items: WarehouseCloudItem[]
}

export interface WarehouseAdjustmentInput {
  color_code: string
  operation: 'in' | 'out' | 'set'
  amount: number
  unit: 'bead' | 'gram'
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` }
}

export function getWarehouseCloudState(token: string) {
  return requestJson<WarehouseCloudState>('/api/bean-warehouse/user-colors', {
    header: bearer(token)
  })
}

export function enableWarehouseCloud(token: string) {
  return requestJson<WarehouseCloudState>('/api/bean-warehouse/enable', {
    method: 'POST',
    header: bearer(token)
  })
}

export function adjustWarehouseCloud(
  token: string,
  adjustments: WarehouseAdjustmentInput[],
  allowNegative = false
) {
  return requestJson<WarehouseCloudState>('/api/bean-warehouse/inventory/adjustments', {
    method: 'POST',
    header: bearer(token),
    data: {
      adjustments,
      allow_negative: allowNegative
    }
  })
}

export function updateWarehouseCloudSettings(
  token: string,
  settings: {
    default_brand?: string
    beads_per_gram?: number
    low_threshold?: number
  }
) {
  return requestJson<WarehouseCloudState>('/api/bean-warehouse/settings', {
    method: 'PATCH',
    header: bearer(token),
    data: settings
  })
}

export function updateWarehouseCloudBindings(token: string, colorCodes: string[]) {
  return requestJson<WarehouseCloudState>('/api/bean-warehouse/user-colors/bindings', {
    method: 'PATCH',
    header: bearer(token),
    data: { color_codes: colorCodes }
  })
}

export function resetWarehouseCloud(token: string) {
  return requestJson<WarehouseCloudState>('/api/bean-warehouse/reset', {
    method: 'POST',
    header: bearer(token)
  })
}
