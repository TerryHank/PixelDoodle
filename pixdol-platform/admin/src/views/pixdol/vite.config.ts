import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
const api = 'http://127.0.0.1:18620'
export default defineConfig({
  plugins: [vue()],
  css: { postcss: { plugins: [] } },
  resolve: { alias: { dayjs: resolve('node_modules/dayjs') } },
  server: {
    host: '127.0.0.1',
    port: 18621,
    fs: { allow: [resolve('../..')] },
    proxy: {
      '/admin-api': api,
      '/app-api': api,
      '/scan': api,
      '/ws': { target: api, ws: true, changeOrigin: false }
    }
  },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: { output: { manualChunks: { charts: ['echarts'], element: ['element-plus'] } } }
  }
})
