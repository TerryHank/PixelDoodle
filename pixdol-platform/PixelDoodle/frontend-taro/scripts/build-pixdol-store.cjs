const path = require('node:path')
const { spawnSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const taro = require.resolve('@tarojs/cli/bin/taro')
const env = {
  ...process.env, PIXDOL_STORE:'1', TARO_OUTPUT_ROOT:process.env.TARO_OUTPUT_ROOT || 'dist-store',
  RAYON_NUM_THREADS:'2'
}
const result = spawnSync(process.execPath, ['--require', path.join(__dirname,'store-build-workers.cjs'),taro,'build','--type','h5'], {
  cwd:root,env,stdio:'inherit'
})
if(result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)

const fs = require('node:fs')
const zlib = require('node:zlib')
const sharp = require('sharp')
const output = path.resolve(root, env.TARO_OUTPUT_ROOT)
const indexFile = path.join(output, 'index.html')
const preload = []

// Preload the landing route in parallel with Taro's runtime, using the hashes
// produced by this build. Ignore old chunks left behind by incremental builds.
const html = fs.readFileSync(indexFile, 'utf8')
const runtime = html.match(/src="\/(js\/app\.[^"]+\.js)"/)?.[1]
const loader = runtime ? fs.readFileSync(path.join(output, runtime), 'utf8') : ''
const homeChunk = loader.match(/"path":"pages\/home\/index"[^}]*?\.e\((\d+)\)/)?.[1]
for (const folder of ['js', 'css']) {
  for (const name of fs.readdirSync(path.join(output, folder))) {
    const hash = name.match(/\.([0-9a-f]{8,})\.(?:js|css)$/)?.[1]
    if (!hash) continue
    const relative = folder + '/' + name
    const filename = path.join(output, relative)
    const entry = html.includes('/' + relative)
    if (!entry && !loader.includes(hash.slice(0, 8))) continue
    const source = fs.readFileSync(filename)
    if (!entry && homeChunk && name.startsWith(homeChunk + '.')) {
      const type = folder === 'js' ? 'script' : 'style'
      preload.push(`<link rel="preload" as="${type}" href="/${relative}">`)
    }
    fs.writeFileSync(filename + '.gz', zlib.gzipSync(source, {level: 9}))
    fs.writeFileSync(filename + '.br', zlib.brotliCompressSync(source, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 }
    }))
  }
}
const splash = fs.readFileSync(path.join(__dirname, 'store-launch.html'), 'utf8')
async function finishStoreBuild() {
  let launchLogo = ''
  // Retain the source PNG for clients that do not advertise WebP support.
  for (const directory of ['launch', 'home']) {
    const base = 'static/images/assets/v13/' + directory
    for (const name of fs.readdirSync(path.join(output, base))) {
      if (!name.endsWith('.png')) continue
      const file = path.join(output, base, name)
      const size = fs.statSync(file).size
      if (size < 15000) continue
      const encoded = await sharp(file).webp({lossless: true, effort: 5}).toBuffer()
      if (directory === 'launch' && name === 'logo.png' && encoded.length < 24576) {
        launchLogo = `<source type="image/webp" srcset="data:image/webp;base64,${encoded.toString('base64')}">`
        continue
      }
      if (encoded.length < size) fs.writeFileSync(file + '.webp', encoded)
    }
  }
  // Discover the remaining above-the-fold icons before the framework mounts.
  const icons = ['common/power', 'common/link', 'tabs/bean', 'home/logo', 'home/background']
  for (const id of ['free-create', 'photo-import', 'pixel-import', 'library']) {
    icons.push('home/card-' + id, 'home/button-' + id)
  }
  for (const name of icons) {
    preload.push(`<link rel="preload" as="image" fetchpriority="low" href="/static/images/assets/v13/${name}.png">`)
  }
  // Inline the tiny theme variables so the bear can paint before the app CSS round trip.
  const entry = html.replace(/<link href="\/(css\/app\.[^"]+\.css)" rel="stylesheet"\s*\/?>/, (tag, file) => {
    const css = fs.readFileSync(path.join(output, file), 'utf8')
    return css.length <= 4096 && !/url\(|@import|<\/style/i.test(css) ? `<style>${css}</style>` : tag
  })
  fs.writeFileSync(indexFile, entry
    .replace(/<title>.*?<\/title>/, '<title>创物集 DIY 拼豆</title>' + preload.join(''))
    .replace('<body>', '<body>' + splash.replace('<!-- launch-logo -->', launchLogo)))
}

finishStoreBuild().catch(error => {
  console.error(error)
  process.exitCode = 1
})
