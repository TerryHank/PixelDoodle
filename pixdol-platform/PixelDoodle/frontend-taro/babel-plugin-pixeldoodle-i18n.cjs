module.exports = function pixelDoodleI18nPlugin({ types: t }) {
  const importName = '__pdTranslate'
  const containsChinese = (value) => /[\u4e00-\u9fff]/.test(value)
  const shouldProcess = (state) => {
    const filename = String(state.filename || '').replace(/\\/g, '/')
    return filename.includes('/frontend-taro/src/') && !filename.endsWith('/src/i18n/runtime.ts')
  }
  const call = (value) => t.callExpression(t.identifier(importName), [value])
  const mark = (state) => { state.__pixelDoodleNeedsI18n = true }

  return {
    visitor: {
      Program: {
        exit(path, state) {
          if (!state.__pixelDoodleNeedsI18n) return
          path.unshiftContainer('body', t.variableDeclaration('const', [
            t.variableDeclarator(
              t.identifier(importName),
              t.memberExpression(
                t.callExpression(t.identifier('require'), [t.stringLiteral('@/i18n/runtime')]),
                t.identifier('translateText')
              )
            )
          ]))
        }
      },
      JSXText(path, state) {
        if (!shouldProcess(state) || !containsChinese(path.node.value)) return
        mark(state)
        path.replaceWith(t.jsxExpressionContainer(call(t.stringLiteral(path.node.value))))
      },
      StringLiteral(path, state) {
        if (!shouldProcess(state) || !containsChinese(path.node.value)) return
        const parent = path.parentPath
        if (
          parent.isImportDeclaration() || parent.isExportAllDeclaration() ||
          parent.isExportNamedDeclaration() ||
          (parent.isObjectProperty() && parent.node.key === path.node && !parent.node.computed) ||
          (parent.isCallExpression() && parent.node.callee.type === 'Identifier' && parent.node.callee.name === importName)
        ) return
        mark(state)
        if (parent.isJSXAttribute()) {
          path.replaceWith(t.jsxExpressionContainer(call(t.stringLiteral(path.node.value))))
        } else {
          path.replaceWith(call(t.stringLiteral(path.node.value)))
        }
      },
      TemplateLiteral(path, state) {
        if (!shouldProcess(state) || !path.node.quasis.some((item) => containsChinese(item.value.cooked || ''))) return
        if (path.parentPath.isCallExpression() && path.parentPath.node.callee.type === 'Identifier' && path.parentPath.node.callee.name === importName) return
        mark(state)
        path.replaceWith(call(path.node))
      }
    }
  }
}
