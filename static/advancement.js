import {icon} from './icons.js'
import {R,short,sign,esc} from './model.js'
import {books,ref,rich,circle} from './knowledge.js'
import {languagePlan,reconcileLanguages} from './demo.js'
import {reconcileGear} from './sheetState.js'
import {emptyPlay} from './play.js'

const total=d=>d.build.levelOrder.length
const terrains={arid:'Засушливая',polar:'Полярная',temperate:'Умеренная',tropical:'Тропическая'}
function circleOptions(b){
  if(b.subclasses.druid==='circle_of_the_land')return select('Местность Круга земли','terrain',
    '<option value="">Не выбрана</option>'+options(Object.keys(terrains),terrains,b.terrain))
  if(b.subclasses.druid==='circle_of_the_stars')return `<label class="inline"><input type="checkbox" data-build="starMap" ${b.starMap?'checked':''}>Звёздная карта в руках</label>`
  return ''
}
const sizeNames={small:'Маленький',medium:'Средний'}
const selected=(a,b)=>a===b?' selected':''
const options=(ids,dict,current)=>ids.map(k=>`<option value="${esc(k)}"${selected(k,current)}>${esc(dict[k].name||dict[k])}</option>`).join('')
const skillName = key=>R.skills[key].name
const fieldIcons={languages:18,languageChoice:18,subclass:60,originFeat:63,feat:63,expertise:64,mcSkill:64,speciesSkill:64,extraSkill:64,wornArmor:73}
const select=(title,field,inner,other='')=>`<label>${fieldIcons[field]?icon(fieldIcons[field],20)+' ':''}${title}<select data-build="${field}" ${other}>${inner}</select></label>`
function newBuild(d){
  d.build={levels:{[d.classId]:1},levelOrder:[d.classId],subclasses:{},lineage:'',size:'medium',spellAbility:'',speciesSkill:'',originFeat:'',languages:[],extraSkills:[],multiclassSkills:{},increases:{},feats:{},spells:[],items:[]}
  d.play=emptyPlay()
  setSpecies(d)
  return d
}
function upgrade(d){
  if(!d.build)newBuild(d)
  if(!d.play)d.play=emptyPlay()
  return d
}
const trained=d=>[...d.skills,...R.backgrounds[d.backgroundId].skills]
function setSpecies(d){
  const sp=R.species[d.speciesId], b=d.build
  b.size=sp.sizes[0];b.lineage=Object.keys(sp.lineages)[0]||''
  b.spellAbility=sp.spellAbilities[0]||''
  b.speciesSkill=sp.skillOptions.find(k=>!trained(d).includes(k))||''
  b.originFeat=sp.featOptions.find(k=>k!==R.backgrounds[d.backgroundId].featId)||''
  // Keep independent class and feat choices when ancestry changes.
}
function changePrimary(d,previous){
  if(previous===d.classId)return
  const b=d.build
  if(total(d)>1||(b.spells.length+b.items.length)>0)throw Error('Для смены основного класса сначала вернитесь к одному уровню и уберите выбранные заклинания и вещи.')
  const play=d.play
  newBuild(d)
  d.play=play
  d.build.languages=b.languages||[]
  reconcileLanguages(d)
}
function speciesOptions(d){
  const sp=R.species[d.speciesId],bg=R.backgrounds[d.backgroundId],b=d.build
  const line=sp.lineages[b.lineage]
  return `<div class="build-options">
    ${sp.sizes.length>1?select('Размер','size',options(sp.sizes,sizeNames,b.size)):''}
    ${line?select('Наследие','lineage',options(Object.keys(sp.lineages),sp.lineages,b.lineage)):''}
    ${sp.spellAbilities.length?select('Магия вида','spellAbility',options(sp.spellAbilities,R.abilities,b.spellAbility)):''}
    ${sp.featOptions.length?select('Черта вида','originFeat',options(sp.featOptions.filter(k=>k!==bg.featId||R.originFeats[k].repeatable),R.originFeats,b.originFeat)):''}</div>
    ${line?`<p>${rich(line.description)}</p>`:''}
    ${b.originFeat?`<p>${rich(R.originFeats[b.originFeat].description)}</p>`:''}`
}
function languageSource(key){
  return ({creation:'Создание',rogue:'Плут',ranger:'Следопыт',pc_02:'Создание',cf_cls_rogue_01_03:'Плут',cf_cls_ranger_02_01:'Следопыт',cf_cls_druid_01_01:'Друид'})[key]||books.features[key]?.name||'Умение'
}
function languageOptions(d){
  const plan=languagePlan(d,R)
  const automatic=plan.automatic.map(v=>ref('languages',v.id)+' · '+languageSource(v.source)).join(', ')
  return `<h3>Языки</h3><p class="automatic-languages">Автоматически — ${automatic}</p>
    <div class="build-options">${plan.choices.map(c=>Array.from({length:c.count},(_,i)=>{
      const ids=c.options.filter(k=>c.selected[i]===k||!c.selected.includes(k))
      return select(languageSource(c.key)+(c.count>1?' · язык '+(i+1):' · ещё один язык'),c.key==='creation'?'languages':'languageChoice',
        '<option value="">Не выбран</option>'+options(ids,R.languages,c.selected[i]),`data-pos="${i}" data-class="${c.key}"`)
    }).join('')).join('')}</div>`
}
function skillRows(d){
  const b=d.build,sp=R.species[d.speciesId]
  const count=[R.backgrounds[d.backgroundId].featId,b.originFeat,...Object.values(b.feats)].reduce((n,k)=>n+(R.originFeats[k]?.skillCount||0)+(k==='skill_expert'?1:0),0)
  const used=[...trained(d),b.speciesSkill,...b.extraSkills,...Object.values(b.multiclassSkills).flat()]
  function skillPick(label,ids,val,index=0,cls=''){
    return select(label,cls?'mcSkill':label==='Навык вида'?'speciesSkill':'extraSkill',
      '<option value="">Выберите навык</option>'+options(ids.filter(k=>k===val||!used.includes(k)),R.skills,val),`data-pos="${index}" data-class="${cls}"`)
  }
  const rows=sp.skillOptions.length?[skillPick('Навык вида',sp.skillOptions,b.speciesSkill)]:[]
  for(const id of Object.keys(b.levels)){
    const c=R.classes[id]
    if(id===d.classId)continue
    for(let i=0;i<c.multiclassSkills;i++)rows.push(skillPick('Мультикласс · '+c.name,c.skills,b.multiclassSkills[id]?.[i],i,id))
  }
  for(let i=0;i<Math.max(count,b.extraSkills.length);i++)rows.push(skillPick((i>=count?'Снимите лишний навык · ':'Навык от черты · ')+(i+1),Object.keys(R.skills),b.extraSkills[i],i))
  return rows.length?`<h3>Дополнительные владения</h3><div class="build-options">${rows.join('')}</div>
    ${count?'<small>Вместо навыка можно выбрать инструмент и указать его в заметках.</small>':''}`:''
}
function featSlots(b){
  const counts={},slots=[]
  b.levelOrder.forEach((cls,i)=>{
    const n=counts[cls]=(counts[cls]||0)+1
    if([4,8,12,16,19].includes(n)||(cls==='fighter'&&[6,14].includes(n))||(cls==='rogue'&&n===10))
      slots.push([cls+'-'+n,cls,n,i+1])
  })
  return slots
}
function levelChoice(b,slot,id,n,level){
  const feat=b.feats[slot],f=books.feats[feat]
  const choices=Object.keys(books.feats).filter(k=>k!=='ability_score_improvement'&&books.feats[k].minLevel<=level)
  const optionsList=['general','origin','style','epic'].map(kind=>{
    const labels={origin:'Происхождение',style:'Боевые стили',general:'Универсальные',epic:'Эпические дары'}
    const ids=choices.filter(k=>books.feats[k].kind===kind)
    return ids.length?`<optgroup label="${labels[kind]}">${options(ids,books.feats,feat)}</optgroup>`:''
  }).join('')
  const increased=Object.entries(b.increases[slot]||{}).flatMap(([k,n])=>Array(n).fill(k))
  const statPick=Array.from({length:f?.gain??2},(_,i)=>select('Характеристика +1','increase',
    '<option value="">Не выбрана</option>'+options(f?.abilities||Object.keys(short),R.abilities,increased[i]),
    `data-slot="${slot}" data-pos="${i}"`)).join('')
  return `<div class="explain">${select(`${R.classes[id].name} · ${n} ур.`,'feat','<option value="">Увеличение характеристик</option>'+optionsList,`data-slot="${slot}"`)}
    ${feat?`<p>${ref('feats',feat)} · ${rich(f.description)}</p>`:'<p>Выберите одну характеристику дважды или две разные по одному разу.</p>'}
    <div class="build-options">${statPick}</div></div>`
}
const resourcesRu={mastery:'Свойства мастерства',invocations:'Воззвания',arcanum_max:'Высший круг арканума',sorcery_points:'Очки чародейства',metamagic_count:'Метамагия',book_min:'Минимум в книге',inspiration_die:'Вдохновение',rage_uses:'Ярость',rage_bonus:'Бонус ярости',second_wind:'Второе дыхание',action_surge:'Всплеск действий',indomitable:'Упорный',wild_shape:'Дикий облик',channel:'Божественный канал',lay_hands:'Наложение рук',hunters_mark:'Метка охотника',focus_points:'Очки фокуса',martial_die:'Боевые искусства',sneak_dice:'Скрытая атака'}
function featurePanel(d,id){
  const n=d.build.levels[id],c=books.classes[id],sub=c.subclasses[d.build.subclasses[id]],row=c.levels[n-1]
  const list=[...c.features,...(sub?.features||[])].filter(f=>!f.option&&f.level<=n&&f.name!=='Подкласс')
  const parameters=Object.entries(resourcesRu).filter(([k])=>row[k]).map(([k,v])=>v+' · '+String(row[k]).replace('d','к'))
  return `<div class="explain"><b>${ref('classes',id)} · ${n} ур.${sub?' · '+ref('subclasses',d.build.subclasses[id]):''}</b>
    <p>${list.map(f=>ref('features',f.id)).join(', ')}</p>
    <small>${parameters.join(' · ')}</small></div>`
}


