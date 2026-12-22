import { expect, it, vi } from 'vitest'
import { createWeappDisplaySync } from './weapp-display-sync'
const input = { pixelMatrix: [['R', null]], palette: {} }

it('waits for the full image and applies the latest colour, then reuses the projection', async () => {
  const sync = createWeappDisplaySync()
  let done!: () => void
  const send = vi.fn(() => new Promise<void>(resolve => { done = resolve }))
  const highlight = vi.fn().mockResolvedValue(undefined)
  let selected: string | null = 'R'
  const task = sync.send(input, send, highlight, () => selected)
  expect(highlight).not.toHaveBeenCalled()
  selected = 'B'
  done(); await task
  expect(highlight).toHaveBeenLastCalledWith('B')
  selected = null
  await sync.send(input, send, highlight, () => selected)
  expect(send).toHaveBeenCalledTimes(1)
  expect(highlight).toHaveBeenLastCalledWith(null)
})

it('resends after reconnect and does not highlight a failed or disconnected upload', async () => {
  const sync = createWeappDisplaySync()
  const send = vi.fn().mockResolvedValue(undefined)
  const highlight = vi.fn().mockResolvedValue(undefined)
  await sync.send(input, send, highlight, () => null)
  sync.invalidate()
  send.mockRejectedValueOnce(new Error('transfer failed'))
  await expect(sync.send(input, send, highlight, () => 'R')).rejects.toThrow('transfer failed')
  expect(highlight).not.toHaveBeenCalled()
  await sync.send(input, send, highlight, () => 'R')
  expect(send).toHaveBeenCalledTimes(3)
  expect(highlight).toHaveBeenCalledWith('R')
  sync.invalidate()
  send.mockImplementationOnce(async () => { sync.invalidate() })
  highlight.mockClear()
  await sync.send(input, send, highlight, () => 'B')
  expect(highlight).not.toHaveBeenCalled()
})
