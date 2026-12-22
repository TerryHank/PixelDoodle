// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('hides only background back/connection buttons while a sheet is open, then restores them', () => {
  const css = readFileSync('src/pages/home/index.scss', 'utf8')
  const rule = css.match(/\.home-page--overlay-open[\s\S]*?\}/)![0]
  const style = document.createElement('style')
  style.textContent = rule
  document.head.appendChild(style)
  const page = document.createElement('div')
  page.className = 'home-page home-page--weapp'
  page.innerHTML = '<div class="v13-editor-shell"><button class="page-header__back">背景返回</button></div><div class="v13-home-shell"><button class="v13-home__connection">连接</button></div><div class="home-material-library"><button class="page-header__back">浮窗返回</button></div>'
  document.body.appendChild(page)
  const background = page.querySelector('.v13-editor-shell button')!
  const connection = page.querySelector('.v13-home-shell button')!
  const modalBack = page.querySelector('.home-material-library button')!
  try {
    expect(getComputedStyle(background).visibility).toBe('visible')
    page.classList.add('home-page--overlay-open')
    for (const button of [background, connection]) {
      expect(getComputedStyle(button).visibility).toBe('hidden')
      expect(getComputedStyle(button).pointerEvents).toBe('none')
    }
    expect(getComputedStyle(modalBack).visibility).toBe('visible')
    page.classList.remove('home-page--overlay-open')
    expect(getComputedStyle(background).visibility).toBe('visible')
  } finally { page.remove(); style.remove() }
})

it('covers all home sheets without changing non-mini-program pages', () => {
  const source = readFileSync('src/pages/home/index.shared.tsx', 'utf8')
  expect(source).toContain("currentEnv === 'weapp' && Boolean(isPairSheetOpen || isSettingsSheetOpen || weappImportMode || isMaterialLibraryOpen)")
  expect(source).toContain("hideBackgroundBack ? 'home-page--overlay-open' : ''")
})
