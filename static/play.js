import {validateSheet} from './sheetState.js'

const optional=['hitDiceSpent','heroicInspiration','deathSaves','conditions','exhaustion','wallet','sheet']
const coinValues={gp:100,cp:1,sp:10,ep:50,pp:1000}
const maxCoins=999999999
const conditionIds=books=>Object.keys(books.terms).filter(id=>
  id!=='exhaustion'&&books.terms[id].canonicalId?.startsWith('condition.'))
const resources={
  barbarian:{rage_uses:['Ярость',1]},
  fighter:{second_wind:['Второе дыхание',1],action_surge:['Всплеск действий',-1],indomitable:['Упорный',0]},
  cleric:{channel:['Божественный канал',1]},paladin:{channel:['Божественный канал',1],lay_hands:['Наложение рук',0]},
  monk:{focus_points:['Очки фокуса',-1]},druid:{wild_shape:['Дикий облик',1]},
  ranger:{hunters_mark:['Метка охотника',0]},sorcerer:{sorcery_points:['Очки чародейства',0]}
}
function resourceList(d,s,books){
  const out={}
  for(const [id,n] of Object.entries(d.build.levels)){
    const row=books.classes[id].levels[n-1]
    for(const [field,[name,short]] of Object.entries(resources[id]||{})){
      if(row[field])out[id+'.'+field]={id,name,short,limit:row[field]}
    }
  }
  if(d.build.levels.bard)out['bard.inspiration']={id:'bard',name:'Вдохновение',short:d.build.levels.bard>=5?-1:0,limit:Math.max(1,s.mods.cha)}
  return out
}
function emptyPlay(){
  return {xp:0,damage:0,tempHp:0,slots:Array(9).fill(0),pactSpent:0,uses:{},prepared:[]}
}
function validatePlay(data,s,books){
  if(!Object.hasOwn(data,'play'))return
  const p=data.play
  const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
  const valid=(ok,reason='Неверный формат игровых показателей.')=>{if(!ok)throw Error(reason)}
  const required=Object.keys(emptyPlay())
  valid(data.build&&record(p)&&required.every(key=>Object.hasOwn(p,key))&&
    Object.keys(p).every(key=>optional.includes(key)||required.includes(key)))
  const num=(n,max)=>valid(Number.isInteger(n)&&n>=0&&n<=max,`Допустимо целое значение от 0 до ${max}.`)
  num(p.xp,999999999);num(p.damage,s.hp);num(p.tempHp,9999);num(p.pactSpent,s.pact.count)
  const exact=(obj,keys)=>record(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k))
  if(Object.hasOwn(p,'heroicInspiration'))valid(typeof p.heroicInspiration==='boolean','Отметьте наличие героического вдохновения.')
  if(Object.hasOwn(p,'deathSaves')){
    valid(exact(p.deathSaves,['successes','failures']),'Укажите успехи и провалы спасбросков от смерти.')
    const {successes,failures}=p.deathSaves
    num(successes,3);num(failures,3)
    valid(successes!==3||failures!==3,'Нельзя одновременно набрать три успеха и три провала.')
    valid(!successes&&!failures||p.damage===s.hp,'Спасброски от смерти отмечаются при 0 ОЗ.')
  }
  if(Object.hasOwn(p,'exhaustion'))num(p.exhaustion,6)
  if(Object.hasOwn(p,'conditions')){
    const available=conditionIds(books)
    valid(Array.isArray(p.conditions)&&p.conditions.length<=available.length&&
      p.conditions.every(id=>available.includes(id))&&new Set(p.conditions).size===p.conditions.length,
      'Выберите состояния из справочника без повторений.')
  }
  if(Object.hasOwn(p,'wallet')){
    valid(exact(p.wallet,Object.keys(coinValues)),'В кошельке должны быть указаны все пять видов монет.')
    for(const n of Object.values(p.wallet))num(n,maxCoins)
  }
  if(Object.hasOwn(p,'sheet'))validateSheet(p.sheet,data.build.items)
  valid(Array.isArray(p.slots)&&p.slots.length===9)
  p.slots.forEach((v,i)=>num(v,s.slots[i]))
  if(Object.hasOwn(p,'hitDiceSpent')){
    valid(record(p.hitDiceSpent),'Проверьте счётчики костей хитов.')
    for(const [die,spent] of Object.entries(p.hitDiceSpent)){
      valid(Object.hasOwn(s.hitDice,die),'У героя нет такой кости хитов.')
      num(spent,s.hitDice[die])
    }
  }
  const limits=resourceList(data,s,books)
  valid(record(p.uses))
  for(const [k,v] of Object.entries(p.uses)){
    valid(Object.hasOwn(limits,k),'У этого героя нет такого ресурса.')
    num(v,limits[k].limit)
  }
  valid(Array.isArray(p.prepared)&&p.prepared.length<=data.build.spells.length&&
    p.prepared.every(id=>data.build.spells.includes(id))&&new Set(p.prepared).size===p.prepared.length,
    'Отмечать можно только заклинания из своей книги.')
}
// Only reconcile explicit structural edits. Imports always go through strict validation.
function adaptPlay(d,s,books){
  if(!d.play)return
  const p=d.play
  p.damage=Math.min(s.hp,p.damage)
  if(p.damage<s.hp)delete p.deathSaves
  p.slots=p.slots.map((v,i)=>Math.min(v,s.slots[i]))
  p.pactSpent=Math.min(p.pactSpent,s.pact.count)
  if(p.hitDiceSpent){
    for(const [die,spent] of Object.entries(p.hitDiceSpent)){
      if(Object.hasOwn(s.hitDice,die))p.hitDiceSpent[die]=Math.min(spent,s.hitDice[die])
      else delete p.hitDiceSpent[die]
    }
  }
  const caps=resourceList(d,s,books)
  p.uses=Object.fromEntries(Object.keys(caps).filter(k=>p.uses[k]).map(k=>[k,Math.min(p.uses[k],caps[k].limit)]))
  p.prepared=p.prepared.filter(k=>d.build.spells.includes(k))
}
function rest(d,s,books,long){
  const p=d.play
  p.pactSpent=0
  if(long){
    p.damage=0;p.tempHp=0;p.slots.fill(0);p.uses={}
    delete p.hitDiceSpent
    delete p.deathSaves
    if(p.exhaustion>0)p.exhaustion--
    if(d.speciesId==='human')p.heroicInspiration=true
  }else{
    for(const [key,r] of Object.entries(resourceList(d,s,books))){
      if(r.short&&p.uses[key])p.uses[key]=r.short===-1?0:Math.max(0,p.uses[key]-r.short)
    }
  }
}

export { emptyPlay,validatePlay,resourceList,rest,adaptPlay,coinValues,maxCoins,conditionIds }
