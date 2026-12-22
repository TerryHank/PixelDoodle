import Taro, { useDidShow, useDidHide } from '@tarojs/taro'
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { Text, View } from '@tarojs/components'
import { diagnosticErrorKind, homePageStack, recordHomeDiagnostic } from '@/services/home-diagnostics'
import { startHomeRecovery, type HomeLayoutResult } from './controller'
import './index.scss'

export function useHomeRecovery(stage: string, overlay: boolean, enabled: boolean) {
  const [revision, setRevision] = useState(0)
  const [failure, setFailure] = useState('')
  const [visible, setVisible] = useState(false)
  const cancel = useRef<(() => void) | undefined>(undefined)
  const state = useRef({ stage, overlay, enabled })
  state.current = { stage, overlay, enabled }
  const visibleRef = useRef(false)
  const eligible = enabled && stage === 'landing' && !overlay

  const inspect = (done: (result: HomeLayoutResult) => void) => {
    Taro.nextTick(() => {
      if (!visibleRef.current || !state.current.enabled || state.current.stage !== 'landing' || state.current.overlay) return
      try {
        const query = Taro.createSelectorQuery()
        query.select('.home-page').boundingClientRect()
        query.selectAll('.v13-entry-card').boundingClientRect()
        query.select('.app-tab-bar').boundingClientRect()
        query.exec(rows => {
          const valid = (rect: { width?: number; height?: number } | null) => Boolean(rect && Number(rect.width) > 0 && Number(rect.height) > 0)
          done({ root: valid(rows?.[0]), cards: (rows?.[1] || []).filter(valid).length, tab: valid(rows?.[2]) })
        })
      } catch { done({ root: false, cards: 0, tab: false }) }
    })
  }
  const begin = (alreadyRebuilt = false) => {
    cancel.current?.()
    if (!visibleRef.current || !state.current.enabled || state.current.stage !== 'landing' || state.current.overlay) return
    setFailure('')
    cancel.current = startHomeRecovery({
      alreadyRebuilt,
      inspect,
      rebuild: () => setRevision(value => value + 1),
      fail: () => setFailure(recordHomeDiagnostic('home-fallback', state.current)),
      record: (event, result, recovery) => recordHomeDiagnostic(event, { ...state.current, ...result, recovery })
    })
  }
  useDidShow(() => {
    if (!state.current.enabled) return
    visibleRef.current = true
    recordHomeDiagnostic('home-show', { ...state.current, after: homePageStack() })
    setVisible(true)
    begin()
  })
  useDidHide(() => {
    visibleRef.current = false
    cancel.current?.()
    if (state.current.enabled) recordHomeDiagnostic('home-hide', { ...state.current, after: homePageStack() })
    setVisible(false)
  })
  useEffect(() => {
    if (visible) begin()
    if (!eligible) setFailure('')
    return () => cancel.current?.()
  }, [eligible, visible])
  useEffect(() => () => { visibleRef.current = false; cancel.current?.() }, [])

  const renderFailed = (error: unknown) => {
    cancel.current?.()
    setFailure(recordHomeDiagnostic('home-render-error', { ...state.current, errorKind: diagnosticErrorKind(error) }))
  }
  const retry = () => {
    recordHomeDiagnostic('home-retry', state.current)
    // The explicit retry clears the error boundary; the subsequent cycle still has one rebuild limit.
    setRevision(value => value + 1)
    begin(true)
  }
  return { revision, failure: eligible ? failure : '', retry, renderFailed }
}

export class HomeDisplayBoundary extends Component<{ children: ReactNode; onError: (error: unknown) => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) { this.props.onError(error) }
  render() { return this.state.failed ? null : this.props.children }
}

export function HomeRecoveryNotice({ id, onRetry }: { id: string; onRetry: () => void }) {
  if (!id) return null
  return <View className='home-recovery-notice' role='alert'>
    <Text>首页内容未恢复</Text>
    <Text className='home-recovery-notice__id'>诊断编号：{id}</Text>
    <View className='home-recovery-notice__retry' onClick={onRetry}><Text>重试</Text></View>
  </View>
}
