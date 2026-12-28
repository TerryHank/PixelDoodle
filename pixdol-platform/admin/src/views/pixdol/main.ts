import { createApp } from 'vue'
import {
  ElAlert, ElButton, ElDatePicker, ElDialog, ElDropdown, ElEmpty, ElForm, ElInput,
  ElInputNumber, ElLoading, ElPagination, ElRadio, ElRadioGroup, ElSelect, ElTable,
  ElTimeline, ElTooltip, provideGlobalConfig
} from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import './style.css'
import './dashboard.css'
import './records.css'
import App from './App.vue'

const app = createApp(App)
for (const component of [
  ElAlert, ElButton, ElDatePicker, ElDialog, ElDropdown, ElEmpty, ElForm, ElInput,
  ElInputNumber, ElLoading, ElPagination, ElRadio, ElRadioGroup, ElSelect, ElTable,
  ElTimeline, ElTooltip
]) app.use(component)
provideGlobalConfig({ locale: zhCn }, app, true)
app.mount('#app')
