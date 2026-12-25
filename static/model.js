import {icon} from './icons.js'

let R
const initRules = rules => {R = rules}
const demo = document.documentElement.dataset.mode === 'demo'
const statusNames = {draft:'Черновик',submitted:'На проверке',approved:'Одобрено',returned:'На доработке'}
const portraits = ['warden','mage','ranger','rogue','cleric','bard']
const presets = [
  ['Бран Камнерук','fighter','dwarf','soldier','chain_shield',['perception','survival']],
  ['Лира Звёздная','wizard','halfling','sage','none',['investigation','religion']],
  ['Карг Северный','ranger','orc','criminal','studded',['perception','survival','nature']],
  ['Шара Буря','barbarian','orc','soldier','none',['perception','survival']],
  ['Дара Светлая','paladin','dwarf','acolyte','chain_shield',['athletics','persuasion']],
  ['Финн Лис','bard','halfling','criminal','leather',['performance','persuasion','deception']]
]
const short = {str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ',int:'ИНТ',wis:'МДР',cha:'ХАР'}
const esc = value => String(value).replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]))
const sign = n => n >= 0 ? '+'+n : '−'+Math.abs(n)
const date = value => new Date(value).toLocaleString('ru-RU',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const names = (keys,dict) => keys.map(k=>dict[k].name||dict[k]).join(', ')
const avatar = key => `<span class="portrait ${key}" aria-hidden="true"></span>`
const status = s => `<span class="status ${s}">${statusNames[s]}</span>`
const title = d => `${R.classes[d.classId].name} · ${R.species[d.speciesId].name}`
const allAbilities = fn => Object.fromEntries(Object.keys(short).map(k=>[k,fn(k)]))
function bonusOptions(d) {
  const trio = R.backgrounds[d.backgroundId].abilities.slice().sort((a,b)=>d.base[b]-d.base[a])
  const options=[]
  for (const main of trio) for (const second of trio) if(main!==second){
    options.push(allAbilities(k => k===main ? 2 : k===second ? 1 : 0))
  }
  options.push(allAbilities(k => trio.includes(k) ? 1 : 0))
  return options
}
function recommend(d,resetBase=true){
  const cls = R.classes[d.classId]
  if(resetBase) {
    d.base={...cls.recommended}
    d.armorId=presets.find(p=>p[1]===d.classId)?.[4] || 'none'
  }
  d.bonus=bonusOptions(d)[0]
  const trained=R.backgrounds[d.backgroundId].skills
  const pool=[...(resetBase ? [] : d.skills),...(presets.find(p=>p[1]===d.classId)?.[5]||[]), ...cls.skills]
  d.skills=[...new Set(pool)].filter(s=>!trained.includes(s)&&cls.skills.includes(s)).slice(0,cls.skillCount)
}
function template(i){
  const [name,classId,speciesId,backgroundId,armorId,skills]=presets[i]
  const d={name,classId,speciesId,backgroundId,armorId,skills:[...skills],portrait:portraits[i],notes:'',base:{...R.classes[classId].recommended}}
  d.bonus=bonusOptions(d)[0]
  return d
}
const sourceLink = page => `<a class="source" href="${R.source.url}" target="_blank" rel="noopener">SRD 5.2.1, с. ${page} ↗</a>`
function statsLine(s){
  return `<div class="stats-line"><span>${icon('heart',17)} ${s.hp} ОЗ</span><span>${icon('shield',17)} ${s.ac} КЗ</span></div>`
}
const notice = message => `<div class="notice">${icon('disk',19)}<span>${message}</span></div>`
const demoNote = 'Демо · Черновики хранятся только в этом браузере. Вход и проверка модератором доступны на сервере Flask.'

export { R, initRules, demo, statusNames, portraits, presets, short, esc, sign, date, names, avatar, status, title, bonusOptions, recommend, template, sourceLink, statsLine, notice, demoNote }