function trainingOptions(d,s){
  const b=d.build
  const styleList=Object.keys(books.feats).filter(k=>books.feats[k].kind==='style')
  const pick=(count,field,label,ids,dict)=>Array.from({length:Math.max(count||0,b[field]?.length||0)},(_,i)=>{
    const value=b[field]?.[i]
    const choices=[...new Set([...ids,...(value?[value]:[])])].filter(k=>k===value||!b[field]?.includes(k))
    return select(label+' '+(i+1),field,'<option value="">Не выбрано</option>'+options(choices,dict,value),`data-pos="${i}"`)
  }).join('')
  return `<div class="build-options">${pick(s?.styleCount,'fightingStyles','Боевой стиль',styleList,books.feats)}
  ${pick(s?.expertiseCount,'expertise','Экспертность',(s?.proficient||[]).filter(k=>k!==b.scholar),R.skills)}
  ${s?.scholarOptions?.length||b.scholar?select('Академические знания','scholar','<option value="">Не выбрано</option>'+options(s?.scholarOptions||[b.scholar],R.skills,b.scholar)):''}
  ${pick(s?.metamagicCount,'metamagic','Метамагия',s?.metamagicOptions||[],books.features)}
  ${pick(s?.maneuverCount,'maneuvers','Приём',s?.maneuverOptions||[],books.features)}</div>
  ${(b.fightingStyles||[]).map(k=>`<p>${ref('feats',k)} · ${rich(books.feats[k].description)}</p>`).join('')}`
}

