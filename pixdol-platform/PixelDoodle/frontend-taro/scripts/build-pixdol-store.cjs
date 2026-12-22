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
process.exitCode=result.status??1
