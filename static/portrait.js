import {icon} from './icons.js'
import {demo} from './model.js'

// Portraits never enter the character model or its JSON envelope. Only the
// round crop is stored, scoped to this origin, mode, owner and character.
const side = 512
let user = null, database
let channel
try {channel=new BroadcastChannel('ccl.portrait.v1')} catch { /* Single-tab mode. */ }
const portraits = () => document.querySelectorAll('ccl-portrait')

export function setPortraitUser(next) {
  if (demo) return
  const previous = user
  user = next?.id && next.username ? {id:String(next.id), name:next.username} : null
  if (previous?.id===user?.id && previous?.name===user?.name) return
  for (const host of portraits()) host.refresh()
  channel?.postMessage({owner:user?.id || null})
}
if (channel) channel.onmessage = ({data}) => {
  if (!data || typeof data!=='object') return
  if (!demo && user && 'owner' in data && data.owner!==user.id) {
    user = null
    for (const host of portraits()) host.refresh()
  }
  if (data.mode===(demo?'demo':'server') && data.card) {
    for (const host of portraits()) if (host.dataset.card===data.card) host.refresh()
  }
}

function keyFor(host) {
  const {owner,card}=host.dataset
  if (!host.isConnected || !/^[1-9]\d*$/.test(card)) return null
  if (demo) return owner==='0' ? JSON.stringify(['demo',0,card]) : null
  return user && user.id===owner ? JSON.stringify(['server',owner,user.name,card]) : null
}
function openDatabase() {
  if (!database) database=new Promise((resolve,reject)=>{
    const req=indexedDB.open('ccl.portraits',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('crops')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>{
      const db=req.result
      db.onversionchange=()=>{db.close();database=null}
      resolve(db)
    }
  }).catch(error=>{database=null;throw error})
  return database
}
async function record(host,key,blob) {
  const db=await openDatabase()
  if (!key || key!==keyFor(host)) throw Error('Портрет недоступен.')
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('crops',blob===undefined?'readonly':'readwrite')
    const table=tx.objectStore('crops')
    const req=blob===undefined?table.get(key):blob===null?table.delete(key):table.put(blob,key)
    tx.oncomplete=()=>resolve(req.result)
    tx.onabort=()=>reject(tx.error)
  })
}

// Check type and pixel budget before invoking the browser's image decoder.
function dimensions(bytes,type) {
  const view=new DataView(bytes.buffer)
  const tag=i=>String.fromCharCode(...bytes.subarray(i,i+4))
  const u16=i=>view.getUint16(i)
  if (type==='image/png' && view.getUint32(0)===0x89504e47 && view.getUint32(4)===0x0d0a1a0a && tag(12)==='IHDR') {
    for (let i=8;i+12<=bytes.length;i+=view.getUint32(i)+12) {
      if (tag(i+4)==='acTL') return null
      if (tag(i+4)==='IDAT') return [view.getUint32(16),view.getUint32(20)]
    }
  }
  if (type==='image/jpeg' && u16(0)===0xffd8) {
    for (let i=2;i+9<bytes.length && bytes[i]===255;) {
      while (bytes[i]===255) i++
      const marker=bytes[i++]
      if (marker===0xda || marker===0xd9 || u16(i)<2) return null
      if ([0xc0,0xc1,0xc2].includes(marker)) return [u16(i+5),u16(i+3)]
      i+=u16(i)
    }
  }
  if (type==='image/webp' && tag(0)==='RIFF' && tag(8)==='WEBP') {
    if (tag(12)==='VP8X' && !(bytes[20]&2))
      return [24,27].map(i=>1+bytes[i]+256*bytes[i+1]+65536*bytes[i+2])
    if (tag(12)==='VP8 ') return [26,28].map(i=>view.getUint16(i,true)&16383)
    if (tag(12)==='VP8L' && bytes[20]===47) {
      const n=view.getUint32(21,true)
      return [1+(n&16383),1+((n>>>14)&16383)]
    }
  }
  return null
}
const allowed=(w,h)=>w>0 && h>0 && w<=8192 && h<=8192 && w*h<=20_000_000
async function decode(file) {
  if (file.size>8*1024*1024) throw Error('Выберите файл до 8 МБ.')
  const invalid='Нужна статичная фотография или рисунок в формате PNG, JPEG или WebP.'
  const size=file.size>=30 && dimensions(new Uint8Array(await file.arrayBuffer()),file.type)
  if (!size) throw Error(invalid)
  const large='Размер изображения превышает 20 Мп или 8192 пикселя по одной стороне.'
  if (!allowed(...size)) throw Error(large)
  const image=await createImageBitmap(file).catch(()=>{throw Error('Не удалось прочитать изображение.')})
  if (!allowed(image.width,image.height)) {image.close();throw Error(large)}
  return image
}

