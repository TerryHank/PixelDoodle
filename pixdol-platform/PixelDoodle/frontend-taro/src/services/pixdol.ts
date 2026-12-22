import type { PixelMatrix } from '@/types/api'

declare const __PIXDOL_STORE__: boolean
declare const __PIXDOL_URL__: string

export const inStore = typeof __PIXDOL_STORE__ !== 'undefined' && __PIXDOL_STORE__
const origin = typeof __PIXDOL_URL__ !== 'undefined' ? __PIXDOL_URL__ : ''
export const studioUrl = (path: string) => origin + '/studio-api/' + path

export interface Station {
  id: string
  code: string
  name: string
  price: number
  demo: boolean
  connected: boolean
  fault: string
  side: number
  authority: string
  state: string
}
export interface Ticket {
  id: string
  key: string
  device_id: string
  stage: string
  amount: number
  channel: string
  deadline?: number
  pay_data?: Record<string, string>
  qr?: string
}
export interface Sheet {
  title: string
  matrix: PixelMatrix
  palette: string
  work: string
  version: number
}
type CloudVersion = { id: string; work_id: string; title: string; version_no: number; created: number }
type Vault = {order:string; key:string}

function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), v => v.toString(16).padStart(2,'0')).join('')
}

export async function studioRequest<T>(path:string, init:RequestInit={}):Promise<T> {
  const res=await fetch(studioUrl(path),{...init,cache:'no-store'})
  const data=await res.json().catch(()=>null)
  if(!res.ok || !data) throw new Error(data?.msg || data?.detail || '请检查门店服务连接')
  return data as T
}

export function stationCode() {
  const url=new URL(window.location.href)
  const query=new URLSearchParams(url.hash.split('?')[1]||'')
  const code=url.searchParams.get('code') || query.get('code')
  if(code) sessionStorage.setItem('pixdol:station',code)
  return code || sessionStorage.getItem('pixdol:station') || ''
}

export function getStation(){
  return studioRequest<Station>('station?code='+encodeURIComponent(stationCode()))
}

export async function checkout(device:Station, channel:'WX'|'ALI') {
  const name='pixdol:pending:'+device.code+':'+channel
  const key=localStorage.getItem(name)||randomKey()
  localStorage.setItem(name,key)
  const fixed=/MicroMessenger|AlipayClient/i.test(navigator.userAgent)
  const res=await studioRequest<Ticket>('orders',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:device.code,channel,scene:fixed?'FIXED':'DYNAMIC',key})
  })
  const ticket={...res,key}
  rememberTicket(device,ticket)
  localStorage.removeItem(name)
  return ticket
}

export function rememberTicket(device:Station,ticket:Ticket){
  localStorage.setItem('pixdol:order:'+device.code,JSON.stringify({id:ticket.id,key:ticket.key,qr:ticket.qr}))
}

export async function refreshTicket(device:Station):Promise<Ticket|null>{
  const saved=localStorage.getItem('pixdol:order:'+device.code)
  if(!saved)return null
  const {id,key,qr}=JSON.parse(saved)
  const current=await studioRequest<Ticket>('orders/'+encodeURIComponent(id),{headers:{'X-Order-Key':key}})
  if(current.device_id!==device.id)throw new Error('请扫描本机的设备码')
  return {...current,key,qr}
}

export function invokeCheckout(ticket:Ticket) {
  const payload=ticket.pay_data
  if(!payload || payload.qr || payload.simulation)return
  const api=window as any
  if(ticket.channel==='WX' && api.WeixinJSBridge) {
    api.WeixinJSBridge.invoke('getBrandWCPayRequest',payload,()=>{})
  }else if(ticket.channel==='ALI' && api.AlipayJSBridge) {
    api.AlipayJSBridge.call('tradePay',{tradeNO:payload.tradeNO},()=>{})
  }else throw new Error('请使用对应支付应用扫码并完成支付')
}

