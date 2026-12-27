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
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 }
    }))
  }
}
const splash = fs.readFileSync(path.join(__dirname, 'store-launch.html'), 'utf8')
fs.writeFileSync(indexFile, html
  .replace(/<title>.*?<\/title>/, '<title>创物集 DIY 拼豆</title>' + preload.join(''))
  .replace('<body>', '<body>' + splash))
