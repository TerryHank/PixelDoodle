import { describe, expect, it } from 'vitest'
import { getAppPages } from './app-pages'

describe('app pages', () => {
  it('removes the public community page from every app build', () => {
    expect(getAppPages()).not.toContain('pages/community/index')
  })

  it('keeps the local creation and sharing pages available', () => {
    expect(getAppPages()).toEqual(expect.arrayContaining([
      'pages/home/index',
      'pages/local-gallery/index',
      'pages/settings/index'
    ]))
  })
})
