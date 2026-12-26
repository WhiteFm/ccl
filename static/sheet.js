import {gainSummary,outfit,magicBook,upgrade} from './advancement.js'
import {books,ref,rich,circle} from './knowledge.js'
import {resourceList} from './play.js'
import {btn,tools,languages,experience,notePanel,extrasView,forge,loadout,localItems,inventoryLine,casterChoice,castButtons,useButtons} from './controls.js'
import {playPanel,combatTrackers,walletControls} from './session.js'
import {icon} from './icons.js'
import {R, demo, statusNames, portraits, presets, short, esc, sign, date, names, avatar, status, title, bonusOptions, recommend, template, statsLine, notice, demoNote} from './model.js'
import {calculate} from './demo.js'
import {exportButton,importButton} from './pages.js'

const pair = (k,v) => `<div class="pair"><span>${k}</span><b>${v}</b></div>`
function vitals(s){
  return `<div class="vitals">${[['ОЗ',s.hp],['КЗ',s.ac],['Бонус',sign(s.pb)],['Скорость',s.speed+' фт.']].map(([key,v])=>`<div><small>${key}</small><strong>${v}</strong></div>`).join('')}</div>`
}
function reasons(s){
  const seen=new Set(), fact=(key,value)=>pair(rich(key,seen),rich(value,seen))
  return `<div class="reasons">
    ${fact('Очки здоровья',s.hp+' = '+s.hpReason)}
    ${fact('Класс защиты',s.ac+' = '+s.acReason)}
    ${fact('Скорость',s.speed+' = '+s.speedReason)}
    ${fact('Инициатива',sign(s.initiative)+' = '+s.initiativeReason)}
    ${pair('Пассивное Восприятие',s.passive+' = 10 '+sign(s.skills.perception))}
    ${fact('Бонус мастерства',sign(s.pb)+' · '+s.level+'-й уровень')}${s.attacks>1?fact('Атаки за действие',s.attacks):''}</div>`
}
function skills(d,s){
  const source=id=>{
    if(d.skills.includes(id))return 'Класс'
    if(R.backgrounds[d.backgroundId].skills.includes(id))return 'Предыстория'
    if(d.build?.speciesSkill===id)return 'Вид'
    const cls=Object.keys(d.build?.multiclassSkills||{}).find(k=>d.build.multiclassSkills[k].includes(id))
    return cls?R.classes[cls].name:'Черта'
  }
  return `<p>Владение · ${sign(s.pb)}</p>
    <div class="skill-table">${Object.entries(R.skills).map(([id,skill])=>pair(
      `${rich(skill.name)} <small>${rich(short[skill.ability])}</small>${id==='stealth'&&s.stealthDisadvantage?' <small class="warn">Помеха</small>':''}`,
      `${s.proficient.includes(id)?`<small>${source(id)} · ${d.build?.expertise?.includes(id)||d.build?.scholar===id?'Экспертность '+sign(2*s.pb):sign(s.pb)}</small> `:''}${sign(s.skills[id])}`
    )).join('')}</div>`
}
function ancestry(d,s){
  const sp=R.species[d.speciesId],line=sp.lineages[d.build?.lineage]
  const ids=[...sp.traitIds,...(line?.traitIds||[])].filter(k=>R.traits[k].level<=s.level)
  const forms=Object.values(sp.forms).filter(v=>v.level<=s.level)
  return `<p>${ids.map(k=>ref('traits',k)).join(', ')}</p>
    ${forms.length?`<p>При откровении выберите одну форму · ${forms.map(v=>esc(v.name)).join(', ')}</p>`:''}
    <p>Языки · ${(s.languages||['lang_common']).map(k=>ref('languages',k)).join(', ')}</p>`
}
function statsView(d,s){
  const cls=R.classes[d.classId], sp=R.species[d.speciesId], bg=R.backgrounds[d.backgroundId]
  return `<h2>${icon(47,28)} Характеристики</h2>
  <div class="scores">${Object.keys(short).map(k=>`<div><small>${rich(short[k])}</small><strong>${s.scores[k]}</strong>${sign(s.mods[k])}<small>${d.base[k]} + ${d.bonus[k]}${s.scores[k]-d.base[k]-d.bonus[k]? " "+sign(s.scores[k]-d.base[k]-d.bonus[k]):""}</small></div>`).join('')}</div>
  <details class="hint"><summary>Спасброски</summary>
  <div class="skill-table">${Object.keys(short).map(k=>pair(R.abilities[k],(s.saves[k]!==s.mods[k]?'<small>Владение '+sign(s.pb)+'</small> ':'')+sign(s.saves[k]))).join('')}</div>
  </details>
  <details class="hint"><summary>Происхождение и владения</summary>
  <p><b>${ref("classes",d.classId)}.</b> ${rich(cls.features.join(", "))}.</p>
  <p><b>${ref("species",d.speciesId)}.</b> ${rich(sp.lineages[d.build?.lineage]?.description||sp.description)} Размер — ${s.size==="small"?"маленький":s.size==="medium"?"средний":sp.size.toLowerCase()}. ${(s.darkvision??sp.darkvision)?"Тёмное зрение — "+(s.darkvision??sp.darkvision)+" фт.":""}</p>
  ${ancestry(d,s)}
  <p><b>${ref('backgrounds',d.backgroundId)}.</b> Черта «${ref('feats',bg.featId.replace(/magic_initiate_.+/,'magic_initiate'),bg.feat)}». ${rich(names(bg.skills,R.skills))}.</p>
    ${s.weapons?.length?'<p>Оружие · '+rich(s.weapons.join(', '))+'</p>':''}
    ${s.tools?.length?'<p>Инструменты · '+rich(s.tools.join(', '))+'</p>':''}
  </details>
    ${s.warnings?.length?'<p class="warn">'+esc(s.warnings.join(' '))+'</p>':''}`
}
const verbs={create:'Карточка создана',edit:'Изменения сохранены',submit:'Отправлено на проверку',withdraw:'Заявка отозвана',approve:'Карточка одобрена',return:'Возвращено на доработку'}
function journal(events){
  return `<ol class="timeline">${events.map(e=>`<li><b>${verbs[e.action]}</b><small>${esc(e.actor)} · ${date(e.createdAt)} · v${e.version}</small>${e.comment?`<p class="notes">${esc(e.comment)}</p>`:''}</li>`).join('')}</ol>`
}
// The saved sheet is a projection of the existing data and calculated stats.
// The builder keeps its own step summaries. Names and article IDs always come from CCL.
const abilityTerms={str:'strength',dex:'dexterity',con:'constitution',int:'intelligence',wis:'wisdom',cha:'charisma'}
const panel=(heading,content,cls='')=>`<section class="panel body ${cls}"><h2>${heading}</h2>${content}</section>`
const field=(label,content)=>`<div class="detail-field"><small>${label}</small><div>${content??'—'}</div></div>`
const list=rows=>rows.filter(Boolean).join(', ')||'—'
const abilityLink=key=>ref('terms',abilityTerms[key],R.abilities[key])
const sizeName=(d,s)=>({small:'Маленький',medium:'Средний'})[s.size||d.build?.size]||R.species[d.speciesId].size
const dieCounts=(d,s)=>Object.entries(s.hitDice||{['d'+R.classes[d.classId].hitDie]:1})
function unlocked(d,s){
  const b=d.build
  return Object.entries(b?.levels||{[d.classId]:s.level}).flatMap(([id,n])=>{
    const c=books.classes[id],sub=c.subclasses[b?.subclasses[id]]
    return [...c.features,...(sub?.features||[])].filter(f=>!f.option&&f.level<=n)
  })
}
function originCard(d,s,id){
  const b=d.build,sp=R.species[d.speciesId],line=sp.lineages[b?.lineage],bg=R.backgrounds[d.backgroundId]
  const levels=Object.entries(b?.levels||{[d.classId]:s.level})
  const choices=[bg.featId,b?.originFeat,...Object.values(b?.feats||{}),...(b?.fightingStyles||[])]
  const feats=choices.filter(Boolean).map(id=>ref('feats',id.replace(/magic_initiate_.+/,'magic_initiate'),
    id===bg.featId?bg.feat:R.originFeats[id]?.name||books.feats[id]?.name))
  const traitIds=traitsOf(d,s)
  const forms=Object.values(sp.forms).filter(v=>v.level<=s.level)
  const jump=(title,n)=>id?`<a href="#edit/${id}/${n}" class="field-edit" title="Изменить · ${title}">${title} ${icon(29,16)}</a>`:title
  return panel('Происхождение',
    field('Имя',esc(d.name)+(id?btn('name',icon(29,18),'','Изменить имя'):''))+
    field(jump('Класс',0),list(levels.map(([id,n])=>ref('classes',id)+(levels.length>1?' · '+n:''))))+
    (levels.some(([id])=>b?.subclasses[id])?field(jump('Подкласс',4),list(levels.map(([id])=>b.subclasses[id]?ref('subclasses',b.subclasses[id]):''))):'')+
    field(jump('Вид',1),ref('species',d.speciesId)+(line?' · '+esc(line.name):'')+' · '+sizeName(d,s))+
    field('Особенности',list(traitIds.map(k=>ref('traits',k)))+(line?.description?'<details><summary>Наследие</summary><p>'+rich(line.description)+'</p></details>':'')+
      (forms.length?'<p>Откровение · '+list(forms.map(v=>esc(v.name)))+'</p>':''))+
    field(jump('Предыстория',1),ref('backgrounds',d.backgroundId)+' · '+list(bg.skills.map(k=>ref('terms',k))))+
    field(jump('Черты',4),list(feats))+
    field('Инструменты',list((s.tools||bg.tools||[]).map(esc))+' '+tools(d,id))+
    field('Языки',languages(d,id))+
    (b?.spellAbility?field('Магия вида',abilityLink(b.spellAbility)):''))
}
function attributeCard(d,s,toGrowth,id){
  const cls=R.classes[d.classId]
  const armorLabels={light:'Лёгкие',medium:'Средние',heavy:'Тяжёлые',shield:'Щиты'}
  const armor=(s.armorProficiencies||cls.armorProficiencies).map(k=>armorLabels[k]).filter(Boolean)
  const rows=Object.keys(short).map(k=>{
    const extra=s.scores[k]-d.base[k]-d.bonus[k]
    return `<tr><th scope="row">${abilityLink(k)}</th><td>${d.base[k]}</td><td>${sign(d.bonus[k])}${extra?' '+sign(extra):''}</td><td>${s.scores[k]} (${sign(s.mods[k])})</td></tr>`
  }).join('')
  return panel(icon(47,28)+' Характеристики',`
    <div class="sheet-split">${field('Уровень персонажа',s.level+(id&&s.level>1?` <a class="field-edit lv-step" aria-label="Убрать последний уровень" href="#edit/${id}/4/lower">−</a>`:'')+(id&&s.level<20?` <a class="field-edit lv-step" aria-label="Добавить уровень" href="#edit/${id}/4/raise">+</a>`:''))}${field(ref('terms','proficiency_bonus'),sign(s.pb))}</div>
    <table class="score-breakdown"><thead><tr><th>Название</th><th>База</th><th>Бонус</th><th>Итог (мод.)</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sheet-split stat-extra">${field(ref('terms','hit_points','Максимум ОЗ'),s.hp)}${field(ref('terms','hit_dice','Кости хитов'),list(dieCounts(d,s).map(([k,n])=>n+'к'+k.slice(1))))}</div>
    <div class="sheet-split">${field('Доспехи',list(armor))}${field('Оружие',list((s.weapons||cls.weapons).map(esc)))}</div>
    <details><summary>Как получились значения</summary>${reasons(s)}</details>
    ${s.warnings?.length?'<p class="warn">'+esc(s.warnings.join(' '))+'</p>':''}
    <div class="actions">${toGrowth}${id?`<a class="back" href="#edit/${id}/2">Править значения</a>`:''}</div>
    ${d.build?'<details><summary>Развитие по классам</summary>'+gainSummary(d)+'</details>':''}`)
}
// Placement in the right column only. These references never grant a feature
// or set its effects, cost or uses. Unlisted entries stay in the general list.
const resourceArticles={
  'barbarian.rage_uses':'cf_cls_barbarian_01_01','bard.inspiration':'cf_cls_bard_01_01',
  'fighter.second_wind':'cf_cls_fighter_01_02','fighter.action_surge':'cf_cls_fighter_02_01',
  'fighter.indomitable':'cf_cls_fighter_09_01','cleric.channel':'cf_cls_cleric_02_01',
  'paladin.channel':'cf_cls_paladin_03_01','paladin.lay_hands':'cf_cls_paladin_01_01',
  'monk.focus_points':'cf_cls_monk_02_01','druid.wild_shape':'cf_cls_druid_02_01',
  'ranger.hunters_mark':'cf_cls_ranger_01_01','sorcerer.sorcery_points':'cf_cls_sorcerer_02_01'
}
const activeLinks=new Set([
  'cf_cls_bard_01_02','cf_cls_barbarian_02_02','cf_cls_fighter_02_02',
  'cf_cls_wizard_01_02','cf_cls_wizard_01_04','cf_cls_wizard_01_05','cf_cls_druid_01_03',
  'cf_cls_cleric_01_02','cf_cls_cleric_02_02','cf_cls_cleric_02_03','cf_cls_warlock_01_02',
  'cf_cls_monk_02_02','cf_cls_monk_02_03','cf_cls_monk_02_04','cf_cls_paladin_01_02',
  'cf_cls_rogue_01_02','cf_cls_rogue_02_01','cf_cls_ranger_01_02','cf_cls_sorcerer_01_01','cf_cls_sorcerer_01_02',
  'species_aasimar_02','species_aasimar_03','species_aasimar_04','species_halfling_04','species_orc_01',
  'species_dragonborn_02','species_dragonborn_03','species_dwarf_03','species_tiefling_01',
  'species_goliath_01','species_goliath_02','species_goliath_03','species_goliath_04',
  'species_goliath_05','species_goliath_06','species_goliath_07'
])
const passiveLinks=new Set([
  'cf_cls_bard_02_02','cf_cls_barbarian_01_03','cf_cls_barbarian_02_01',
  'cf_cls_wizard_01_03','cf_cls_druid_01_01','cf_cls_monk_01_01','cf_cls_monk_01_02',
  'cf_cls_rogue_01_03','species_halfling_01','species_halfling_02','species_halfling_03',
  'species_gnome_01','species_elf_01','species_elf_02','species_elf_03','species_aasimar_01',
  'species_orc_02','species_dwarf_01','species_dwarf_02','species_human_01','species_goliath_08'
])
const choiceLinks=new Set([
  'cf_cls_wizard_01_01','cf_cls_cleric_01_01','cf_cls_druid_01_02','cf_cls_rogue_01_01',
  'cf_cls_wizard_02_01','cf_cls_bard_02_01','species_human_02','species_human_03','species_dragonborn_01'
])
const traitsOf=(d,s)=>{
  const sp=R.species[d.speciesId],line=sp.lineages[d.build?.lineage]
  return sp.traitIds.concat(line?.traitIds||[]).filter(k=>R.traits[k].level<=s.level)
}
function featureCard(d,s,withChoices,edit){
  const b=d.build,used=d.play?.uses||{},features=unlocked(d,s)
  const active=[],passive=[],choices=[],other=[],counters=new Set()
  const source=(link,name)=>'<span class="feature-origin" title="'+esc(name)+'">'+link+' <small>· '+esc(name)+'</small></span>'
  for(const [id,r] of Object.entries(resourceList(d,s,books))){
    const match=features.find(f=>f.id===resourceArticles[id])
    if(match)counters.add(match.id)
    const title=match?ref('features',match.id):esc(r.name)
    active.push(pair(match&&match.name!==r.name?source(title,r.name):title,(r.limit-(used[id]||0))+' / '+r.limit+(edit?useButtons(id,used[id]||0,r.limit,r.name):'')))
  }
  function place(id,link,choice=false){
    if(activeLinks.has(id))active.push(link)
    else if(passiveLinks.has(id))passive.push(link)
    else if(choice||choiceLinks.has(id))choices.push(link)
    else other.push(link)
  }
  for(const id of traitsOf(d,s)){
    if(activeLinks.has(id)||passiveLinks.has(id)||choiceLinks.has(id))
      place(id,source(ref('traits',id),R.species[d.speciesId].name))
  }
  for(const f of features){
    if(counters.has(f.id))continue
    place(f.id,source(ref('features',f.id),R.classes[books.features[f.id].cls].name),f.kind==='feat_choice')
  }
  for(const id of [...(b.metamagic||[]),...(b.maneuvers||[])])active.push(ref('features',id))
  if(s.attacks>1)passive.push('Атак за действие · '+s.attacks)
  if(s.darkvision)passive.push(ref('terms','darkvision')+' · '+s.darkvision+' фт.')
  for(const k of b.expertise||[])passive.push('Экспертность · '+ref('terms',k))
  if(b.scholar)passive.push('Эрудиция · '+ref('terms',b.scholar))
  if(d.skills.length)choices.push('Владение навыками · '+list(d.skills.map(id=>ref('terms',id))))
  choices.push('Начальная защита · '+ref('armor',d.armorId))
  const group=rows=>rows.length?rows.map(t=>'<div class="feature-row">'+t+'</div>').join(''):'<small>Нет отмеченных умений</small>'
  return panel('Активные умения',group(active)+
    '<h3>Пассивные умения</h3>'+group(passive)+
    (withChoices?'<details><summary>Единоразовые умения</summary>'+group(choices)+'</details>':'')+
    (other.length?'<details><summary>Прочие умения класса</summary>'+group(other)+'</details>':''))
}
function byAbility(d,s,id){
  const bg=R.backgrounds[d.backgroundId]
  const rows=Object.keys(short).map(k=>{
    const save=s.saves[k]!==s.mods[k]
    const abilities=Object.entries(R.skills).filter(([,v])=>v.ability===k).sort(([,a],[,b])=>a.name.localeCompare(b.name,'ru'))
    return `<div class="ability-group"><h3>${abilityLink(k)} <small>${s.scores[k]} · ${sign(s.mods[k])}</small></h3>
      ${pair(ref('terms','saving_throw','Спасбросок'),(save?'<small>Владение</small> ':'')+sign(s.saves[k]))}
      ${abilities.map(([id,v])=>{
        const extra=Object.keys(d.build?.multiclassSkills||{}).find(c=>d.build.multiclassSkills[c].includes(id))
        const source=d.skills.includes(id)?'Класс':bg.skills.includes(id)?'Предыстория':d.build?.speciesSkill===id?'Вид':extra?R.classes[extra].name:'Черта'
        const expert=d.build?.expertise?.includes(id)||d.build?.scholar===id
        const tag=s.proficient.includes(id)?'<small>'+source+' · '+(expert?'Экспертность '+sign(2*s.pb):sign(s.pb))+'</small> ':''
        return pair(ref('terms',id,v.name)+(id==='stealth'&&s.stealthDisadvantage?' <small class="warn">Помеха</small>':''),tag+sign(s.skills[id]))
      }).join('')}</div>`
  }).join('')
  return panel('Характеристики',(id?`<a class="back" href="#edit/${id}/3">Выбрать навыки</a>`:'')+rows)
}
const playControls=(d,s,canEdit,open,label)=>`<details class="sheet-play" ${open?'open':''}><summary>${icon(52)} ${label}</summary><div>${playPanel(d,s,!canEdit)}</div></details>`
function combat(d,s,canEdit,open){
  const p=d.play||{},sp=R.species[d.speciesId],line=sp.lineages[d.build?.lineage]
  const sources=[...new Set([...(sp.resistances||[]),line?.resistance].filter(Boolean))]
  const hp=s.hp-(p.damage||0)
  return panel('Боевые параметры',`
    <div class="sheet-split">${field(ref('terms','armor_class'),s.ac)}${field(ref('terms','stealth','Помеха скрытности'),s.stealthDisadvantage?'Да':'Нет')}</div>
    <h3>${ref('terms','hit_points','Здоровье')}</h3>
    ${pair('Текущие / максимум',hp+' / '+s.hp+(canEdit?btn('hpMinus','−','','Уменьшить ОЗ')+btn('hpPlus','+','','Увеличить ОЗ'):''))}${pair('Временные ОЗ',p.tempHp||0)}
    ${pair(ref('terms','hit_dice'),list(dieCounts(d,s).map(([k,n])=>(n-(p.hitDiceSpent?.[k]||0))+' / '+n+' к'+k.slice(1))))}
    ${pair(ref('terms','proficiency_bonus'),sign(s.pb))}${pair(ref('terms','initiative'),sign(s.initiative))}
    ${pair(ref('terms','passive_perception'),s.passive)}
    ${playControls(d,s,canEdit,open,'Игра · показатели и ресурсы')}
    ${combatTrackers(d,s,!canEdit)}
    <div class="sheet-split">${field(ref('terms','speed','Скорость'),s.speed+' фт.')}${field(ref('terms','play.vision','Чувства'),s.darkvision?'Тёмное зрение · '+s.darkvision+' фт.':'—')}</div>
    ${field(ref('terms','resistance','Сопротивления вида'),list(sources.map(t=>ref('terms',t+'_damage'))))}
    ${extrasView(d,canEdit)}`)
}
function gear(d,s,toPack='',canEdit=false,id){
  const protection=d.build?.wornArmorId||d.armorId
  const armor=R.armor[protection]
  const groups={storage:[],ammo:[],potions:[],tools:[],weapons:[]}
  for(const entry of d.build?.items||[]){
    const v=books.items[entry.id]
    const group=v.category==='Боеприпасы'||books.items[v.baseId]?.category==='Боеприпасы'?'ammo':v.section==='Зелья'?'potions':
      v.section==='Оружие'||v.shieldBonus||entry.id==='shield'||v.baseId==='shield'?'weapons':
      v.section==='Снаряжение'||v.section==='Инструменты'?'tools':'storage'
    groups[group].push(entry)
  }
  const lines=key=>groups[key].map(({id,qty,attuned})=>inventoryLine(id,qty,attuned,canEdit)).join('')
  const group=(key,label)=>groups[key].length?`<div><h3>${label}</h3>${lines(key)}</div>`:''
  const consumables=group('ammo','Боеприпасы')+group('potions','Сумка зелий')
  const gearLine=outfit(d,`<details><summary>КЗ · ${s.ac} &nbsp; Скорость · ${s.speed} фт.</summary><p>${ref('armor',protection)} · ${rich(armor.description)}</p>
    ${pair('Класс защиты',s.ac+' = '+s.acReason)}${pair('Скорость',s.speedReason)}</details>`,canEdit)
  return `<div class="record-grid equipment-grid"><section class="panel body">
    ${gearLine}${canEdit&&id?`<a class="back" href="#edit/${id}/5/gear">Изменить защиту</a>`:''}${id||d.play?.sheet?loadout(d,canEdit):''}<h3>Оружие и щиты</h3>${armor.shield?'<p>Щит учтён в защите.</p>':''}
    ${groups.weapons.length?lines('weapons'):armor.shield?'':'<small>Нет оружия и щитов</small>'}
    </section>
    ${panel('Инвентарь · '+((d.build?.items?.length||0)+(d.play?.sheet?.items?.length||0)),`
      <div class="sheet-split">${field('Размер',sizeName(d,s))}${field('Известный вес / предел',s.weight==null?'—':s.weight+' / '+s.capacity+' фнт.')}</div>
      <div class="actions">${toPack}${canEdit?btn('items','+ Добавить предметы'):''}</div>
      ${group('storage',icon(72)+' Хранилище')}
      ${consumables?'<div class="sheet-split">'+consumables+'</div>':''}
      ${group('tools','Снаряжение и инструменты')}${localItems(d,canEdit)}
      <p>Настройка · ${s.attuned||0} из 3</p>
      ${walletControls(d,s,!canEdit)}<details><summary>Стартовые средства · ${s.gold} зм</summary>
        <p>${s.goldReason}</p><small>Из золота вычитается только стартовая защита.</small></details>
      <details><summary>Вес и эффекты</summary>
        ${s.capacity?pair('Тянуть, поднимать или толкать',2*s.capacity+' фнт.'):''}
        <small>Суммируется известная масса вещей с надетой защитой. Магические эффекты учитываются вручную.</small></details>
      ${playControls(d,s,canEdit,false,'Отдых · короткий и долгий')}`)}
    </div>`
}
function spellPanels(d,s,toPack,canEdit){
  const casting=Object.entries(s.spellcasting||{}),known=d.build?.spells||[],p=d.play||{}
  const sorcery=resourceList(d,s,books)['sorcerer.sorcery_points']
  const prep=p.prepared||[],granted=s.grantedSpells||[]
  const spells=(ids,actions=false)=>ids.map(id=>pair(ref('spells',id),circle(books.spells[id].level)+(actions&&canEdit?btn('prepare',prep.includes(id)?'Снять':'Подготовить',id,(prep.includes(id)?'Снять · ':'Подготовить · ')+books.spells[id].name):''))).join('')||'<small>Список пуст</small>'
  const count=ids=>ids.filter(id=>!books.spells[id].level).length
  const classes=casting.map(([id,c])=>`<h3>${ref('classes',id)} · ${abilityLink(c.ability)}</h3>
    ${pair('Модификатор',sign(s.mods[c.ability]))}${pair('Сложность',c.dc)}${pair('Бонус атаки',sign(c.attack))}
    ${pair('Заговоры / подготовка',c.cantrips+' / '+c.prepared)}`).join('')
  const slots=(s.slots||[]).map((max,i)=>max?pair(circle(i+1),(max-(p.slots?.[i]||0))+' / '+max+(canEdit?castButtons(i,p.slots?.[i]||0,max):'')):'').join('')
  return `<div class="record-grid spell-grid">
    ${panel('Характеристики заклинателя',`
      ${classes||'<small>Нет классовой магии</small>'}${casterChoice(s)}
      ${pair('Известно заговоров',count(known))}${pair('Подготовлено заклинаний',prep.length-count(prep))}
      <h3>Ячейки заклинаний</h3>${slots||'<small>Обычных ячеек нет</small>'}
      ${s.pact?.count?pair('Договор · '+circle(s.pact.level),(s.pact.count-(p.pactSpent||0))+' / '+s.pact.count+(canEdit?castButtons('pact',p.pactSpent||0,s.pact.count):'')):''}
      ${sorcery?pair('Очки чародейства',sorcery.limit-(p.uses?.['sorcerer.sorcery_points']||0)+(canEdit?useButtons('sorcerer.sorcery_points',p.uses?.['sorcerer.sorcery_points']||0,sorcery.limit,'Очки чародейства'):'')):''}
      ${playControls(d,s,canEdit,false,'Ячейки и подготовка')}`)}
    ${panel(icon(94)+' Подготовленные',`${spells(prep)}
      ${granted.length?'<h3>От вида, класса и подкласса</h3>'+spells(granted):''}
      <h3>${icon(89)} Заклинания в книге</h3><div class="actions">${toPack}${canEdit?btn('spells','+ Добавить заклинания'):''}</div>
      ${d.build?.terrain||d.build?.starMap?'<details><summary>Особые условия</summary>'+magicBook(d,s)+'</details>':''}
      ${spells(known,true)}
      <details><summary>Ограничения</summary><small>Проверяются класс, круг и число отметок. Особые списки и замены сверяйте с мастером.</small></details>`)}
  </div>`
}
function sheet({card:c,events},user,tab){
  const d=c.data,owner=demo||user?.id===c.ownerId
  // Older saves lack derived spell slots and class resources. Preview on a copy only.
  const view=d.build?d:upgrade(structuredClone(d))
  const s=d.build?c.stats:{...calculate(view,R),...c.stats}
  const sent=c.status==='submitted',canSubmit=['draft','returned'].includes(c.status)
  const canEdit=owner&&!sent
  const editId=canEdit?c.id:null
  const back=owner?'mine':'queue'
  const edit=`<a class="btn secondary" href="#edit/${c.id}">${icon(29)} Изменить</a>`
  const toGrowth=canEdit?`<a class="btn primary" href="#edit/${c.id}/4">${icon(s.level<20?56:55)} ${s.level<20?'Повысить уровень':'Развитие'}</a>`:''
  const toPack=(view,id,label)=>canEdit?`<a class="btn secondary" href="#edit/${c.id}/5/${view}">${icon(id)} ${label}</a>`:''
  const tabs=[[0,46,'Основные данные'],[2,48,'Навыки'],[3,71,'Снаряжение'],[4,89,'Книга заклинаний'],[6,16,'Настройки']]
  const active=tab===1?2:tab
  const xp=d.play?.xp||0,next=books.classes.advancement[s.level]?.xp
  const management=()=>`<div class="record-grid settings-grid">
    ${panel('Мастерская',`${forge(view,canEdit)}<h3>Оформление и снаряжение</h3><ccl-theme></ccl-theme><ccl-layout></ccl-layout>
      <small>Для всех персонажей в этом браузере.</small><ccl-symbols></ccl-symbols>`)}
    ${panel('Сохранения',`${pair('Владелец',esc(c.owner))}${pair('Версия',c.version)}${pair('Обновлено',date(c.updatedAt))}
      ${owner?`<p>Импорт JSON создаёт новый черновик без статуса проверки.</p>
      <div class="actions"><a class="btn secondary" href="#mine">${icon(8)} Мои персонажи</a>${exportButton}${importButton}</div>`:'<p>Только владелец может изменять карточку и скачивать её в JSON.</p>'}`)}
  </div>`
  const views={
    0:()=>`<div class="record-grid overview-grid origin-grid">${originCard(d,s,editId)}${attributeCard(d,s,toGrowth,editId)}${featureCard(view,s,true,canEdit)}</div>`,
    2:()=>`<div class="record-grid overview-grid">${combat(d,s,canEdit,tab===1)}${byAbility(d,s,editId)}${featureCard(view,s,false,canEdit)}</div>`,
    3:()=>gear(d,s,toPack("items",72,"Изменить рюкзак"),canEdit,c.id),
    4:()=>spellPanels(view,s,toPack("spells",89,"Изменить книгу"),canEdit),
    6:management
  }
  return `<div class="wrap page sheet-record">
    <a class="back" href="#${back}">${icon('back',20)} ${owner?'Мои персонажи':'Модерация'}</a>
    <div class="profile-header">
      ${owner?`<ccl-portrait data-owner="${demo?0:c.ownerId}" data-card="${esc(String(c.id))}">${avatar(d.name)}</ccl-portrait>`:avatar(d.name)}
      <div class="identity"><div class="actions tight">${status(c.status)} <small>${s.level}-й уровень${demo?' · В этом браузере':owner?'':' · '+esc(c.owner)}</small></div>
      <h1>${esc(d.name)}</h1>${active===0?'':`<p>${title(d)} · ${R.backgrounds[d.backgroundId].name}</p>`}
      <div class="record-xp">${icon(54)} Опыт · ${xp}${next?' / '+next:''}
      ${next?`<progress aria-label="Опыт до следующего уровня" max="${next}" value="${Math.min(next,xp)}"></progress>`:''}${canEdit?experience():''}</div></div>
      <div class="actions"><button type="button" class="secondary" data-act="tab" data-index="1">${icon(52)} Игра</button>
      ${owner?`${canEdit?edit:''}${exportButton}
        ${demo?'':sent?'<button class="secondary" data-act="withdraw">'+icon(127)+' Отозвать заявку</button>':canSubmit?'<button class="primary" data-act="submit">'+icon(126)+' На проверку</button>':''}`:''}
      </div>
    </div>
    ${events[0]?.comment?notice('Комментарий модератора · '+esc(events[0].comment)):''}
    ${!owner&&sent?`<div class="panel review"><h3>Решение</h3>
      <label>Комментарий<textarea id="comment" maxlength="1500" rows="3" placeholder="Обязателен при возврате">${esc(c.review||'')}</textarea></label>
      <div class="actions"><button class="primary" data-act="approve">${icon(129)} Одобрить</button>
      <button class="secondary" data-act="return">${icon(130)} На доработку</button></div></div>`:''}
    <div class="tabs">${tabs.map(([i,id,t])=>`<button data-act="tab" data-index="${i}" aria-label="${t}" aria-pressed="${i===active}">${icon(id)} <span>${t}</span></button>`).join('')}</div>
    ${views[active]()}
    <details class="record-log"><summary>${icon('clock',18)} Журнал · ${events.length}</summary>${journal(events)}</details>
    ${active===6?'':`<ccl-inspector>
      ${notePanel(d,canEdit)}
      <div class="panel"><h3>Описание</h3><div class="inspection" aria-live="polite">Выберите название на листе.</div></div>
    </ccl-inspector>`}
  </div>`
}
export { sheet, vitals, reasons, skills, statsView, gear }
