import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('opens a local work directly in the editor and reserves the old sheet for an explicit management button', () => {
  const source = readFileSync('src/pages/local-gallery/index.tsx', 'utf8')
  expect(source).toContain("className='local-gallery-card__open' onClick={() => void continueEditing(entry)}")
  expect(source).toContain("className='local-gallery-card__manage'")
  expect(source).toContain('onClick={() => openEntry(entry)}')
  expect(source).not.toContain('onLongPress')
})

it('hydrates the selected history entry before navigating to the canonical editor page', () => {
  const source = readFileSync('src/pages/local-gallery/index.tsx', 'utf8')
  const handler = source.slice(source.indexOf('async function continueEditing'), source.indexOf('async function confirmDelete'))
  expect(handler.indexOf('prepareLocalGalleryEdit(entry)')).toBeLessThan(handler.indexOf("navigateAppTab('/pages/home/index')"))
})
