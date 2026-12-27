import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts/core'
import { LineChart, BarChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([LineChart, BarChart, PieChart, GridComponent, TooltipComponent, CanvasRenderer])
export const violet = '#7455ee'
export const mint = '#25bba2'
export const lavender = '#b7a7ff'
export const apricot = '#ffad57'

export function fade(color: string) {
  return new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: color + '56' },
    { offset: 0.74, color: color + '13' },
    { offset: 1, color: color + '03' }
  ])
}

export function useChart(options: () => echarts.EChartsCoreOption) {
  const container = ref<HTMLDivElement>()
  let chart: echarts.ECharts | undefined
  const draw = (option: echarts.EChartsCoreOption) =>
    chart?.setOption(
      {
        textStyle: { fontFamily: 'Inter, Segoe UI, Microsoft YaHei UI, sans-serif' },
        animationDuration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 380,
        ...option
      },
      true
    )
  const observer = new ResizeObserver(() => {
    const el = container.value
    if (el && chart && (chart.getWidth() !== el.clientWidth || chart.getHeight() !== el.clientHeight)) {
      chart.resize()
    }
  })
  onMounted(() => {
    chart = echarts.init(container.value!)
    observer.observe(container.value!)
    draw(options())
  })
  watch(options, draw, { flush: 'post' })
  onBeforeUnmount(() => {
    observer.disconnect()
    chart?.dispose()
  })
  return container
}
