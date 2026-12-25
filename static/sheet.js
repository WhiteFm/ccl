import {gainSummary,outfit,pack,magicBook} from './advancement.js'
import {ref,rich} from './knowledge.js'
import {playPanel} from './session.js'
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
  return `<h2>Навыки</h2><p>К модификатору характеристики добавляется ${sign(s.pb)} за владение. Источник владения указан в строке.</p>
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
  return `<h2>Характеристики</h2>
  <p>Сверху вниз — итог, модификатор и слагаемые с учётом развития.</p>
  <div class="scores">${Object.keys(short).map(k=>`<div><small>${rich(short[k])}</small><strong>${s.scores[k]}</strong>${sign(s.mods[k])}<small>${d.base[k]} + ${d.bonus[k]}${s.scores[k]-d.base[k]-d.bonus[k]? " "+sign(s.scores[k]-d.base[k]-d.bonus[k]):""}</small></div>`).join('')}</div>
  <h3>Как получились значения</h3>${reasons(s)}
  <h3>Спасброски</h3>
  <div class="skill-table">${Object.keys(short).map(k=>pair(R.abilities[k],(s.saves[k]!==s.mods[k]?'<small>Владение '+sign(s.pb)+'</small> ':'')+sign(s.saves[k]))).join('')}</div>
  <h3>Происхождение</h3>
  <p><b>${ref("classes",d.classId)}.</b> ${rich(cls.features.join(", "))}.</p>
  <p><b>${ref("species",d.speciesId)}.</b> ${rich(sp.lineages[d.build?.lineage]?.description||sp.description)} Размер — ${s.size==="small"?"маленький":s.size==="medium"?"средний":sp.size.toLowerCase()}. ${(s.darkvision??sp.darkvision)?"Тёмное зрение — "+(s.darkvision??sp.darkvision)+" фт.":""}</p>
  ${ancestry(d,s)}
  <p><b>${ref('backgrounds',d.backgroundId)}.</b> Черта «${ref('feats',bg.featId.replace(/magic_initiate_.+/,'magic_initiate'),bg.feat)}». ${rich(names(bg.skills,R.skills))}.</p>
    ${s.weapons?.length?'<p>Оружие · '+rich(s.weapons.join(', '))+'</p>':''}
    ${s.tools?.length?'<p>Инструменты · '+rich(s.tools.join(', '))+'</p>':''}
    ${s.warnings?.length?'<p class="warn">'+esc(s.warnings.join(' '))+'</p>':''}`
}
function gear(d,s){
  const fact=pair
  const item=R.armor[d.build?.wornArmorId||d.armorId]
  return `<h2>Снаряжение</h2>${outfit(d,`<h3>${item.name}</h3><p>${rich(item.description)}</p>
    ${fact('Класс защиты',s.ac+' = '+s.acReason)}${pair('Скорость',s.speedReason)}
    ${pair('Остаток золота',s.gold+' зм = '+s.goldReason)}
    <p>Выбран денежный старт. Учтена покупка защиты. Прочие приобретения не списываются автоматически.</p>`)}${d.build?pack(d,s):""}`
}
const verbs={create:'Карточка создана',edit:'Изменения сохранены',submit:'Отправлено на проверку',withdraw:'Заявка отозвана',approve:'Карточка одобрена',return:'Возвращено на доработку'}
function journal(events){
  return `<h3>${icon('clock',18)} Журнал</h3><ol class="timeline">${events.map(e=>`<li><b>${verbs[e.action]}</b><small>${esc(e.actor)} · ${date(e.createdAt)} · v${e.version}</small>${e.comment?`<p class="notes">${esc(e.comment)}</p>`:''}</li>`).join('')}</ol>`
}
function sheet({card:c,events},user,tab){
  const d=c.data, s=c.stats, owner=demo||user?.id===c.ownerId
  const sent=c.status==='submitted', canSubmit=['draft','returned'].includes(c.status)
  const tabs=['Основные данные','Игра','Навыки','Снаряжение','Книга заклинаний','Развитие','Настройки']
  const back=owner?'mine':'queue'
  const edit=`<a class="btn secondary" href="#edit/${c.id}">${icon('feather',18)} Изменить</a>`
  const canEdit=owner&&!sent
  const toGrowth=canEdit?`<a class="btn primary" href="#edit/${c.id}/4">Развитие${s.level<20?' и повышение уровня':''}</a>`:''
  const toPack=canEdit?`<a class="btn secondary" href="#edit/${c.id}/5">Управлять рюкзаком и магией</a>`:''
  const management=`<h2>Настройки</h2><ccl-theme></ccl-theme><small>Стиль сохраняется для этого браузера и доступен на всех страницах.</small>${pair('Владелец',esc(c.owner))}${pair('Версия',c.version)}${pair('Обновлено',date(c.updatedAt))}
    ${owner?`<p>JSON сохраняет исходные параметры и заметки без статуса проверки. Импорт создаст новый черновик.</p>
    <div class="actions">${importButton}</div>`:'<p>Только владелец может изменять карточку и скачивать её в JSON.</p>'}`
  return `<div class="wrap page">
    <a class="back" href="#${back}">${icon('back',17)} ${owner?'Мои персонажи':'Модерация'}</a>
    <div class="profile-header">
      ${avatar(d.name)}
      <div class="identity"><div class="actions tight">${status(c.status)} <small>${s.level}-й уровень · ${esc(c.owner)}</small></div>
      <h1>${esc(d.name)}</h1><p>${title(d)} · ${R.backgrounds[d.backgroundId].name}</p></div>
      <div class="actions">${owner?`${!sent?edit:''}${exportButton}
        ${demo?'':sent?'<button class="secondary" data-act="withdraw">Отозвать заявку</button>':canSubmit?'<button class="primary" data-act="submit">На проверку</button>':''}`:''}
      </div>
    </div>
    ${demo?notice(demoNote):''}
    ${events[0]?.comment?notice('Комментарий модератора · '+esc(events[0].comment)):''}
    <div class="columns sheet">
      <div>
        <div class="tabs">${tabs.map((t,i)=>`<button data-act="tab" data-index="${i}" aria-pressed="${i===tab}">${t}</button>`).join('')}</div>
        <section class="panel body">${[()=>statsView(d,s)+toGrowth,()=>playPanel(d,s,!canEdit),()=>skills(d,s),()=>gear(d,s)+toPack,()=>'<h2>Книга заклинаний</h2>'+magicBook(d,s)+toPack,()=>toGrowth+(gainSummary(d)||'<p>Выберите развитие для перехода в новый формат.</p>'),()=>management][tab]()}</section>
      </div>
      <aside>
        ${!owner&&sent?`<div class="panel review"><h3>Решение</h3>
          <label>Комментарий<textarea id="comment" maxlength="1500" rows="3" placeholder="Обязателен при возврате">${esc(c.review||'')}</textarea></label>
          <div class="actions"><button class="primary" data-act="approve">Одобрить</button>
          <button class="secondary" data-act="return">На доработку</button></div></div>`:''}
        <div class="panel">${vitals({...s,hp:s.hp-(d.play?.damage||0)})}<p>Максимум ОЗ · ${s.hp} · Опыт · ${d.play?.xp||0}</p><h3>Заметки</h3><p class="notes">${esc(d.notes)||'Заметок пока нет.'}</p></div>
        <div class="panel">${journal(events)}</div>
      </aside>
    </div></div>`
}

export { sheet, vitals, reasons, skills, statsView, gear }
