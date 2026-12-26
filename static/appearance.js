import {article} from './knowledge.js'
import {symbols,icon} from './icons.js'

// Approved sheets contain 12 × 11 cells with two transparent pixels on every edge.
// CSS swaps layers for a press. Hover and focus keep the ordinary artwork.
const sizes = [20,24,28,48]
const atlasSizes = [...sizes,40]
const markers = ["armor-bright-26","armor-soft-26","helm-soft-26","glove-soft-26","ring-soft-26","shield-metal-23","079-soft-25","082-soft-25","072-metal-24"]
const classes = new Set('barbarian bard cleric druid fighter monk paladin ranger rogue sorcerer warlock wizard'.split(' '))
const root = document.documentElement
const folder = () => new URL('./appearance/'+root.dataset.theme+'/',import.meta.url).href
function palette() {
  const file = (key,path) => root.style.setProperty('--'+key,'url("'+folder()+path+'.png")')
  for (const size of atlasSizes) {
    for (const state of ['normal','active']) {
      const key = state+'-'+size
      file(key,'atlas/'+key)
    }
  }
  for (const mark of markers) file(mark,'markers/'+mark)
  for (const figure of document.querySelectorAll('ccl-figure')) figure.refresh()
}
class Figure extends HTMLElement {
  connectedCallback(){ this.refresh() }
  refresh(){
    const id = this.dataset.class
    if (root.dataset.layout!=='A' || !classes.has(id)) {
      this.replaceChildren()
      return
    }
    const src = folder()+'figures/'+id+'.png'
    if (this.firstElementChild?.getAttribute('src')===src) return
    const img = new Image(523,900)
    img.className = 'silhouette'
    img.alt = ''
    img.decoding = 'async'
    img.src = src
    this.replaceChildren(img)
  }
}
class SymbolImage extends HTMLElement {
  connectedCallback(){
    const def = symbols[this.dataset.icon]
    if (!def) return
    const {col,row,key} = def
    this.dataset.key = key
    const marker = this.dataset.marker
    const size = sizes.find(n=>n>=Number(this.dataset.size)) || 48
    const physical = devicePixelRatio>=1.5 ? (size===20 ? 40 : 48) : size
    const scale = size/physical
    const step = (physical+4)*scale
    this.style.setProperty('--extent',step*12+'px '+step*11+'px')
    this.style.setProperty('--side',size+'px')
    this.style.setProperty('--offset',(-col*step-2*scale)+'px '+(-row*step-2*scale)+'px')
    this.style.setProperty('--normal','var(--normal-'+physical+')')
    this.style.setProperty('--active','var(--active-'+physical+')')
    if (marker && markers.includes(marker)) {
      this.style.setProperty('--side',marker.slice(-2)+'px')
      this.style.setProperty('--normal','var(--'+marker+')')
      this.style.setProperty('--offset','center')
      this.style.setProperty('--extent','auto')
    }
  }
}
class SymbolGuide extends HTMLElement {
  connectedCallback(){
    if (this.childElementCount) return
    const entries = Object.entries(symbols)
    const num = id=>id==='master'?'Доп. 2':id==='extra-action'?'Доп. 1':'№ '+id
    this.innerHTML = `<details><summary>Обозначения · ${entries.length}</summary>
      <p>Общий набор значков. Здесь есть и действия игрового стола. В мастерской доступны только действия на кнопках персонажа.</p>
      <div class="symbol-bar"><input type="search" aria-label="Поиск значка" placeholder="Название или номер">
        <button type="button" aria-label="Очистить поиск" disabled>${icon(35)}</button>
      </div>
      <small role="status"></small><ul class="symbol-grid"></ul></details>`
    const query = this.querySelector('input'), clear = this.querySelector('button')
    const list = this.querySelector('ul'), info = this.querySelector('small')
    const normalize = s=>s.toLowerCase().replaceAll('ё','е')
    const show = ()=>{
      const q = normalize(query.value.trim()).replace(/^[№#]\s*/,'')
      const matches = entries.filter(([id,{key,title}])=>/^\d+$/.test(q)
        ? id===String(Number(q)) : normalize([title,id,key,num(id)].join(' ')).includes(q))
      clear.disabled = !query.value
      info.textContent = matches.length+' из '+entries.length
      list.innerHTML = matches.map(([id,{title}])=>`<li>${icon(id,48)}<small>${num(id)}</small>${title}</li>`).join('')
    }
    query.addEventListener('input',show)
    clear.addEventListener('click',()=>{query.value='';show();query.focus()})
    this.querySelector('details').addEventListener('toggle',show,{once:true})
  }
}
customElements.define('ccl-icon',SymbolImage)
customElements.define('ccl-figure',Figure)
customElements.define('ccl-symbols',SymbolGuide)
document.addEventListener('ccl-appearance',palette)
palette()

// Only explicit annotations on a saved sheet link these positions to inventory.
const positions = {
  helm: ['Голова',71,'helm-soft-26'],
  eyes: ['Глаза',82,'082-soft-25'],
  necklace: ['Шея',82,'082-soft-25'],
  cloak: ['Плащ',82,'082-soft-25'],
  armor: ['Доспех',71,'armor-soft-26'],
  clothes: ['Одежда',71,'armor-soft-26'],
  gloves: ['Перчатки',71,'glove-soft-26'],
  ring1: ['Кольцо I',71,'ring-soft-26'],
  ring2: ['Кольцо II',71,'ring-soft-26'],
  belt: ['Пояс',82,'082-soft-25'],
  storage: ['Хранилище',79,'079-soft-25'],
  boots: ['Сапоги',82,'082-soft-25']
}
class Equipment extends HTMLElement {
  connectedCallback(){
    if (this.childElementCount) return
    const bindings={helm:'head',necklace:'amulet'}
    const assigned=JSON.parse(this.dataset.worn||'{}')
    const slot = id=>{
      let [label,n,mark] = positions[id]
      const armor = id==='armor' && this.hasAttribute('data-armor')
      const bag = id==='storage' && Number(this.dataset.count)>0
      if (armor) mark='armor-bright-26'
      if (bag) { n=72;mark='072-metal-24' }
      return `<button type="button" class="gear-slot${armor||bag||assigned[bindings[id]||id]?'':' vacant'}" data-position="${id}" aria-pressed="false">${icon(n,26,mark)}<span>${label}${bag?'<b>Рюкзак</b>':armor?'<b>Надето</b>':''}</span></button>`
    }
    const group = (name,ids)=>`<div class="slot-group"><div class="slot-heading">${name}</div>${ids.map(slot).join('')}</div>`
    this.innerHTML = `<div class="gear-top"><b>${icon(71,28)} Снаряжение</b><ccl-layout></ccl-layout></div>
      <div class="outfit">
        ${group('Голова и шея',['helm','eyes','necklace'])}
        ${group('Защита и одежда',['cloak','armor','clothes'])}
        <ccl-figure></ccl-figure>
        ${group('Руки',['gloves','ring1','ring2'])}
        ${group('Пояс и ноги',['belt','storage','boots'])}
      </div>
      <div class="slot-info" role="status"></div>`
    const figure = this.querySelector('ccl-figure')
    figure.dataset.class = this.dataset.class
    figure.refresh()
    const info = this.querySelector('.slot-info')
    const buttons = this.querySelectorAll('.gear-slot')
    const select = b=>{
      for (const slot of buttons) slot.setAttribute('aria-pressed',String(slot===b))
      const id = b.dataset.position
      const title = positions[id][0],key=bindings[id]||id
      const value=assigned[key]
      if(this.hasAttribute('data-worn')&&id!=='storage'){
        info.textContent=title+' · '+(value||'Свободно')+(id==='armor'?' · КЗ по комплекту «'+this.dataset.protection+'»':'')
        if(this.hasAttribute('data-edit')){
          const change=document.createElement('button')
          change.type='button';change.className='link sheet-tool';change.dataset.act='sheet'
          change.dataset.do='slot';change.dataset.key=key;change.textContent='Выбрать'
          info.append(change)
        }
        return
      }
      info.textContent = id==='armor' ? 'Защита · '+this.dataset.protection :
        id==='storage' ? 'Позиций в рюкзаке · '+this.dataset.count :
        title+' · Выбор вещей доступен в сохранённой карточке.'
    }
    for (const b of buttons) b.addEventListener('click',()=>select(b))
    select(this.querySelector('[data-position=armor]'))
  }
}
customElements.define('ccl-equipment',Equipment)
// These controls are rebuilt by the play form, dialog and catalog independently.
// Attach decorative symbols only. Leave their events, input values and names alone.
const decorations = [
  ['[data-act="rest-short"]',99], ['[data-act="rest-long"]',100],
  ['#playForm button[type=submit]',28], ['#loot-roll',42],
  ['[data-form="upload"] button[type=submit]',36], ['[data-act="previous-article"]',21],
  ['[data-act="clear-text"]',30], ['[data-act="local-text"]',88],
  ['#playForm label:has([name=current])',53], ['#playForm label:has([name=xp])',54],
  ['#playForm label:has([name=tempHp])',114]
]
function decorate(){
  for (const [selector,id] of decorations) {
    const control = document.querySelector(selector)
    if (control && !control.querySelector('ccl-icon')) control.insertAdjacentHTML('afterbegin',icon(id))
  }
}
const observer = new MutationObserver(records=>{
  if (records.some(r=>Array.from(r.addedNodes).some(el=>el.nodeType===1 && !el.localName.startsWith('ccl-')))) decorate()
})
for (const el of document.querySelectorAll('#content,#dialog')) observer.observe(el,{childList:true,subtree:true})
decorate()
// Show the same CCL article on hover or keyboard focus. A click still opens the full dialog.
customElements.define('ccl-inspector',class extends HTMLElement {
  connectedCallback(){
    const scope=this.closest('.sheet-record')
    const result=this.querySelector('.inspection')
    let current
    const inspect=event=>{
      const button=event.target.closest('button.term[data-act=article]')
      if (!button||this.contains(button)||button===current) return
      current=button
      const {kind,id}=button.dataset
      const entry=article(kind,id)
      const temp=document.createElement('template')
      temp.innerHTML=entry
      const heading=temp.content.querySelector('h2')
      const title=document.createElement('h4')
      title.textContent=heading.textContent
      result.replaceChildren(title,temp.content.querySelector('.article'))
      result.parentElement.scrollTop=0
    }
    scope.addEventListener('mouseover',inspect)
    scope.addEventListener('focusin',inspect)
  }
})
