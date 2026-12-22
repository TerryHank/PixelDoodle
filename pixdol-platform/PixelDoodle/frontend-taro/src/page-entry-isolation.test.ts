import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import ts from 'typescript'
import { getAppPages } from './app-pages'

it('keeps registered page entries from importing other registered page entries', () => {
  const root = path.resolve('src')
  const entries = new Set(getAppPages().map(page => path.resolve(root, `${page}.tsx`)))
  for (const file of entries) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
      const specifier = node.moduleSpecifier
      if (!specifier || !ts.isStringLiteral(specifier)) continue
      const target = specifier.text
      if (!target.startsWith('.') && !target.startsWith('@/')) continue
      const base = target.startsWith('@/') ? path.resolve(root, target.slice(2)) : path.resolve(path.dirname(file), target)
      const resolved = [base, `${base}.tsx`, `${base}.ts`, path.join(base, 'index.tsx')].find(candidate => existsSync(candidate) && /\.tsx?$/.test(candidate))
      expect(entries.has(resolved || ''), `${file} must not import page entry ${target}`).toBe(false)
    }
  }
  expect(getAppPages()).toContain('pages/tool/index')
  expect(readFileSync('src/pages/tool/index.tsx', 'utf8')).toContain('../home/index.shared')
})

it('keeps sharing enabled for legacy links while producing the canonical home link', () => {
  const legacyConfig = readFileSync('src/pages/tool/index.config.ts', 'utf8')
  expect(legacyConfig).toContain('enableShareAppMessage: true')
  expect(legacyConfig).toContain('enableShareTimeline: true')
  expect(readFileSync('src/pages/home/index.shared.tsx', 'utf8')).toContain("path: '/pages/home/index'")
})
