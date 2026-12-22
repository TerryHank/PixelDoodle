import { expect, it } from 'vitest'
import { generatePatternLocalJs, sampleFaithfulRaster } from './local-generation-js'
import type { LocalGenerateOptions } from './local-generation'
import type { PaletteColor } from '@/types/api'
const options: LocalGenerateOptions = { mode: 'fixed_grid', grid_width: 24, grid_height: 24, led_size: 104, pixel_size: 8, use_dithering: false, palette_preset: 'all', max_colors: 0, similarity_threshold: 0, remove_bg: false, contrast: 0, saturation: 0, sharpness: 0, color_mode: 'faithful' }
const color = (code: string, rgb: number[]) => ({ code, name: code, hex: '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join(''), rgb }) as PaletteColor
const colors = [color('WHITE', [255,255,255]), color('RED', [197,35,64]), color('BROWN', [128,81,54])]
function raster(width: number, height: number, rgbAt: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y=0;y<height;y++) for(let x=0;x<width;x++) data.set([...rgbAt(x,y),255],(y*width+x)*4)
  return { width, height, data }
}
function generate(midRaster: ReturnType<typeof raster>, settings = options, palette = colors) {
  return generatePatternLocalJs({ sourceWidth: midRaster.width, sourceHeight: midRaster.height, midRaster, selectionRaster: midRaster, options: settings, colors: palette, presets: { all: { label: 'All', codes: palette.map(c=>c.code) } } })
}
it.each([false,true])('preserves a complete red cell below 0.5 percent in pixel-art=%s', preserve_detail => {
  const input = raster(96,96,(x,y)=>x<4&&y<4?colors[1].rgb:colors[0].rgb)
  const original = input.data.slice()
  const result = generate(input,{...options,preserve_detail})
  expect(result.pixel_matrix[0][0]).toBe('RED')
  expect(result.color_summary.find(c=>c.code==='RED')?.count).toBe(1)
  expect(input.data).toEqual(original)
})
it('matches more than forty exact palette colours without implicit reduction', () => {
  const palette = Array.from({length:64},(_,i)=>color(`C${i}`,[i*4,255-i*3,(i%7)*30]))
  const input = raster(256,4,x=>palette[Math.floor(x/4)].rgb)
  const result = generate(input,{...options,grid_width:64,grid_height:1},palette)
  expect(result.pixel_matrix[0]).toEqual(palette.map(c=>c.code))
  expect(result.color_summary).toHaveLength(64)
})
it('samples photos by mean and pixel art by centre without implicit enhancement', () => {
  const input=raster(4,4,(x,y)=>x===2&&y===2?[192,32,48]:[128,16,32])
  expect([...sampleFaithfulRaster(input,1,1,false).data]).toEqual([132,17,33,255])
  expect([...sampleFaithfulRaster(input,1,1,true).data]).toEqual([192,32,48,255])
})
it('keeps transparent board padding empty and excludes it from used colours', () => {
  const input = raster(8, 4, (x) => x < 4 ? colors[1].rgb : colors[0].rgb)
  for (let y = 0; y < 4; y++) for (let x = 4; x < 8; x++) input.data[(y * 8 + x) * 4 + 3] = 0
  const result = generate(input, { ...options, grid_width: 2, grid_height: 1 })
  expect(result.pixel_matrix).toEqual([['RED', null]])
  expect(result.color_summary).toEqual([expect.objectContaining({ code: 'RED', count: 1 })])
  expect(result.total_beads).toBe(1)
})
it('keeps transparent board padding empty in the compatible legacy path', () => {
  const input = raster(8, 4, () => colors[1].rgb)
  for (let y = 0; y < 4; y++) for (let x = 4; x < 8; x++) input.data[(y * 8 + x) * 4 + 3] = 0
  const result = generate(input, { ...options, color_mode: 'legacy', preserve_detail: true, grid_width: 2, grid_height: 1 })
  expect(result.pixel_matrix).toEqual([['RED', null]])
  expect(result.color_summary).toEqual([expect.objectContaining({ code: 'RED', count: 1 })])
})
it('averages partially transparent edge cells without blending transparent black into the colour', () => {
  const input = raster(4, 4, () => colors[1].rgb)
  for (let y = 0; y < 4; y++) for (let x = 2; x < 4; x++) input.data[(y * 4 + x) * 4 + 3] = 0
  expect([...sampleFaithfulRaster(input, 1, 1, false).data]).toEqual([197, 35, 64, 128])
})
it('honours an explicit colour cap and never leaves the allowed palette', () => {
  const input=raster(96,96,(x,y)=>colors[(Math.floor(x/4)+Math.floor(y/4))%3].rgb)
  const result=generate(input,{...options,max_colors:2})
  expect(result.color_summary.length).toBeLessThanOrEqual(2)
  expect(result.pixel_matrix.flat().every(code=>colors.some(c=>c.code===code))).toBe(true)
})
it('retains legacy output when color_mode is omitted', () => {
  const input=raster(96,96,()=>[200,80,65])
  expect(generate(input,{...options,color_mode:undefined})).toEqual(generate(input,{...options,color_mode:'legacy'}))
})
