import { describe, expect, it } from 'vitest'
import { getPartitionLayout, getPartitionOrigin, slicePartition } from './partition'

describe('large artwork partitions', () => {
  const matrix = Array.from({ length: 35 }, (_, y) =>
    Array.from({ length: 65 }, (_, x) => `${x}:${y}`)
  )

  it('splits rectangular work into physical-board pages', () => {
    expect(getPartitionLayout(matrix, 32)).toEqual({ columns: 3, rows: 2, total: 6 })
    expect(getPartitionOrigin(4, getPartitionLayout(matrix, 32), 32)).toEqual({ x: 32, y: 32 })
  })

  it('pads the last page without scaling or shifting its cells', () => {
    const page = slicePartition(matrix, 32, 5)
    expect(page).toHaveLength(32)
    expect(page[0]).toHaveLength(32)
    expect(page[0][0]).toBe('64:32')
    expect(page[2][0]).toBe('64:34')
    expect(page[3][0]).toBeNull()
    expect(page[0][1]).toBeNull()
  })
})