class Portrait extends HTMLElement {
  connectedCallback() {
    if (!this.initials) this.initials=this.querySelector('.initials')
    this.refresh()
  }
  disconnectedCallback() {
    this.version++
    this.editor?.close()
  }
  async refresh() {
    const key=keyFor(this), version=this.version=(this.version||0)+1
    this.editor?.close()
    const initials=this.initials
    if (!initials) return
    this.replaceChildren(initials)
    initials.querySelector('canvas')?.remove()
    if (!key) return
    const editable=!this.hasAttribute('readonly') && !this.closest('a')
    const button=document.createElement('button')
    if (editable) {
      button.type='button'
      button.disabled=true
      button.setAttribute('aria-haspopup','dialog')
      button.setAttribute('aria-label','Выбрать портрет')
      button.innerHTML='<span class="portrait-tool">'+icon(29,20)+'</span>'
      button.prepend(initials)
      this.append(button)
    }
    const current=()=>this.version===version && keyFor(this)===key
    let crop=null, error=''
    try {
      const blob=await record(this,key)
      if (blob && current()) {
        if (!(blob instanceof Blob) || blob.type!=='image/png' || blob.size>2*1024*1024) throw Error()
        const info=dimensions(new Uint8Array(await blob.arrayBuffer()),blob.type)
        if (!info || info[0]!==side || info[1]!==side) throw Error()
        const image=await createImageBitmap(blob)
        if (!current()) {image.close();return}
        crop=document.createElement('canvas')
        crop.width=crop.height=side
        crop.getContext('2d').drawImage(image,0,0,side,side)
        image.close()
        initials.append(crop)
      }
    } catch {error='Портрет не загружен. Проверьте доступ к хранилищу браузера.'}
    if (!editable || !current()) return
    button.disabled=false
    button.title=crop?'Изменить портрет':'Выбрать портрет'
    button.setAttribute('aria-label',button.title)
    button.onclick=()=>{
      if (!current() || this.editor?.open) return
      this.editor=editor(this,key,current,crop,error)
    }
  }
}
customElements.define('ccl-portrait',Portrait)

