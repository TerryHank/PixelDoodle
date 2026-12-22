import { getAppPages } from './app-pages'

export default defineAppConfig({
  pages: getAppPages(),
  lazyCodeLoading: 'requiredComponents',
  window: {
    navigationStyle: 'custom',
    navigationBarTextStyle: 'black',
    backgroundTextStyle: 'light',
    backgroundColor: '#FFFFFF'
  }
})
