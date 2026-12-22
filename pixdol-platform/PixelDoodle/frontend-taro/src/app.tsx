import { inStore } from '@/services/pixdol'
import Taro from '@tarojs/taro'
import {
  reportAppTelemetry,
  reportInstallationOnce
} from '@/services/app-management-service'
import './app.scss'

if (inStore && typeof document !== 'undefined') document.documentElement.classList.add('ps-store')

export default function App({ children }) {
  Taro.useLaunch(() => {
    if (inStore) return
    let system = {}
    try {
      const info = Taro.getSystemInfoSync()
      system = {
        platform: info.platform,
        brand: info.brand,
        model: info.model,
        system: info.system,
        version: info.version
      }
    } catch {}
    void reportInstallationOnce({ app_version: '14.3.45', ...system }).catch(() => undefined)
  })

  Taro.useError((error) => {
    if (inStore) return
    void reportAppTelemetry('crash', {
      app_version: '14.3.45',
      error: String(error).slice(0, 4000)
    }).catch(() => undefined)
  })

  Taro.useUnhandledRejection((event) => {
    if (inStore) return
    void reportAppTelemetry('crash', {
      app_version: '14.3.45',
      error: String(event.reason?.message || event.reason || 'Unhandled rejection').slice(0, 4000)
    }).catch(() => undefined)
  })

  return children
}
