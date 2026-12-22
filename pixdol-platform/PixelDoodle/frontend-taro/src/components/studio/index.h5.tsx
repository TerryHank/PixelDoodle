import {useEffect, useRef, useState} from 'react'
import {BOARD_SIZE_OPTIONS} from '@/features/pixel-editor/model'
import {usePatternStore} from '@/store/pattern-store'
import {
  aiSheet, checkout, control, getStation, invokeCheckout, newSheetId, pendingCount,
  refreshTicket, restoreVersion, retryWorks, versions,
  type Sheet, type Station, type Ticket
} from '@/services/pixdol'
import './index.h5.scss'
import bear from '@/assets/v13/home/hero.png'
import gallery from '@/assets/v14/materials/empty.png'
import { StudioIcon as Icon } from './icons.h5'

const states:Record<string,string>={
  PENDING:'等待付款', READY:'已付款 · 待投屏', RUNNING:'正在使用', FINISHED:'本次已结束',
  REFUNDING:'退款中', REFUNDED:'已退款', CLOSED:'订单已关闭'
}
const price=(amount:number)=>'¥'+(amount/100).toFixed(2)
type Tab='device'|'ai'|'works'
type Props={tab:Tab;close:()=>void;apply:(sheet:Sheet)=>void;notify:(msg:string)=>void}

