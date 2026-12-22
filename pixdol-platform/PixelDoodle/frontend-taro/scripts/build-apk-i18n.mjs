import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const resources = path.join(
  root,
  '.codex-artifacts',
  'apk-analysis-f691f7fecf294599',
  'jadx',
  'resources',
  'res'
)

function decodeXml(value) {
  return value
    .replace(/<xliff:g[^>]*>(.*?)<\/xliff:g>/gs, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\\'/g, "'")
    .trim()
}

function readStrings(file) {
  const xml = fs.readFileSync(file, 'utf8')
  const result = new Map()
  for (const match of xml.matchAll(/<string\s+name="([^"]+)"[^>]*>(.*?)<\/string>/gs)) {
    result.set(match[1], decodeXml(match[2]))
  }
  return result
}

const chinese = readStrings(path.join(resources, 'values-zh', 'strings.xml'))
const english = readStrings(path.join(resources, 'values', 'strings.xml'))
const translations = {}
for (const [name, source] of chinese) {
  const translated = english.get(name)
  if (
    translated &&
    /[\u4e00-\u9fff]/.test(source) &&
    !/[\u4e00-\u9fff]/.test(translated)
  ) {
    translations[source] = translated
  }
}

const destination = path.join(root, 'frontend-taro', 'src', 'i18n', 'apk-strings.generated.json')
fs.mkdirSync(path.dirname(destination), { recursive: true })
fs.writeFileSync(destination, `${JSON.stringify(translations, null, 2)}\n`)
console.log(`generated ${Object.keys(translations).length} APK translations -> ${destination}`)
