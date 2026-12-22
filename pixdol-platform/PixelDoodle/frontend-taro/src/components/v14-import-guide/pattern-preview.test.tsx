// @vitest-environment jsdom
import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
const mocks=vi.hoisted(()=>({width:254,height:260,query:vi.fn(),resize:undefined as undefined|(()=>void),canvas:vi.fn()}))
vi.mock('@tarojs/taro',()=>({default:{nextTick:(cb:()=>void)=>cb(),createSelectorQuery:mocks.query,onWindowResize:(cb:()=>void)=>{mocks.resize=cb},offWindowResize:vi.fn()}}))
vi.mock('@tarojs/components',async()=>{const {createElement}=await import('react');return {View:({children,...props}:any)=>createElement('div',props,children),Text:({children}:any)=>createElement('span',{},children)}})
vi.mock('@/components/canvas-panel',()=>({CanvasPanel:(props:any)=>{mocks.canvas(props);return <div data-canvas />}}))
import { ImportPatternPreview } from './pattern-preview'
beforeEach(()=>{vi.clearAllMocks();mocks.width=254;mocks.height=260;const q={select:()=>q,boundingClientRect:()=>q,exec:(cb:(r:unknown[])=>void)=>cb([{width:mocks.width,height:mocks.height}])};mocks.query.mockReturnValue(q)})
it.each([[104,104],[104,52],[52,104]])('fits %sx%s inside the measured dialog viewport',async(w,h)=>{
  const root=createRoot(document.createElement('div'));const matrix=Array.from({length:h},()=>Array(w).fill('A'))
  await act(async()=>root.render(<ImportPatternPreview matrix={matrix} colorLookup={{A:'#fff'}}/>))
  let props=mocks.canvas.mock.calls.at(-1)![0]
  expect(props.viewTransform.width).toBe(254);expect(props.viewTransform.height).toBe(260)
  expect(props.displayMaxPatternDim).toBeLessThanOrEqual(260)
  expect(props.viewTransform.x).toBeGreaterThanOrEqual(0);expect(props.viewTransform.y).toBeGreaterThanOrEqual(0)
  mocks.width=309;mocks.height=305;await act(async()=>mocks.resize?.())
  props=mocks.canvas.mock.calls.at(-1)![0];expect(props.viewTransform.width).toBe(309)
  expect(props.pixelMatrix).toBe(matrix);expect(props.activeCodes).toEqual([])
  await act(async()=>root.unmount())
})
it('ignores stale layout callbacks after closing',async()=>{
  let finish!:(r:unknown[])=>void;const q={select:()=>q,boundingClientRect:()=>q,exec:(cb:(r:unknown[])=>void)=>{finish=cb}};mocks.query.mockReturnValue(q)
  const root=createRoot(document.createElement('div'));await act(async()=>root.render(<ImportPatternPreview matrix={[[null]]} colorLookup={{}}/>));await act(async()=>root.unmount())
  await act(async()=>finish([{width:300,height:300}]))
  expect(mocks.canvas).not.toHaveBeenCalled()
})