export function StudioPanel({tab,close,apply,notify}:Props){
  const [page,setPage]=useState<Tab>(tab)
  const [device,setDevice]=useState<Station|null>(null)
  const [order,setOrder]=useState<Ticket|null>(null)
  const [board,setBoard]=useState('auto')
  const [busy,setBusy]=useState('')
  const [message,setMessage]=useState('')
  const [now,setNow]=useState(Date.now())
  const [items,setItems]=useState<Awaited<ReturnType<typeof versions>>>([])
  const [pending,setPending]=useState(pendingCount)
  const input=useRef<HTMLInputElement>(null)
  const popup=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const dialog=popup.current
    if(dialog?.showModal)dialog.showModal()
    else dialog?.setAttribute('open','')
    return ()=>dialog?.close?.()
  },[])
  const current=usePatternStore(s=>s.pixelMatrix)
  const palette=usePatternStore(s=>s.palettePreset)
  const [preset,setPreset]=useState(palette)
  const presets=usePatternStore(s=>s.presets)
  const [confirmEnd,setConfirmEnd]=useState(false)
  const [problem,setProblem]=useState('')
  const hasImage=current.some(row=>row.some(Boolean))
  const stage=order?.stage
  const started=stage==='RUNNING'
  const seconds=Math.max(0,Math.ceil(((order?.deadline||0)-now)/1000))
  const ready=started||(stage==='READY'&&seconds>0)
  const fixed=/MicroMessenger|AlipayClient/i.test(navigator.userAgent)

  async function run(text:string,task:()=>Promise<void>){
    if(busy)return
    setBusy(text)
    setMessage('')
    try{await task()}
    catch(error){setMessage(error instanceof Error?error.message:'操作失败，请重试')}
    finally{setBusy('')}
  }

  useEffect(()=>{
    if(page==='works'){
      void run('同步作品', async()=>{
        setPending(await retryWorks())
        setItems(await versions())
      })
      return
    }
    if(page!=='device')return
    let live=true
    let timer:number
    async function update(){
      try{
        const info=await getStation()
        const latest=info.code?await refreshTicket(info):null
        if(live){
          setProblem('')
          setDevice(info)
          setOrder(latest)
        }
      }catch(e){
        if(live)setProblem(e instanceof Error?e.message:'连接失败')
      }finally{
        if(live)timer=window.setTimeout(update,1800)
      }
    }
    void update()
    const tick=window.setInterval(()=>setNow(Date.now()),1000)
    return ()=>{live=false;window.clearTimeout(timer);window.clearInterval(tick)}
  },[page])

  function buy(channel:'WX'|'ALI'){
    if(!device)return
    void run('正在创建订单',async()=>{
      const ticket=await checkout(device,channel)
      setOrder(ticket)
      invokeCheckout(ticket)
    })
  }

  function send(){
    if(!device||!order)return
    void run('正在传输图纸',async()=>{
      const result=await control(device,order,current)
      if(result.stage==='RUNNING'){
        setOrder({...order,stage:'RUNNING'})
        notify('拼豆屏已确认接收图纸')
        close()
      }
    })
  }

  function finish(){
    if(!device||!order)return
    void run('正在结束',async()=>{
      await control(device,order)
      setConfirmEnd(false)
      setOrder({...order,stage:'FINISHED'})
      setMessage('本次使用已结束，设备已锁定')
    })
  }

  function generate(file?:File){
    if(!file)return
    void run('正在识别图片并匹配色号…',async()=>{
      const result=await aiSheet(file,board,preset)
      if(!result.placed)throw new Error('图像没有可用的拼豆，请重新选择')
      apply({title:file.name.replace(/\.[^.]+$/,''),matrix:result.matrix,palette:preset,work:newSheetId(),version:0})
      notify((result.engine==='color'?'颜色转换完成':'AI 制图完成')+' · '+result.width+' × '+result.height+' · '+result.placed+' 颗')
      close()
    })
  }

  return <dialog ref={popup} className="pd-shade" aria-label="门店拼豆" onCancel={(e)=>{
    if(busy)e.preventDefault()
    else close()
  }} onClick={()=>!busy&&close()}>
    <section className="pd-sheet" onClick={e=>e.stopPropagation()}>
      <div className="pd-heading"><b>门店拼豆</b><button type="button" aria-label="关闭" onClick={close} disabled={!!busy}><Icon name="close"/></button></div>
      <div className="pd-tabs">{([['device','设备与支付'],['ai','AI 制图'],['works','云端作品']] as [Tab,string][]).map(([key,text])=>
        <button type="button" key={key} disabled={!!busy} aria-pressed={page===key} onClick={()=>{setPage(key);setMessage('')}}>{text}</button>)}</div>
      {page==='device'&&<>
        {problem&&<p role="alert">{problem}</p>}
        {!device&&!problem&&<p>读取门店信息…</p>}
        {device&&!device.code&&<p>请用手机扫描设备上的贴码进入。</p>}
        {device?.code&&<>
          <div className="pd-overview">
            <div><span className={'ps-connection'+(device.connected?' connected':'')}>{device.connected?'设备在线':'设备离线'}</span>
              <b>{device.name}</b><small>{device.id} · {device.side} × {device.side}</small></div>
            <strong>{price(order&&['READY','PENDING','RUNNING'].includes(order.stage)?order.amount:device.price)}<small>每次</small></strong>
          </div>
          {device.demo&&<p className="pd-notice">联调环境 · 由总部后台确认模拟支付</p>}
          {device.fault&&<p role="alert" className="ps-warning">{device.fault.startsWith('拼豆屏连接或回执异常') ? '暂时无法连接拼豆屏，请联系店员检查设备。' : device.fault}</p>}
          {order&&<div className="pd-ticket"><b>{states[order.stage]||order.stage}</b><small>订单 {order.id}</small></div>}
          {stage==='PENDING'&&order&&<>
            {order.qr&&<img className="pd-qr" src={order.qr} alt="扫码付款"/>}
            {fixed&&!device.demo&&<button type="button" className="pd-primary" onClick={()=>void run('正在调起支付',async()=>invokeCheckout(order))}>重新调起支付</button>}
            <p>付款结果自动更新，首次投屏开始计次。</p>
          </>}
          {!ready&&stage!=='PENDING'&&stage!=='REFUNDING'&&stage!=='READY'&&<>
            <p>按次使用，付款后 10 分钟内未投屏自动失效并原路退款。</p>
            <div className="pd-pay">
              {!/AlipayClient/i.test(navigator.userAgent)&&<button type="button" onClick={()=>buy('WX')} disabled={!!busy}>微信支付</button>}
              {!/MicroMessenger/i.test(navigator.userAgent)&&<button type="button" onClick={()=>buy('ALI')} disabled={!!busy}>支付宝</button>}
            </div>
          </>}
          {stage==='READY'&&<p>剩余 {Math.floor(seconds/60)} 分 {seconds%60} 秒可开始使用</p>}
          {ready&&<>
            <p>{hasImage?'当前图纸 '+current[0]?.length+' × '+current.length:'返回首页创作或打开一张图纸后即可投屏。'}</p>
            <button type="button" className="pd-primary" onClick={send} disabled={!!busy||!hasImage||!device.connected}>{started?'更新屏幕图纸':'投屏并开始'}</button>
            {started&&(!confirmEnd?<button type="button" className="pd-outline" onClick={()=>setConfirmEnd(true)}>结束本次使用</button>:
              <div className="pd-pay"><button type="button" onClick={()=>setConfirmEnd(false)}>继续使用</button><button type="button" onClick={finish} disabled={!!busy}>确认结束</button></div>)}
          </>}
        </>}
      </>}
      {page==='ai'&&<>
        <div className="ps-assist"><img src={bear} alt=""/><div><strong>把照片变成拼豆图纸</strong><small>自动适配钉板，也可以自己选择尺寸和配色。</small></div></div>
        <label className="pd-label">目标钉板<select className="pd-select" value={board} onChange={e=>setBoard(e.target.value)}>
          <option value="auto">自动适配</option>
          {BOARD_SIZE_OPTIONS.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <label className="pd-label">拼豆配色<select className="pd-select" value={preset} onChange={e=>setPreset(e.target.value)}>
          {Object.entries(presets).map(([id,p])=><option key={id} value={id}>{p.label}</option>)}
        </select></label>
        <p>需要手动校准网格时，请在首页选择「导入像素画」。</p>
        <input aria-label='AI 识别图片' ref={input} type="file" accept="image/*" hidden onChange={e=>{generate(e.target.files?.[0]);e.target.value=''}}/>
        <button type="button" className="pd-primary" disabled={!!busy} onClick={()=>input.current?.click()}>从相册选图并生成</button>
      </>}
      {page==='works'&&<>
        {pending>0&&<p>{pending} 件本地作品等待同步</p>}
        {!busy&&!items.length&&<div className="ps-empty"><img alt="" src={gallery}/><strong>还没有云端作品</strong><p>编辑时点击「保存」，就能在这里打开历史版本。</p></div>}
        {items.map(item=><button type="button" className="pd-work" key={item.id} disabled={!!busy} onClick={()=>void run('正在恢复',async()=>{
          apply(await restoreVersion(item));close();notify('已恢复为可编辑副本')
        })}><span><b>{item.title}</b><small>{new Date(item.created).toLocaleString('zh-CN',{hour12:false})} · 版本 {item.version_no}</small></span>打开</button>)}
      </>}
      {(busy||message)&&<p role="status" className="pd-notice">{busy||message}</p>}
    </section>
  </dialog>
}
