import {R,esc,short,sign} from './model.js'
import {icon} from './icons.js'
import {books,ref} from './knowledge.js'
import {languagePlan} from './demo.js'
import {languageSource,languageOptions,upgrade} from './advancement.js'
import {slots,fields,extras,kinds,validateSheet,reconcileGear} from './sheetState.js'

const btn=(command,name,id='',label=name)=>`<button type="button" class="link sheet-tool" data-act="sheet" data-do="${command}" data-key="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}">${name}</button>`
const text=(name,title,v='',size=160)=>`<label>${title}<input type="text" name="${name}" maxlength="${size}" value="${esc(v)}"></label>`
const num=(name,title,v,max,min=0)=>`<label>${title}<input name="${name}" type="number" step="1" value="${v}" min="${min}" max="${max}" required></label>`
const area=(name,title,v,max)=>`<label>${title}<textarea rows="4" name="${name}" maxlength="${max}">${esc(v)}</textarea></label>`
const save='<button class="primary" type="submit">Сохранить</button>'
const extraNames=['Лазание, фт.','Полёт, фт.','Плавание, фт.','Другие чувства','Слепое зрение, фт.','Доп. сопротивления','Уязвимости','Ответный урон','Другие инструменты']
const itemLabels=['Тип','Урон','Вид урона','Характеристика','Свойства','КЗ и ограничения ЛОВ','Требования','Описание и эффекты']
const types=['Оружие','Доспех или щит','Снаряжение','Зелье','Боеприпасы','Инструмент','Кольцо']
const slotNames=['Голова','Плащ','Шея','Доспех','Наручи','Пояс','Обувь','Кольцо I','Кольцо II','Основная рука I','Вторая рука I','Основная рука II','Вторая рука II','Глаза','Одежда','Перчатки']
const annotations=d=>d.play?.sheet||{}
const personal=d=>annotations(d).items||[]
const itemName=(d,id)=>books.items[id]?.name||personal(d).find(v=>v.id===id)?.name||'Свободно'
const opt=(k,label,v)=>`<option value="${esc(k)}" ${k===v?'selected':''}>${esc(label)}</option>`
const pair=(label,value)=>`<div class="pair"><span>${label}</span><b>${value}</b></div>`
const tools=(d,edit)=>esc(annotations(d).extra?.tools||'')+(edit?btn('tools','Указать','','Указать другие инструменты'):'')
function languages(d,edit){
  const plan=languagePlan(d,R)
  const auto=new Set(plan.automatic.map(v=>v.id))
  const labels=plan.known.map(id=>`<span class="lang-origin">${ref('languages',id)} <small>${languageSource(plan.sources[id])}${auto.has(id)?' · автоматически':''}</small></span>`)
  return labels.join('')+(edit?btn('languages',plan.remaining?'Выбрать ещё · '+plan.remaining:'Изменить','','Изменить языки'):'')
}
function experience(){
  return `<form class="xp-step" data-form="quick" data-do="xp">${num('delta','',100,999999999,1).replace('<input','<input aria-label="Изменение опыта"')}
    <button class="secondary" type="submit" value="plus" aria-label="Добавить опыт">+</button>
    <button class="secondary" type="submit" value="minus" aria-label="Вычесть опыт">−</button></form>`
}
function notePanel(d,edit){
  return `<div class="panel notebook"><div class="note-top"><h3>Заметки</h3>${edit?btn('note','+ Заметка','new','Добавить заметку'):''}</div>
    ${d.notes?`<p class="notes">${esc(d.notes)}</p>`:''}${edit?btn('bio',d.notes?'Изменить':'Добавить описание','','Изменить описание персонажа'):''}
    ${(annotations(d).notes||[]).map((n,i)=>`<details><summary>${esc(n.title)}</summary><p class="notes">${esc(n.body)}</p>${edit?btn('note','Изменить',i,'Изменить заметку '+n.title)+btn('deleteNote','Удалить',i,'Удалить заметку '+n.title):''}</details>`).join('')}</div>`
}
function extrasView(d,edit){
  const e=annotations(d).extra||{}
  return `<details class="movement" ${extras.slice(0,-1).some(k=>e[k])?'open':''}><summary>Перемещение, чувства и уязвимости</summary>
    ${extras.slice(0,-1).map((k,i)=>pair(extraNames[i],esc(e[k]||'—'))).join('')}
    ${edit?btn('conditions','Указать вручную'):''}</details>`
}
function forge(d,edit){
  return `<h2>Свои предметы</h2>${edit?btn('item','+ Создать предмет','new'):''}
    ${personal(d).map(v=>`<details><summary>${esc(v.name)} · ${v.qty}</summary>
      ${pair(types[kinds.indexOf(v.kind)],v.grams+' г · '+v.cp+' мм')}
      ${fields.map((k,i)=>v[k]?pair(itemLabels[i],esc(v[k])):'').join('')}
      ${edit?btn('item','Изменить',v.id,'Изменить '+v.name)+btn('deleteItem','Удалить',v.id,'Удалить '+v.name):''}</details>`).join('')}
    <p><small>Описание и эффекты для ручного учёта. Предмет хранится в рюкзаке этого персонажа.</small></p>`
}
function loadout(d,edit){
  const {gear={},active=1}=annotations(d)
  const place=(k,i)=>{
    const id=gear[k],label=slotNames[i]
    const value=id?(books.items[id]?ref('items',id):esc(itemName(d,id))):'—'
    return pair(edit?btn('slot',label,k,'Экипировка · '+label):label,value)
  }
  return `<div class="loadout"><details><summary>Надетые вещи и кольца · ${Object.keys(gear).filter(k=>!/^(main|off)/.test(k)).length}</summary>${slots.map((k,i)=>i<9||i>=13?place(k,i):'').join('')}</details>
    <div class="note-top"><h3>Оружие · набор ${active}</h3>${edit?btn('swap','Сменить','','Сменить набор оружия'):''}</div>
    ${[1,2].map(n=>`<div class="weapon-set ${n===active?'equipped':''}">${place('main'+n,7+2*n)}${place('off'+n,8+2*n)}</div>`).join('')}
    <small>Ячейки отмечают расположение. Для расчёта КЗ выберите комплект защиты.</small></div>`
}
function localItems(d,edit){
  const items=personal(d)
  if(!items.length)return ''
  return '<h3>Свои предметы · '+(items.reduce((a,v)=>a+v.qty*v.grams,0)/1000).toLocaleString('ru-RU')+' кг отдельно</h3>'+items.map(v=>pair(edit?btn('item',esc(v.name),v.id,v.name):esc(v.name),'× '+v.qty)).join('')
}
function inventoryLine(id,qty,attuned,edit){
  const label=books.items[id].name
  const actions=edit?btn('less','−',id,'Уменьшить количество · '+label)+btn('more','+',id,'Увеличить количество · '+label)+btn('stack',icon(29,18),id,'Экипировать или изменить · '+label):''
  return pair(ref('items',id),`<span class="stack-count">× ${qty}${attuned?' · Настроен':''}${actions}</span>`)
}
function casterChoice(s){
  const info=k=>short[k]+' · '+sign(s.mods[k])+' · Сл '+(8+s.pb+s.mods[k])+' · атака '+sign(s.pb+s.mods[k])
  return `<details><summary>Другая характеристика</summary><label>Расчёт для отдельного умения<select aria-label="Дополнительная магия">${['int','wis','cha'].map(k=>opt(k,info(k),'')).join('')}</select></label></details>`
}
function editable(card,user,demo){
  if(!card||(!demo&&card.ownerId!==user?.id)||card.status==='submitted')throw Error('Сейчас карточка доступна только для чтения.')
  return upgrade(structuredClone(card.data))
}
function editor(d,command,key){
  const sheet=annotations(d),extra=sheet.extra||{}
  const dialog=(title,body)=>`<h2 id="modalHeading">${title}</h2><form data-form="quick" data-do="${command}" data-key="${esc(key)}">${body}<p role="alert" class="error"></p>${save}</form>`
  if(command==='name')return dialog('Имя персонажа',text('hero','Имя',d.name,40))
  if(command==='languages')return dialog('Выбор языков','<div id="languageList">'+languageOptions(d)+'</div>')
  if(command==='bio')return dialog('Описание персонажа',area('body','Текст',d.notes,1500))
  if(command==='note'){
    const v=key==='new'?{title:'',body:''}:sheet.notes[Number(key)]
    return dialog('Заметка',text('caption','Заголовок',v.title,80)+area('body','Текст',v.body,2500))
  }
  if(command==='conditions')return dialog('Особые параметры','<div class="build-options">'+extras.slice(0,-1).map((k,i)=>text(k,extraNames[i],extra[k])).join('')+'</div><small>Для временных эффектов и поправок мастера. Не меняют расчёты.</small>')
  if(command==='tools')return dialog('Инструменты',text('tools','Дополнительно освоенные за игру',extra.tools))
  if(command==='item'){
    const v=personal(d).find(v=>v.id===key)||{}
    return dialog('Личный предмет',text('caption','Название',v.name,80)+`<div class="build-options"><label>Категория<select name="kind">${kinds.map((k,i)=>opt(k,types[i],v.kind||'gear')).join('')}</select></label>
      ${num('qty','Количество',v.qty??1,999,1)}${num('grams','Вес единицы, г',v.grams??0,9999999)}${num('cp','Цена в медных',v.cp??0,999999999)}</div>
      <details><summary>Оружие, защита и свойства</summary><div class="build-options">${fields.slice(0,-1).map((k,i)=>text(k,itemLabels[i],v[k])).join('')}</div></details>
      ${area('effects','Описание и эффекты для ручного учёта',v.effects||'',1000)}`)
  }
  if(command==='slot'){
    const items=[...d.build.items,...personal(d)]
    return dialog(slotNames[slots.indexOf(key)],`<label>Вещь из рюкзака<select name="wear">${opt('','Свободно','')}${items.map(i=>opt(i.id,itemName(d,i.id),sheet.gear?.[key])).join('')}</select></label>`)
  }
  if(command==='stack'){
    const v=d.build.items.find(i=>i.id===key)
    return dialog(esc(books.items[key].name),num('qty','Количество · 0 чтобы убрать',v.qty,999)+
      (books.items[key].attunement?`<label class="inline"><input name="attune" type="checkbox" ${v.attuned?'checked':''}>Настроен</label>`:'')+
      `<label>Экипировать в ячейку<select name="wear"><option value="">Оставить как есть</option>${slots.map((k,i)=>opt(k,slotNames[i]+(sheet.gear?.[k]?' · '+itemName(d,sheet.gear[k]):''),'')).join('')}<option value="remove">Снять со всех ячеек</option></select></label>`)
  }
}
function applyCommand(d,command,key,form,verb){
  const p=d.play,b=d.build,sheet=p.sheet??{}
  const get=k=>String(form.get(k)??'').trim()
  const number=k=>Number(get(k))
  const confirmRemoval=()=>confirm('Удалить запись у этого персонажа?')
  const gear=sheet.gear??{}
  function equip(slot,id){
    if(!slots.includes(slot))throw Error('Выберите ячейку снаряжения.')
    if(id)gear[slot]=id
    else delete gear[slot]
    sheet.gear=gear
  }
  switch(command){
    case 'xp':
      p.xp+=(verb==='minus'?-1:1)*number('delta')
      if(p.xp<0||p.xp>999999999)throw Error('Проверьте количество опыта.')
      return true
    case 'name':d.name=get('hero');return true
    case 'bio':d.notes=form.get('body');return true
    case 'note':{
      const notes=sheet.notes??=[],note={title:get('caption'),body:form.get('body')}
      if(!note.title)throw Error('Укажите заголовок заметки.')
      if(key==='new')notes.push(note)
      else notes[Number(key)]=note
      break
    }
    case 'deleteNote':
      if(!confirmRemoval())return false
      sheet.notes.splice(Number(key),1);break
    case 'tools':case 'conditions':{
      const extra=sheet.extra??={}
      for(const k of extras)if(form.has(k)){
        if(get(k))extra[k]=get(k)
        else delete extra[k]
      }
      break
    }
    case 'item':{
      const items=sheet.items??=[]
      const id=key==='new'?'custom_'+Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join(''):key
      const item={id,name:get('caption'),kind:get('kind'),qty:number('qty'),cp:number('cp'),grams:number('grams')}
      if(!item.name)throw Error('Укажите название предмета.')
      for(const field of fields)item[field]=get(field)
      if(key==='new')items.push(item)
      else items[items.findIndex(i=>i.id===key)]=item
      break
    }
    case 'deleteItem':
      if(!confirmRemoval())return false
      sheet.items=sheet.items.filter(i=>i.id!==key);break
    case 'slot':equip(key,get('wear'));break
    case 'swap':sheet.active=sheet.active===2?1:2;break
    case 'more':case 'less':case 'stack':{
      const v=b.items.find(v=>v.id===key)
      v.qty=command==='stack'?number('qty'):v.qty+(command==='more'?1:-1)
      if(v.qty===0){
        if(!confirmRemoval())return false
        b.items=b.items.filter(v=>v.id!==key)
      }else if(command==='stack'){
        v.attuned=form.has('attune')
        if(get('wear')==='remove'){
          for(const [k,id] of Object.entries(gear))if(id===key)equip(k,'')
        }else if(get('wear'))equip(get('wear'),key)
      }
      break
    }
    case 'prepare':{
      const ids=p.prepared
      if(ids.includes(key))p.prepared=ids.filter(id=>id!==key)
      else ids.push(key)
      return true
    }
    case 'usePower':case 'restorePower':
      if(!/^[a-z]+\.[a-z_]+$/.test(key))throw Error('Неизвестный ресурс.')
      p.uses[key]=(p.uses[key]||0)+(command==='usePower'?1:-1)
      return true
    case 'slotSpend':case 'slotRestore':{
      const delta=command==='slotSpend'?1:-1
      if(key==='pact')p.pactSpent+=delta
      else p.slots[Number(key)]+=delta
      return true
    }
    default:throw Error('Неизвестная команда.')
  }
  if(Object.keys(sheet).length){
    p.sheet=sheet
    if(command!=='slot'&&!(command==='stack'&&number('qty')&&slots.includes(get('wear'))))reconcileGear(d)
    try{validateSheet(sheet,b.items)}catch(e){
      if(command==='slot'||command==='stack')throw Error('Не хватает экземпляров. Освободите занятую ячейку или добавьте предмет.')
      throw e
    }
  }
  return true
}
function useButtons(id,spent,max,name){
  return (spent<max?btn('usePower','−',id,'Потратить · '+name):'')+(spent?btn('restorePower','+',id,'Вернуть · '+name):'')
}
function castButtons(id,spent,max){
  return (spent<max?btn('slotSpend','−',id,'Потратить ячейку'):'')+(spent?btn('slotRestore','+',id,'Вернуть ячейку'):'')
}
export {btn,tools,languages,experience,notePanel,extrasView,forge,loadout,localItems,inventoryLine,casterChoice,editable,editor,applyCommand,castButtons,useButtons}