function growth(d,s){
  const b=d.build,n=total(d),slots=featSlots(b)
  const row=books.classes.advancement[n-1]
  return `<h3>${n}-й уровень · Мастерство ${sign(row.pb)}</h3>
    <details class="hint"><summary>Опыт и здоровье</summary>
      <p>Порог опыта · ${row.xp}. Уровень можно назначить за этап истории. Прибавку ОЗ можно взять по классу или определить броском.</p></details>
    ${Object.entries(b.levels).map(([id,count])=>{
      const c=R.classes[id],opts=books.classes[id].subclasses
      return `<div class="level-line"><div><b>${ref('classes',id)} · ${count}</b><small>За уровень +${c.hitDie/2+1} ОЗ и модификатор Телосложения</small></div>
      ${n<20?`<button class="secondary" data-act="level" data-id="${id}">${icon(56)} +1 уровень</button>`:''}</div>
      ${count>=3?select('Подкласс','subclass','<option value="">Выберите подкласс</option>'+options(Object.keys(opts),opts,b.subclasses[id]),`data-class="${id}"`):''}`
    }).join('')}
    ${circleOptions(b)}
    ${n<20&&Object.keys(b.levels).length<12?`<label>${icon(58)} Добавить класс<select id="newClass" data-build="addClass"><option value="">Выберите класс для нового уровня</option>${Object.keys(R.classes).filter(id=>!b.levels[id]).map(id=>{
      const cls=R.classes[id]
      return `<option value="${id}">${cls.name} · ${cls.multiclass.map(g=>g.map(k=>short[k]).join(' или ')+' 13').join(', ')}</option>`
    }).join('')}</select></label>`:''}
    ${n>1?`<button class="link" data-act="undoLevel">${icon(57)} Убрать последний уровень · ${R.classes[b.levelOrder.at(-1)].name}</button>`:''}
    ${n>1?`<details class="hit-rolls" ${Object.keys(b.hpRolls||{}).length?'open':''}><summary>Броски костей хитов</summary>
      <p>Укажите результат без модификатора Телосложения. Пустое поле оставляет фиксированное значение.</p>
      <div class="build-options">${b.levelOrder.slice(1).map((id,i)=>{
        const c=R.classes[id],lv=i+2
        return `<label>${lv} ур. · ${c.name} · к${c.hitDie}<input type="number" min="1" max="${c.hitDie}" data-build="hpRoll" data-pos="${lv}" value="${b.hpRolls?.[lv]??''}" placeholder="${c.hitDie/2+1}"></label>`
      }).join('')}</div></details>`:''}
    ${Object.keys(b.levels).length>1?`<small>Порядок · ${b.levelOrder.map(k=>R.classes[k].name).join(' → ')}</small>`:''}
    ${slots.length?'<h3>Черты и повышения</h3>'+slots.map(slot=>levelChoice(b,...slot)).join(''):''}
    ${skillRows(d)}${trainingOptions(d,s)}
    ${languagePlan(d,R).choices.length>1||d.build.levels.druid?languageOptions(d):''}
    <details class="hint" data-keep="features"><summary>Полученные умения</summary>${Object.keys(b.levels).map(id=>featurePanel(d,id)).join('')}</details>
    ${s?.warnings?.length?`<p class="warn">${esc(s.warnings.join(' '))}</p>`:''}`
}
function addLevel(d,id){
  const b=d.build
  if(total(d)>=20)throw Error('У персонажа уже 20 уровней.')
  if(!R.classes[id])throw Error('Выберите класс.')
  b.levelOrder.push(id);b.levels[id]=(b.levels[id]||0)+1
  reconcileLanguages(d)
}
function undoLevel(d){
  const b=d.build
  if(total(d)<2)return
  if(b.hpRolls)delete b.hpRolls[total(d)]
  const id=b.levelOrder.pop(), slot=id+'-'+b.levels[id]
  if(--b.levels[id]<3){
    delete b.subclasses[id]
    if(id==='druid'){delete b.terrain;delete b.starMap}
  }
  if(!b.levels[id]){delete b.levels[id];delete b.multiclassSkills[id]}
  delete b.increases[slot];delete b.feats[slot]
  reconcileLanguages(d)
}



