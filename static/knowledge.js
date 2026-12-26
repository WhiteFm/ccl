import {icon} from './icons.js'
import {R,esc,short,sign,names,demo} from './model.js'
import {setBooks} from './demo.js'

const books={}
let loading=null,aliases=new Map(),matcher=null,privateText=new Map()
const categories={terms:'Основы',traits:'Особенности видов',languages:'Языки',classes:'Классы',species:'Виды',backgrounds:'Предыстории',feats:'Черты',spells:'Заклинания',items:'Предметы',features:'Умения',subclasses:'Подклассы',armor:'Защита'}
const kinds={magic:'Магическая вещь',treasure:'Сокровище',armor:'Доспех',gear:'Снаряжение',weapon:'Оружие',service:'Услуга',general:'Универсальная',origin:'Происхождение',epic:'Эпический дар',style:'Боевой стиль'}
const properties={two_handed:'Двуручное',heavy:'Тяжёлое',versatile:'Универсальное',light:'Лёгкое',ammunition:'Боеприпасы',thrown:'Метательное',finesse:'Фехтовальное',reach:'Досягаемость',loading:'Перезарядка'}
const fold=s=>String(s).toLowerCase().replaceAll('ё','е')
async function loadBooks(){
  if(loading)return loading
  loading=Promise.all(['classes','feats','spells','items','terms'].map(async key=>{
    const res=await fetch('./data/'+key+'.json')
    if(!res.ok)throw Error('Не удалось открыть справочник. Обновите страницу.')
    books[key]=await res.json()
  })).then(()=>{
    books.subclasses={};books.features={}
    for(const [cls,c] of Object.entries(books.classes)){
      if(cls==='advancement')continue
      for(const [id,sub] of Object.entries(c.subclasses)){
        books.subclasses[id]={...sub,cls}
        for(const f of sub.features)books.features[f.id]={...f,cls,sub:id}
      }
      for(const f of c.features)books.features[f.id]={...f,cls}
    }
    const words=[]
    for(const [id,t] of Object.entries(books.terms)){
      for(const w of [t.name,...(t.aliases||[])]){
        if(w.length<2)continue
        aliases.set(fold(w),id)
        words.push(w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
      }
    }
    matcher=new RegExp('(?<![\\p{L}\\p{N}])(?:'+words.sort((a,b)=>b.length-a.length).join('|')+')(?![\\p{L}\\p{N}])','giu')
    setBooks(books)
    return books
  }).catch(e=>{loading=null;throw e})
  return loading
}
function lookup(type){
  return ['classes','armor','species','backgrounds','traits','languages'].includes(type)?R[type]:books[type]
}
function ref(type,id,label){
  const row=lookup(type)?.[id]
  if(!row)return esc(label||'')
  return `<button type="button" class="term" data-act="article" data-kind="${esc(type)}" data-id="${esc(id)}">${esc(label||row.name)}</button>`
}
function rich(value,seen=new Set()){
  const text=String(value??'')
  if(!matcher)return esc(text)
  let offset=0,result=''
  for(const match of text.matchAll(matcher)){
    const key=aliases.get(fold(match[0]))
    if(!key||seen.has(key))continue
    seen.add(key)
    result+=esc(text.slice(offset,match.index))+ref('terms',key,match[0])
    offset=match.index+match[0].length
  }
  return result+esc(text.slice(offset))
}
const circle=n=>n===0?'Заговор':`${n}-й круг`
function meta(type,v){
  switch(type){
    case 'spells':return circle(v.level)+' · '+v.school
    case 'items':return [kinds[v.kind],v.rarity||v.category,v.quantity>1?'× '+v.quantity:''].filter(Boolean).join(' · ')
    case 'classes':return `Кость хитов к${v.hitDie}`
    case 'subclasses':return R.classes[v.cls].name+' · с 3-го уровня'
    case 'features':return (books.subclasses[v.sub]?.name||R.classes[v.cls]?.name)+' · '+v.level+' ур.'
    case 'feats':return kinds[v.kind]+' · '+v.minLevel+' ур.'
    case 'terms':return v.kind
    case 'languages':return v.initial?'Известен всем':v.category==='standard'?'Стандартный':'Редкий'
    case 'traits':return R.species[v.cls].name+' · '+v.level+' ур.'
    case 'species':return v.size+' · '+v.speed+' фт.'
    case 'backgrounds':return v.feat
    case 'armor':return v.cost+' зм'
    default:return ''
  }
}
function damageType(type=''){
  const key=fold(type)
  const name={яд:'урон ядом',кислота:'урон кислотой',огонь:'урон огнём',холод:'урон холодом',звук:'урон звуком',электричество:'урон электричеством',излучение:'урон излучением'}[key]
  return name||(/^(силовой|психический|колющий|дробящий|рубящий|некротический)$/.test(key)?key+' урон':key)
}
const dice=v=>String(v).replace(/(\d)d(?=\d)/g,'$1к')
const join=a=>a.filter(Boolean).join(' · ')
const bonus=n=>n>0?' + '+n:''
function articleBody(type,id){
  const v=lookup(type)[id], seen=new Set(type==='terms'?[id]:[])
  const text=value=>rich(value,seen)
  const rows=[]
  const field=(k,a,formatted=false)=>{if(a===undefined||a===null||a==='')return;rows.push(`<div class="pair"><span>${esc(k)}</span><b>${formatted?a:text(a)}</b></div>`)}
  let body=v.description?`<p>${text(v.description)}</p>`:''
  if(v.damageByCase)for(const [label,value] of Object.entries(v.damageByCase))field(label,join([dice(value),damageType(v.damageType)]))
  else if(v.damage)field('Базовый эффект',join([dice(v.damage)+bonus(v.damageBonus),damageType(v.damageType)]))
  if(v.healingByCase)for(const [label,value] of Object.entries(v.healingByCase))field(label,dice(value))
  else if(v.healing)field('Лечение',dice(v.healing))
  if(v.saves?.length)field(type==='spells'?'Спасбросок':'Спасброски',v.saves.map(k=>short[k]||k).join(', '))
  if(v.attack)field('Тип атаки',v.attack==='ranged'?'Дальнобойная':'Рукопашная')
  if(type==='items'){
    if(v.category&&v.rarity)field('Тип',v.category)
    if(v.properties?.length)field('Свойства',v.properties.map(k=>properties[k]).filter(Boolean).join(', '))
    field('Мастерство',v.mastery)
    if(v.attackBonus)field('Бонус атаки',sign(v.attackBonus))
    if(v.ac)field('КЗ',v.ac+(v.addDex?' + ЛОВ':'')+(v.dexCap?' (до +'+v.dexCap+')':''))
    if(v.versatile)field('Двумя руками',dice(v.versatile)+bonus(v.damageBonus))
    if(v.strength)field('Требование','СИЛ '+v.strength)
    if(v.dc)field('Сложность',v.dc)
    if(v.shieldBonus)field('КЗ от щита',sign(v.shieldBonus))
    if(v.magicAcBonus)field('Магия · КЗ',sign(v.magicAcBonus))
    if(v.acBonus)field('Бонус к КЗ',sign(v.acBonus))
    if(v.saveBonus)field('Спасброски',sign(v.saveBonus))
    if(v.resistance)field('Сопротивление',damageType(v.resistance))
    if(v.charges)field('Заряды',v.charges)
    if(v.chargeRoll)field('Восстановление',dice(v.chargeRoll))
    if(v.spellLevel!=null)field('Магия',circle(v.spellLevel))
    if(v.relatedSpells?.length)field('Заклинания',v.relatedSpells.map(k=>ref('spells',k)).filter(Boolean).join(', '),true)
    if(v.contains?.length)field('Содержимое',v.contains.map(r=>ref('items',r.id)+(r.quantity>1?' × '+r.quantity:'')).join(', '),true)
    if(v.ammoId)field('Боеприпасы',ref('items',v.ammoId),true)
    if(v.stealthDisadvantage)field('Скрытность','Помеха')
    if(v.reachFt)field('Досягаемость',v.reachFt+' фт.')
    if(v.rangeFt)field('Дальность',[v.rangeFt,v.longRangeFt].filter(Boolean).join(' / ')+' фт.')
    if(v.thrownFt)field('Бросок',[v.thrownFt,v.thrownLongFt].filter(Boolean).join(' / ')+' фт.')
    if(v.attunement!==undefined)field('Настройка',v.attunement?'Требуется':'Не требуется')
    if(v.weight!=null)field('Вес',v.weight+' фнт.')
    if(v.price!=null)field(v.estimatedPrice?'Оценка':'Цена',v.price+' зм')
    if(v.baseId)field('Основа',ref('items',v.baseId),true)
    const recipes=new Set((v.craft||[]).map(r=>join([r.days!=null?r.days+' дн.':'',r.cost!=null?r.cost+' зм':'',...(r.tools||[r.tool]).map(t=>books.items[t]?.name)])))
    for(const r of recipes)field('Изготовление',r)
    if(!body&&!rows.length)body='<p>В справочнике учтён только тип предмета. Условия применения определяет мастер.</p>'
  }
  if(type==='spells'){
    field('Классы',v.classes.map(k=>ref('classes',k)).join(', '),true)
    field('Наложение',join([v.castingTime,v.ritual?'Ритуал':'']))
    field('Дальность',v.range)
    const area={sphere:'Сфера',emanation:'Эманация',cube:'Куб',radius:'Область',cylinder:'Цилиндр',cone:'Конус',wall:'Стена',line:'Линия',square:'Квадрат'}
    if(v.area)field('Область',join([area[v.area],...Object.entries(v.dimensionsFt||{}).map(([k,n])=>({radius:'радиус',length:'длина',width:'ширина',height:'высота'}[k]+' '+n+' фт.'))]))
    for(const r of v.perSlot||[]){
      const unit={targets:'цели',darts:'стрелы',attacks:'атаки',flat:''}[r.kind]
      field('За каждый круг сверх '+r.above+'-го',r.kind==='dice'?'+'+r.add+'к'+r.sides:join([unit,'+'+r.add]))
    }
    const scale=v.cantripScale
    if(scale)field('Уровни '+scale.levels.join(', '),{dice:'Больше костей',attacks:'Больше атак',extra_dice:'Дополнительные кости',die_size:'Больше граней у кости'}[scale.kind])
    field('Длительность',join([v.duration,v.concentration?'Концентрация':'']))
    field('Компоненты',[...v.components].map(k=>({V:'Голос',S:'Жесты',M:'Материал'}[k])).filter(Boolean).join(', '))
    for(const r of v.materials||[])field('Материал',join([r.name,r.quantity>1?'× '+r.quantity:'',r.price?r.price+' зм':'',{cast:'расходуется',end:'расходуется в конце',conditional:'возможен расход'}[r.consumed]]))
  }
  if(type==='classes'){
    field('Владения',v.weapons.join(', '))
    field('Инструменты',v.tools.join(', '))
    field('Для мультикласса',v.multiclass.map(g=>g.map(k=>short[k]).join(' или ')+' ≥ 13').join(', '))
    field('Подклассы',Object.keys(books.classes[id].subclasses).map(k=>ref('subclasses',k)).join(', '),true)
  }
  if(type==='classes'||type==='subclasses'){
    const all=type==='classes'?books.classes[id].features:v.features
    for(const level of [...new Set(all.map(f=>f.level))].sort((a,b)=>a-b)){
      field(level+' ур.',all.filter(f=>f.level===level).map(f=>ref('features',f.id)).join(', '),true)
    }
  }
  if(type==='features'){
    field('Класс',ref('classes',v.cls),true)
    if(v.sub)field('Подкласс',ref('subclasses',v.sub),true)
    if(v.option)field('На выбор',{maneuver:'Приём',metamagic:'Метамагия',invocation:'Воззвание'}[v.option])
    if(!v.description)field('Подробности','Сверьте условия применения с мастером по Книге игрока.')
    if(v.page)field('Книга игрока','Страница '+v.page)
  }
  if(type==='species'){
    field('Особенности',v.traitIds.map(k=>ref('traits',k)).join(', '),true)
    for(const option of Object.values(v.forms))field('Форма · '+option.level+' ур.',option.name+' · '+option.description)
    for(const line of Object.values(v.lineages))field(line.name,line.description)
  }
  if(type==='traits'){
    field('Вид',ref('species',v.cls),true)
    if(v.gate==='active_revelation_only')field('Условие','Только при выборе этой формы откровения.')
    if(v.gate==='selected_variant_only')field('Условие','Только для выбранного наследия.')
  }
  if(type==='languages')field('Изучение',v.initial?'Известен каждому персонажу с начала игры.':v.category==='standard'?'Можно выбрать при создании персонажа.':'Для изучения нужен особый источник или разрешение мастера.')
  if(type==='backgrounds'){
    field('Характеристики',v.abilities.map(k=>short[k]).join(', '))
    field('Навыки',names(v.skills,R.skills))
    field('Черта',ref('feats',v.featId.replace(/magic_initiate_.+/,'magic_initiate'),v.feat),true)
  }
  if(type==='feats'){
    if(v.requires.caster)field('Требование','Сотворение заклинаний'+(id==='boon_of_spell_recall'?'':' или Магия договора'))
    if(v.requires.armor)field('Подготовка',({shield:'Щиты',light:'Лёгкие доспехи',medium:'Средние доспехи',heavy:'Тяжёлые доспехи'})[v.requires.armor])
    if(v.requires.any13.length)field('Не ниже 13',v.requires.any13.map(k=>short[k]).join(' или '))
    if(v.gain)field('Повышение',`+${v.gain} · ${v.abilities.map(k=>short[k]).join(' / ')} · до ${v.cap}`)
  }
  const note=privateText.get(type+'/'+id)
  return body+rows.join('')+(note?`<h3>Личное дополнение</h3><p class="notes">${esc(note)}</p>`:'')
}



function article(type,id){
  const v=lookup(type)[id]
  return `<div class="minor">${categories[type]}</div><h2 id="modalHeading">${esc(v.name)}</h2><small>${esc(meta(type,v))}</small>
    <div class="article">${articleBody(type,id)}</div>`
}
function legal(){
  return `<div class="wrap page prose"><h1>Правовая информация</h1><article class="panel">
   <h2>Правила игры</h2><p lang="en">${esc(R.source.attribution)}</p>
   <p>Для CCL отобраны параметры персонажей, предметов и заклинаний, подготовлены неофициальные русские пояснения и реализованы формулы.</p>
   <p><a href="${R.source.url}">SRD 5.2.1 ↗</a> · <a href="${R.source.licenseUrl}">CC BY 4.0 ↗</a></p>
   <p>Шрифты WSGuild Fairy предоставлены для этого сайта. Личные дополнения остаются в текущей вкладке.</p>
   </article></div>`
}
function catalog(user){
  return `<div class="wrap page"><h1>${icon(87,28)} Справочник</h1>
    <p>Найдите понятие, предмет или правило. Нажмите на выделенный термин, чтобы увидеть его значение.</p>
    <div class="toolbar">
    <select id="category" aria-label="Раздел">${Object.entries(categories).map(([id,name])=>`<option value="${id}">${name} · ${Object.keys(lookup(id)).length}</option>`).join('')}</select>
    <input type="search" id="bookSearch" placeholder="Поиск по названию или свойству" aria-label="Поиск по справочнику">
    ${user&&!demo?'<button class="secondary" data-act="local-text">Личные пояснения</button>':''}</div>
    <a class="btn secondary" href="#treasure">Сокровища и изготовление</a>
    <div id="bookResults">${results('terms','')}</div></div>`
}
function results(type,query,offset=0){
  const q=fold(query.trim())
  const matches=Object.entries(lookup(type)).filter(([,v])=>fold([v.name,v.nameEn,meta(type,v),v.family,v.kind==='spell'?v.classes.map(k=>R.classes[k]?.name).join(' '):'',v.aliases?.join(' '),v.properties?.map(p=>properties[p]).join(' ')].join(' ')).includes(q))
  matches.sort((a,b)=>a[1].name.localeCompare(b[1].name,'ru'))
  return `<div class="row paged"><small>Найдено · ${matches.length}</small><div class="actions">
    ${offset?`<button data-act="more" data-offset="${offset-24}">${icon(21,20)} Назад</button>`:''}
    ${matches.length>offset+24?`<button data-act="more" data-offset="${offset+24}">Далее ${icon(22,20)}</button>`:''}</div></div>
    <div class="book-grid">${matches.slice(offset,offset+24).map(([k,v])=>`<button class="panel" data-act="article" data-kind="${type}" data-id="${esc(k)}"><b>${esc(v.name)}</b><small>${esc(meta(type,v))}</small></button>`).join('')}</div>`
}
function localDialog(){
  return `<h2 id="modalHeading">Личные пояснения</h2><p>Загрузите свои разрешённые записи в формате JSON до 2 МиБ. Текст виден в этой вкладке до выхода или обновления и не отправляется на сервер.</p>
  <p>Пример записи</p><code>{"spells/fireball":"Моя заметка"}</code>
  <form data-form="local-text"><label>Файл JSON<input type="file" name="file" required accept=".json,application/json"></label><p class="error" role="alert"></p>
    <button class="primary">Открыть в этой вкладке</button></form>
    <button class="link" data-act="clear-text">Очистить личные пояснения</button>`
}
function clearNotes(){privateText.clear()}
async function readNotes(file){
  if(!file?.size||file.size>2*1024*1024)throw Error('Выберите непустой файл до 2 МиБ.')
  let entries
  try{
    const obj=JSON.parse(await file.text())
    if(!obj||Array.isArray(obj)||typeof obj!=='object')throw Error()
    entries=Object.entries(obj)
    if(!entries.length||!entries.every(([key,text])=>{
      const [type,id,...tail]=key.split('/')
      return !tail.length&&Object.hasOwn(categories,type)&&Object.hasOwn(lookup(type),id)&&typeof text==='string'&&text.length<=100000
    }))throw Error()
  }catch{throw Error('Проверьте ключи, формат и размер пояснений.')}
  privateText=new Map(entries)
  return entries.length
}

export { loadBooks,books,ref,rich,article,articleBody,legal,catalog,results,localDialog,clearNotes,readNotes,circle }