export async function control(device:Station,ticket:Ticket,matrix?:PixelMatrix) {
  const action=matrix?'display':'finish'
  return studioRequest<{stage:string;bytes?:number}>('boards/'+encodeURIComponent(device.code)+'/'+action,{
    method:'POST',headers:{'X-Order-Key':ticket.key,'Content-Type':'application/json'},
    body:JSON.stringify({order:ticket.id,matrix})
  })
}

const vaultKey='pixdol:private-workspace'
const pendingPrefix='pixdol:pending-work:'
let registration:Promise<Vault>|null=null
async function vault():Promise<Vault> {
  const saved=localStorage.getItem(vaultKey)
  if(saved)return JSON.parse(saved)
  if(!registration)registration=studioRequest<Vault>('works/workspace/new',{method:'POST'}).then(v=>{
    localStorage.setItem(vaultKey,JSON.stringify(v))
    return v
  }).finally(()=>{registration=null})
  return registration
}

export const newSheetId=()=>randomKey().slice(0,32)
export function pendingCount(){
  return Object.keys(localStorage).filter(k=>k.startsWith(pendingPrefix)).length
}
export async function versions(){
  const {key,order}=await vault()
  return studioRequest<CloudVersion[]>('works?order='+order,{headers:{'X-Order-Key':key}})
}
export async function restoreVersion(version:CloudVersion) {
  const {key,order}=await vault()
  const result=await studioRequest<Sheet>('works/'+version.id+'?order='+order,{headers:{'X-Order-Key':key}})
  return {...result,work:newSheetId(),version:0}
}

const uploading=new Map<string,Promise<number>>()
async function uploadLatest(work:string) {
  const slot=pendingPrefix+work
  const scope=await vault()
  const headers={'X-Order-Key':scope.key}
  let version=Number(localStorage.getItem('pixdol:version:'+work)||0)
  while(localStorage.getItem(slot)) {
    const raw=localStorage.getItem(slot)!
    const doc=JSON.parse(raw) as Sheet
    version=Math.max(version,doc.version)
    const data=new FormData()
    data.append('order',scope.order)
    data.append('baseVersion',String(version))
    data.append('progress','100')
    data.append('title',doc.title)
    data.append('file',new Blob([raw],{type:'application/json'}),'pattern.json')
    const result=await studioRequest<{version:number}>('works/'+work,{method:'POST',headers,body:data})
    version=result.version
    localStorage.setItem('pixdol:version:'+work,String(version))
    if(localStorage.getItem(slot)===raw)localStorage.removeItem(slot)
  }
  return version
}

export function pushWork(work:string) {
  let task=uploading.get(work)
  if(!task) {
    task=uploadLatest(work).finally(()=>uploading.delete(work))
    uploading.set(work,task)
  }
  return task
}

export async function saveSheet(doc:Sheet) {
  localStorage.setItem(pendingPrefix+doc.work,JSON.stringify(doc))
  return pushWork(doc.work)
}
export async function retryWorks() {
  const ids=Object.keys(localStorage).filter(k=>k.startsWith(pendingPrefix))
  await Promise.allSettled(ids.map(k=>pushWork(k.slice(pendingPrefix.length))))
  return pendingCount()
}
export async function aiSheet(image:File,board:string,palette:string) {
  const data=new FormData()
  data.append('file',image)
  data.append('board',board)
  data.append('palette',palette)
  return studioRequest<{matrix:PixelMatrix;width:number;height:number;placed:number;engine:string;recognized:number}>('images/ai',{method:'POST',body:data})
}
export async function normalizeAlbumFile(file:File) {
  if(['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)&&file.size<=20*1024*1024)return file
  const data=new FormData()
  data.append('file',file)
  const res=await fetch(studioUrl('images/convert'),{method:'POST',body:data})
  if(!res.ok)throw new Error('图片解码失败，请检查文件格式')
  return new File([await res.blob()],file.name+'.png',{type:'image/png'})
}