function choicesChanged(d,t){
  const b=d.build,{build:field,slot,pos,class:cls}=t.dataset,value=t.value
  switch(field){
    case 'hpRoll':
      if(value!=='')(b.hpRolls??={})[pos]=Number(value)
      else if(b.hpRolls)delete b.hpRolls[pos]
      break
    case 'addClass':if(value)addLevel(d,value);break
    case 'terrain':if(value)b.terrain=value;else delete b.terrain;break
    case 'starMap':b.starMap=t.checked;break
    case 'subclass':
      if(cls==='druid'&&value!==b.subclasses.druid){delete b.terrain;delete b.starMap}
      if(value)b.subclasses[cls]=value;else delete b.subclasses[cls]
      break
    case 'feat':
      delete b.increases[slot]
      if(value)b.feats[slot]=value;else delete b.feats[slot]
      break
    case 'increase':{
      const values=Object.entries(b.increases[slot]||{}).flatMap(([k,n])=>Array(n).fill(k))
      values[Number(pos)]=value
      const changed={}
      for(const k of values.filter(Boolean))changed[k]=(changed[k]||0)+1
      if(Object.keys(changed).length)b.increases[slot]=changed
      else delete b.increases[slot]
      break
    }
    case 'languageChoice':{
      const extra=b.languageChoices??={},list=extra[cls]??=[]
      if(value)list.splice(Number(pos),1,value);else list.splice(Number(pos),1)
      if(!list.length)delete extra[cls]
      if(!Object.keys(extra).length)delete b.languageChoices
      break
    }
    case 'languages':case 'metamagic':case 'maneuvers':case 'fightingStyles':case 'expertise':{
      const list=b[field]??=[]
      if(value)list.splice(Number(pos),1,value);else list.splice(Number(pos),1)
      break
    }
    case 'extraSkill':case 'mcSkill':{
      const array=field==='extraSkill'?b.extraSkills:(b.multiclassSkills[cls]??=[])
      if(value)array.splice(Number(pos),1,value);else array.splice(Number(pos),1)
      break
    }
    case 'attune':b.items[Number(pos)].attuned=t.checked;break
    case 'qty':b.items[Number(pos)].qty=Number(value);if(Number(value)>=1)reconcileGear(d);break
    case 'originFeat':b.originFeat=value;break
    case 'wornArmor':
      if(value)b.wornArmorId=value
      else delete b.wornArmorId
      break
    case 'prepare':{
      if(t.checked)d.play.prepared.push(value)
      else d.play.prepared=d.play.prepared.filter(k=>k!==value)
      break
    }
    case 'scholar':if(value)b.scholar=value;else delete b.scholar;break
    case 'speciesSkill':case 'size':case 'lineage':case 'spellAbility':b[field]=value;break
  }
}
function available(v,id,s){
  if(!s)return false
  return s.grantedSpells?.includes(id)||Object.entries(s.spellcasting||{}).some(([cls,limit])=>
    (v.classes.includes(cls)||(['fighter','rogue'].includes(cls)&&v.classes.includes('wizard')))
    &&(v.level?v.level<=limit.maxLevel:limit.cantrips>0))
}
function findItems(d,s,kind,q,filter=''){
  const spells=kind==='spells',key=q.trim().toLowerCase().replaceAll('ё','е')
  const all=Object.entries(books[kind]).filter(([id,v])=>{
    if(spells&&(!available(v,id,s)||d.build.spells.includes(id)))return false
    if(!spells&&(v.kind==='service'||d.build.items.some(it=>it.id===id)))return false
    if(filter&&String(spells?v.level:v.kind)!==filter)return false
    return [v.name,v.nameEn,v.category,v.rarity,v.school].join(' ').toLowerCase().replaceAll('ё','е').includes(key)
  }).sort((a,b)=>a[1].name.localeCompare(b[1].name,'ru'))
  return all.length?`<div class="result-total" role="status">Найдено · ${all.length}</div><div class="pick-list">${all.map(([id,v])=>`<div>${ref(kind,id)}
    <small>${spells?circle(v.level):v.rarity||v.category||''}</small>
    <button data-act="take" class="link" data-kind="${kind}" data-id="${id}" aria-label="Добавить ${esc(v.name)}" title="Добавить ${esc(v.name)}">${icon(kind==='items'?82:90)}<span aria-hidden="true">+</span></button></div>`).join('')}</div>`:'<p>Нет доступных позиций. Проверьте поиск и выбранные уровни классов.</p>'
}
function picker(d,s,kind){
  const spells=kind==='spells'
  const filters=spells?Array.from({length:10},(_,i)=>[i,circle(i)]):[['weapon','Оружие'],['armor','Доспехи'],['gear','Снаряжение'],['magic','Магические предметы'],['treasure','Сокровища']]
  return `<div class="toolbar"><input autocomplete="off" type="search" id="find-${kind}" data-find="${kind}" placeholder="Найти ${spells?'заклинание':'предмет'}" aria-label="Поиск · ${spells?'книга':'рюкзак'}">
    <select id="filter-${kind}" data-find="${kind}" aria-label="Показать ${spells?'круг':'категорию'}">
    <option value="">${spells?'Все круги':'Все категории'}</option>${filters.map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>
    <div id="results-${kind}">${findItems(d,s,kind,'')}</div>`
}
function outfit(d,content,edit=null){
  const sheet=d.play?.sheet
  const names=Object.fromEntries(Object.entries(sheet?.gear||{}).map(([slot,id])=>[slot,books.items[id]?.name||sheet.items?.find(v=>v.id===id)?.name||'']))
  const slots=edit===null?'':`data-worn="${esc(JSON.stringify(names))}" ${edit?'data-edit':''}`
  const protection=R.armor[d.build?.wornArmorId||d.armorId]
  return `<ccl-equipment ${slots} data-class="${esc(d.classId)}" data-protection="${esc(protection.name)}"
    data-count="${(d.build?.items?.length||0)+(sheet?.items?.length||0)}" ${protection.category!=='none'?'data-armor':''}></ccl-equipment>
    <div class="protection">${content}</div>`
}
function protectionControls(d,s){
  const worn=d.build?.wornArmorId
  const allowed=s?.armorProficiencies
  const ids=Object.keys(R.armor).filter(k=>{
    const v=R.armor[k]
    return k===worn||!allowed||((v.category==='none'||allowed.includes(v.category))&&(!v.shield||allowed.includes('shield')))
  })
  const armor=R.armor[worn||d.armorId]
  return outfit(d,`
    ${select('Надетая защита','wornArmor','<option value="">Стартовый комплект · '+esc(R.armor[d.armorId].name)+'</option>'+options(ids,R.armor,worn))}
    <details class="hint"><summary>Как учитывается защита</summary>
      <p>${rich(armor.description)}</p>
      <small>Учитывается вес надетой защиты. В рюкзак её повторно добавлять не нужно. Смена комплекта не списывает золото.</small></details>`)
}
function pack(d,s,edit=false){
  const items=d.build?.items||[]
  return `${edit?'':`<h3>${icon(72,28)} Рюкзак · ${items.length}</h3>`}
    ${s?`<div class="pack-stats"><span>Вес · ${s.weight} / ${s.capacity} фнт.</span><span>Настройка · ${s.attuned} / 3</span></div>`:''}
    ${items.map(({id,qty,attuned},i)=>`<div class="pack-line">${ref('items',id)}
      ${edit?`<label>Кол-во<input type="number" min="1" max="999" data-build="qty" data-pos="${i}" value="${qty}"></label>
      ${books.items[id].attunement?`<label class="inline"><input type="checkbox" data-build="attune" data-pos="${i}" ${attuned?'checked':''}>${icon(attuned?78:77)} Настроен</label>`:''}
      <button data-act="drop" data-kind="items" data-id="${id}" class="link">${icon(30,20)} Убрать</button>`:`<span>× ${qty} ${attuned?'· Настроен':''}</span>`}</div>`).join('')}
    ${edit?picker(d,s,'items'):''}
    <details class="hint"><summary>Вес, цена и свойства</summary>
      <p>Масса включает надетую защиту и вещи с известным весом. Добавление предмета не списывает золото. Магические эффекты учитываются вручную.</p></details>`
}
function magicBook(d,s,edit=false){
  const casting=Object.entries(s?.spellcasting||{}),known=d.build?.spells||[]
  return `${edit?'':`<h3>${icon(89,28)} Заклинания · ${known.length}</h3>`}
    ${casting.map(([id,c])=>`<p>${ref('classes',id)} · ${short[c.ability]} · Сл ${c.dc} · атака ${sign(c.attack)} · заговоров ${c.cantrips} · подготовка ${c.prepared}</p>`).join('')}
    ${d.build?.terrain?'<p>Местность · '+terrains[d.build.terrain]+'</p>':''}
    ${d.build?.starMap?'<p>Звёздная карта в руках</p>':''}
    ${s?.grantedSpells?.length?`<p>От вида, класса и подкласса · ${s.grantedSpells.map(k=>ref('spells',k)).filter(Boolean).join(', ')}</p>`:''}
    ${s?.slots?.some(Boolean)?`<p>Ячейки по кругам · ${s.slots.filter(Boolean).join(' / ')}</p>`:''}
    ${s?.pact?.count?`<p>Магия договора · ${s.pact.count} яч. ${s.pact.level}-го круга</p>`:''}
    ${known.map(id=>`<div class="pack-line">${ref('spells',id)} <small>${circle(books.spells[id].level)}</small>
    ${edit?`<label class="inline"><input type="checkbox" data-build="prepare" value="${id}" ${d.play.prepared.includes(id)?'checked':''}>${icon(d.play.prepared.includes(id)?93:92)} Подготовлено</label>
    <button class="link" data-act="drop" data-kind="spells" data-id="${id}">${icon(30,20)} Убрать</button>`:d.play?.prepared.includes(id)?'<small>Подготовлено</small>':''}</div>`).join('')}
    ${edit?picker(d,s,'spells'):''}
    <details class="hint"><summary>Подготовка заклинаний</summary>
      <p>Подготовленные заклинания и заговоры можно отметить здесь или в разделе «Игра». Проверяются класс, круг и количество. Особые списки и замены сверяйте с мастером.</p></details>`
}
function inventory(d,s,view='gear'){
  const sections=[['gear',71,'Экипировка'],['items',72,'Рюкзак'],['spells',89,'Заклинания']]
  const button=([key,id,title])=>`<button type="button" data-act="pack-view" data-value="${key}" aria-controls="pack-panel" aria-pressed="${view===key}">${icon(id,20)}${title}</button>`
  return `<div class="pack-switch" role="group" aria-label="Рюкзак и магия">${sections.map(button).join('')}</div>
    <div id="pack-panel" data-view="${view}">
      ${view==='spells'?magicBook(d,s,true):view==='items'?pack(d,s,true):protectionControls(d,s)}
    </div>`
}
function gainSummary(d){
  const b=d.build
  if(!b)return ''
  const chosen=(b.metamagic||[]).concat(b.maneuvers||[])
  return `${chosen.length?'<p>Выбранные умения · '+chosen.map(id=>ref('features',id)).join(', ')+'</p>':''}${b.fightingStyles?.length?'<p>Боевые стили · '+b.fightingStyles.map(id=>ref('feats',id)).join(', ')+'</p>':''}${b.scholar?'<p>Академические знания · '+skillName(b.scholar)+'</p>':''}${b.expertise?.length?'<p>Экспертность · '+b.expertise.map(skillName).join(', ')+'</p>':''}${Object.keys(b.levels).map(id=>featurePanel(d,id)).join('')}
    ${featSlots(b).map(([slot,cls,n])=>`<p>${R.classes[cls].name}, ${n} ур. · ${ref('feats',b.feats[slot]||'ability_score_improvement')}
    ${Object.entries(b.increases[slot]||{}).map(([k,v])=>short[k]+' +'+v).join(', ')}</p>`).join('')}
    ${Object.entries(b.hpRolls||{}).map(([n,v])=>`<p>Кость хитов · ${n} ур. · ${v} на к${R.classes[b.levelOrder[Number(n)-1]].hitDie}</p>`).join('')}
    ${b.originFeat?`<p>${esc(R.originFeats[b.originFeat].name)}. ${rich(R.originFeats[b.originFeat].description)}</p>`:''}`
}

export { languageSource,picker,total,newBuild,upgrade,setSpecies,changePrimary,speciesOptions,languageOptions,skillRows,growth,addLevel,undoLevel,choicesChanged,findItems,outfit,pack,magicBook,inventory,gainSummary }