function editor(host,key,current,crop,error) {
  const box=document.createElement('dialog')
  box.className='portrait-editor'
  box.setAttribute('aria-labelledby','portrait-heading')
  box.setAttribute('aria-describedby','portrait-privacy')
  box.innerHTML=`
    <h2 id="portrait-heading">Портрет героя</h2>
    <button class="close" type="button" aria-label="Закрыть">${icon(23)}</button>
    <div class="portrait-frame">
      <span aria-hidden="true"></span>
      <canvas hidden width="512" height="512" role="img" aria-label="Кадр портрета" aria-describedby="portrait-help"></canvas>
    </div>
    <div class="portrait-input">
      <input type="file" accept="image/png,image/jpeg,image/webp" hidden>
      <button type="button" class="secondary" data-choose autofocus>${icon(29)} ${crop?'Сменить изображение':'Выбрать изображение'}</button>
      <button type="button" class="link" data-reset ${crop?'':'hidden'}>${icon(32,20)} Сбросить</button>
    </div>
    <small>PNG, JPEG или WebP · до 8 МБ и 20 Мп</small>
    <div class="portrait-adjust" hidden>
      <label>Масштаб <input type="range" min="100" max="500" step="1" value="100"><output>100 %</output></label>
      <small id="portrait-help">Перетащите фото или нажмите стрелки. Масштаб — двумя пальцами или клавишами + и −. Home вернёт исходный кадр.</small>
    </div>
    <p class="portrait-message" role="status"></p>
    <p class="error" role="alert"></p>
    <small id="portrait-privacy">Кадр сохранится в этом браузере. На сервер и в JSON он не попадёт. На общем ПК используйте отдельный профиль.</small>
    <div class="actions">
      <button type="button" class="secondary" data-cancel>Отмена</button>
      <button type="button" class="primary" data-save disabled>${icon(28)} Сохранить</button>
    </div>`
  const el=q=>box.querySelector(q)
  const canvas=el('canvas'), ctx=canvas.getContext('2d')
  const file=el('[type=file]'), choose=el('[data-choose]'), reset=el('[data-reset]'), save=el('[data-save]')
  const zoom=el('[type=range]'), adjust=el('.portrait-adjust'), status=el('[role=status]'), issue=el('[role=alert]')
  const pointers=new Map()
  let source, x=0,y=0,z=1, saving=false
  const preview=show=>{
    canvas.hidden=!show
    el('.portrait-frame span').hidden=show
    adjust.hidden=!source
    canvas.tabIndex=source?0:-1
    canvas.classList.toggle('movable',!!source)
  }
  el('.portrait-frame span').textContent=host.initials.textContent
  issue.textContent=error
  if (crop) ctx.drawImage(crop,0,0)
  preview(!!crop)
  const active=()=>current() && box.open
  box.oncancel=e=>{if(saving)e.preventDefault()}
  box.onclose=()=>{
    source?.close()
    box.remove()
    if(host.editor===box)host.editor=null
  }
  el('[data-cancel]').onclick=el('.close').onclick=()=>{if(!saving)box.close()}

  function paint() {
    const scale=side*z/Math.min(source.width,source.height)
    const w=source.width*scale,h=source.height*scale
    const constrain=(v,n)=>Math.max((side-n)/2,Math.min((n-side)/2,v))
    x=constrain(x,w)
    y=constrain(y,h)
    ctx.clearRect(0,0,side,side)
    ctx.save()
    ctx.beginPath()
    ctx.arc(side/2,side/2,side/2,0,Math.PI*2)
    ctx.clip()
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(source,(side-w)/2+x,(side-h)/2+y,w,h)
    ctx.restore()
    zoom.value=Math.round(z*100)
    el('output').value=zoom.value+' %'
  }
  const center=()=>{x=y=0;z=1;paint()}
  function move(next,from={x:0,y:0},to=from) {
    if (!source || saving) return
    const old=z
    z=Math.min(5,Math.max(1,next))
    x=to.x+(x-from.x)*z/old
    y=to.y+(y-from.y)*z/old
    paint()
  }
  zoom.oninput=()=>move(zoom.valueAsNumber/100)
  canvas.onkeydown=e=>{
    if (!source || saving || e.ctrlKey || e.metaKey || e.altKey) return
    const n=e.shiftKey?32:8
    if(e.key==='Home') center()
    else if (['+','='].includes(e.key)) move(z+.1)
    else if (e.key==='-') move(z-.1)
    else if (e.key.startsWith('Arrow')) {
      x+=e.key==='ArrowRight'?n:e.key==='ArrowLeft'?-n:0
      y+=e.key==='ArrowDown'?n:e.key==='ArrowUp'?-n:0
      paint()
    } else return
    e.preventDefault()
  }
  function position(e) {
    const r=canvas.getBoundingClientRect()
    return {x:side*((e.clientX-r.left)/r.width-.5),y:side*((e.clientY-r.top)/r.height-.5)}
  }
  function gesture() {
    const [a,b]=pointers.values()
    return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}:{...a,span:1}
  }
  canvas.onpointerdown=e=>{
    if (!source || saving || e.button!==0 || pointers.size===2) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,position(e))
    canvas.focus({preventScroll:true})
  }
  canvas.onpointermove=e=>{
    if (!pointers.has(e.pointerId)) return
    const before=gesture()
    pointers.set(e.pointerId,position(e))
    const after=gesture()
    move(z*after.span/before.span,before,after)
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>pointers.delete(e.pointerId)
  canvas.onwheel=e=>{
    if (!source || e.ctrlKey) return
    e.preventDefault()
    move(z*(e.deltaY<0?1.1:1/1.1),position(e))
  }

  choose.onclick=()=>file.click()
  file.onchange=async()=>{
    const image=file.files[0]
    file.value=''
    if (!image || !active()) return
    const disabled=save.disabled
    choose.disabled=reset.disabled=save.disabled=true
    issue.textContent=''
    try {
      const next=await decode(image)
      if (!active()) {next.close();return}
      source?.close()
      source=next
      pointers.clear()
      center()
      preview(true)
      save.disabled=false
      status.textContent=''
      canvas.focus()
    } catch (e) {
      issue.textContent=e.name==='Error'?e.message:'Не удалось прочитать изображение.'
      save.disabled=disabled
    } finally {choose.disabled=reset.disabled=false}
  }
  reset.onclick=()=>{
    source?.close()
    source=null
    pointers.clear()
    preview(false)
    save.disabled=false
    status.textContent='После сохранения вместо портрета появятся инициалы.'
    issue.textContent=''
  }
  save.onclick=async()=>{
    if (!active() || saving || (!source && !crop)) return
    saving=true
    save.disabled=reset.disabled=choose.disabled=zoom.disabled=true
    issue.textContent=''
    try {
      const blob=source?await new Promise(resolve=>canvas.toBlob(resolve,'image/png')):null
      if (source && !blob) throw Error()
      if (!active()) return
      await record(host,key,blob)
      if (!active()) return
      box.close()
      for (const other of portraits()) if (keyFor(other)===key) {
        other.refresh().then(()=>{if(other===host && host.isConnected)host.querySelector('button')?.focus({preventScroll:true})})
      }
      channel?.postMessage({mode:demo?'demo':'server',card:host.dataset.card})
    } catch {
      issue.textContent='Не удалось сохранить портрет. Проверьте доступ к хранилищу и свободное место.'
      saving=false
      save.disabled=reset.disabled=choose.disabled=zoom.disabled=false
    }
  }
  document.body.append(box)
  box.showModal()
  return box
}
