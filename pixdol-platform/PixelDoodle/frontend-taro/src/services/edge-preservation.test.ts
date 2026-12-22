import { expect, it } from 'vitest'
import { generatePatternLocalJs, sampleEdgePreservingRaster, __localGenerationJsInternals as internals } from './local-generation-js'
import palette from '@/generated/local-processing/artkal-m-series.json'
import type { PaletteColor } from '@/types/api'
import type { LocalGenerateOptions } from './local-generation'
const colors = palette as PaletteColor[]
const options: LocalGenerateOptions = { mode:'fixed_grid',grid_width:16,grid_height:16,led_size:104,pixel_size:8,use_dithering:false,palette_preset:'313',max_colors:0,similarity_threshold:0,remove_bg:false,contrast:0,saturation:0,sharpness:0,color_mode:'faithful',detail_mode:'edges' }
function raster(rgb: (x: number,y: number) => number[]) {
  const data = new Uint8ClampedArray(64*64*4)
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)data.set([...rgb(x,y),255],(y*64+x)*4)
  return {width:64,height:64,data}
}
function generate(input: ReturnType<typeof raster>, settings = options) {
  return generatePatternLocalJs({sourceWidth:64,sourceHeight:64,selectionRaster:input,midRaster:input,options:settings,colors,presets:{}})
}
it('preserves constant regions, the full frame and exact palette colours', () => {
  const rgb=colors[30].rgb,input=raster(()=>rgb),copy=input.data.slice()
  const sample=sampleEdgePreservingRaster(input,16,16)
  expect([...sample.data.slice(0,3)]).toEqual(rgb)
  expect(input.data).toEqual(copy)
  const result=generate(input)
  expect(result.grid_size).toEqual({width:16,height:16})
  expect(result.pixel_matrix.flat().every(code=>colors.find(c=>c.code===code)?.rgb.join()===rgb.join())).toBe(true)
})
it('does not create bright or dark overshoot across a hard edge', () => {
  const input=raster((x)=>x<31?[40,65,80]:[180,150,140])
  const sample=sampleEdgePreservingRaster(input,16,16)
  for(let i=0;i<sample.data.length;i+=4)for(let c=0;c<3;c++){
    expect(sample.data[i+c]).toBeGreaterThanOrEqual([40,65,80][c])
    expect(sample.data[i+c]).toBeLessThanOrEqual([180,150,140][c])
  }
})
it('bounds every refined colour error and is deterministic', () => {
  const input=raster((x,y)=>[Math.round(x*255/63),Math.round(y*255/63),80])
  const sample=sampleEdgePreservingRaster(input,16,16),result=generate(input)
  expect(generate(input).pixel_matrix).toEqual(result.pixel_matrix)
  const labs=colors.map(c=>internals.rgbToLab(c.rgb))
  result.pixel_matrix.flat().forEach((code,i)=>{
    const lab=internals.rgbToLab([...sample.data.slice(i*4,i*4+3)] as [number,number,number])
    const nearest=Math.min(...labs.map(c=>internals.labDistance(lab,c)))
    const chosen=colors.findIndex(c=>c.code===code)
    expect(chosen).toBeGreaterThanOrEqual(0)
    expect(internals.labDistance(lab,labs[chosen])).toBeLessThanOrEqual(nearest+4+1e-6)
  })
})
it('does not alter pixel-art sampling or legacy quantization', () => {
  const input=raster((x,y)=>[(x*13)%255,(y*11)%255,120])
  expect(generate(input,{...options,preserve_detail:true})).toEqual(generate(input,{...options,preserve_detail:true,detail_mode:'balanced'}))
  expect(generate(input,{...options,color_mode:'legacy'})).toEqual(generate(input,{...options,color_mode:'legacy',detail_mode:undefined}))
})
it('skips transparent padding during edge refinement instead of reading a missing palette label', () => {
  const input = raster(() => colors[30].rgb)
  for (let y = 0; y < 64; y++) for (let x = 32; x < 64; x++) input.data[(y * 64 + x) * 4 + 3] = 0
  const result = generate(input)
  expect(result.pixel_matrix.every(row => row.slice(0, 8).every(code => code !== null))).toBe(true)
  expect(result.pixel_matrix.every(row => row.slice(8).every(code => code === null))).toBe(true)
  expect(result.total_beads).toBe(16 * 8)
})
