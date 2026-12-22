import Taro from '@tarojs/taro'
import { getRuntimeEnv } from '@/utils/runtime-env'
import { diagnosticErrorKind, homePageStack, recordHomeDiagnostic } from './home-diagnostics'

let navigating = false

function normalizeTabRoute(path: string) {
  const route = path.split('?')[0].replace(/^\//, '')
  return route === 'pages/tool/index' ? 'pages/home/index' : route
}

// Keep native tab pages alive: redirectTo destroys the page and its canvas on every switch.
export async function navigateAppTab(url: string) {
  const weapp = getRuntimeEnv() === 'weapp'
  const started = Date.now()
  if (navigating) {
    if (weapp) recordHomeDiagnostic('navigation-ignored', { target: url, before: homePageStack() })
    return
  }
  navigating = true
  if (weapp) recordHomeDiagnostic('navigation-start', { target: url, before: homePageStack() })
  try {
    if (!weapp) {
      await Taro.redirectTo({ url })
      return
    }
    const pages = Taro.getCurrentPages()
    const route = normalizeTabRoute(url)
    const index = pages.findIndex(page => normalizeTabRoute(page.route || '') === route)
    const destination = route === 'pages/home/index' ? url.replace(/^\/?pages\/tool\/index/, '/pages/home/index') : url
    if (index === pages.length - 1 && index >= 0) {
      recordHomeDiagnostic('navigation-complete', { target: url, after: homePageStack(), elapsedMs: Date.now() - started })
      return
    }
    if (index >= 0) {
      await Taro.navigateBack({ delta: pages.length - 1 - index })
    } else if (pages.length < 10) {
      await Taro.navigateTo({ url: destination })
    } else {
      await Taro.redirectTo({ url: destination })
    }
    recordHomeDiagnostic('navigation-complete', { target: url, after: homePageStack(), elapsedMs: Date.now() - started })
  } catch (error) {
    if (weapp) recordHomeDiagnostic('navigation-failed', { target: url, after: homePageStack(), errorKind: diagnosticErrorKind(error), elapsedMs: Date.now() - started })
    throw error
  } finally {
    navigating = false
  }
}
