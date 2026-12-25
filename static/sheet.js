import {icon} from './icons.js'
import {R, demo, statusNames, portraits, presets, short, esc, sign, date, names, avatar, status, title, bonusOptions, recommend, template, sourceLink, statsLine, notice, demoNote} from './model.js'
import {calculate} from './demo.js'
import {exportButton,importButton} from './pages.js'

const pair = (k,v) => `<div class="pair"><span>${k}</span><b>${v}</b></div>`
function vitals(s){
  return `<div class="vitals">${[['ОЗ',s.hp],['КЗ',s.ac],['Бонус',sign(s.pb)],['Скорость',s.speed+' фт.']].map(([key,v])=>`<div><small>${key}</small><strong>${v}</strong></div>`).join('')}</div>`
}
function reasons(s){
  return `<div class="reasons">
    ${pair('Очки здоровья',s.hp+' = '+s.hpReason)}
    ${pair('Класс защиты',s.ac+' = '+s.acReason)}
    ${pair('Скорость',s.speed+' = '+s.speedReason)}
    ${pair('Инициатива',sign(s.initiative)+' = '+s.initiativeReason)}
    ${pair('Пассивное Восприятие',s.passive+' = 10 '+sign(s.skills.perception))}
    ${pair('Бонус мастерства','+2 · 1-й уровень')}</div>`
}
function skills(d,s){
  return `<h2>Навыки</h2><p>К модификатору характеристики добавляется +2 за владение. Источник владения указан в строке.</p>
    <div class="skill-table">${Object.entries(R.skills).map(([id,skill])=>pair(
      `${skill.name} <small>${short[skill.ability]}</small>${id==='stealth'&&s.stealthDisadvantage?' <small class="warn">Помеха</small>':''}`,
      `${s.proficient.includes(id)?`<small>${d.skills.includes(id)?'Класс':'Предыстория'} +2</small> `:''}${sign(s.skills[id])}`
    )).join('')}</div>`
}
function statsView(d,s){
  const cls=R.classes[d.classId], sp=R.species[d.speciesId], bg=R.backgrounds[d.backgroundId]
  return `<h2>Характеристики</h2>
  <p>Сверху вниз — итог, модификатор, база и бонус предыстории.</p>
  <div class="scores">${Object.keys(short).map(k=>`<div><small>${short[k]}</small><strong>${s.scores[k]}</strong>${sign(s.mods[k])}<small>${d.base[k]} + ${d.bonus[k]}</small></div>`).join('')}</div>
  <h3>Как получились значения</h3>${reasons(s)}
  <h3>Спасброски</h3>
  <div class="skill-table">${Object.keys(short).map(k=>pair(R.abilities[k],(cls.saves.includes(k)?'<small>Класс +2</small> ':'')+sign(s.saves[k]))).join('')}</div>
  <h3>Происхождение</h3>
  <p><b>${cls.name}.</b> ${cls.features.join(', ')}. ${sourceLink(cls.page)}</p>
  <p><b>${sp.name}.</b> ${sp.features.join(', ')}. Размер — ${sp.size.toLowerCase()}.${sp.darkvision?` Тёмное зрение — ${sp.darkvision} фт.`:''} ${sourceLink(sp.page)}</p>
  <p><b>${bg.name}.</b> Черта «${bg.feat}». ${names(bg.skills,R.skills)}. ${sourceLink(bg.page)}</p>`
}
function gear(d,s){
  const item=R.armor[d.armorId]
  return `<h2>Снаряжение</h2><h3>${item.name}</h3><p>${item.description} ${sourceLink(item.page)}</p>
    ${pair('Класс защиты',s.ac+' = '+s.acReason)}${pair('Скорость',s.speedReason)}
    ${pair('Остаток золота',s.gold+' зм = '+s.goldReason)}
    <p>Выбран денежный старт. Учтена покупка защиты. Оружие и остальные покупки пока не входят в расчёт.</p>`
}
function magic(d){
  const cls=R.classes[d.classId], bg=R.backgrounds[d.backgroundId]
  const sources=cls.features.filter(f=>f.includes('заклинаний')||f.includes('магия'))
  if(bg.feat.includes('магию'))sources.push(bg.feat)
  return `<h2>Книга заклинаний</h2><p>${sources.length?'Источники магии — '+sources.join(', ')+'.':'У выбранных класса и предыстории нет заклинаний первого уровня.'}</p>
  <p>Выбор заклинаний и учёт ячеек в этой версии ещё недоступны. Список можно записать в заметках персонажа.</p>`
}
const verbs={create:'Карточка создана',edit:'Изменения сохранены',submit:'Отправлено на проверку',withdraw:'Заявка отозвана',approve:'Карточка одобрена',return:'Возвращено на доработку'}
function journal(events){
  return `<h3>${icon('clock',18)} Журнал</h3><ol class="timeline">${events.map(e=>`<li><b>${verbs[e.action]}</b><small>${esc(e.actor)} · ${date(e.createdAt)} · v${e.version}</small>${e.comment?`<p class="notes">${esc(e.comment)}</p>`:''}</li>`).join('')}</ol>`
}
function sheet({card:c,events},user,tab){
  const d=c.data, s=c.stats, owner=demo||user?.id===c.ownerId
  const sent=c.status==='submitted', canSubmit=['draft','returned'].includes(c.status)
  const tabs=['Основные данные','Навыки','Снаряжение','Книга заклинаний','Настройки']
  const back=owner?'mine':'queue'
  const edit=`<a class="btn secondary" href="#edit/${c.id}">${icon('feather',18)} Изменить</a>`
  const management=`<h2>Настройки</h2>${pair('Владелец',esc(c.owner))}${pair('Версия',c.version)}${pair('Обновлено',date(c.updatedAt))}
    ${owner?`<p>JSON сохраняет исходные параметры и заметки без статуса проверки. Импорт создаст новый черновик.</p>
    <div class="actions">${importButton}</div>`:'<p>Только владелец может изменять карточку и скачивать её в JSON.</p>'}`
  return `<div class="wrap page">
    <a class="back" href="#${back}">${icon('back',17)} ${owner?'Мои персонажи':'Модерация'}</a>
    <div class="profile-header">
      ${avatar(d.portrait)}
      <div class="identity"><div class="actions tight">${status(c.status)} <small>1-й уровень · ${esc(c.owner)}</small></div>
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
        <section class="panel body">${[statsView,skills,gear,magic,()=>management][tab](d,s)}</section>
      </div>
      <aside>
        ${!owner&&sent?`<div class="panel review"><h3>Решение</h3>
          <label>Комментарий<textarea id="comment" maxlength="1500" rows="3" placeholder="Обязателен при возврате">${esc(c.review||'')}</textarea></label>
          <div class="actions"><button class="primary" data-act="approve">Одобрить</button>
          <button class="secondary" data-act="return">На доработку</button></div></div>`:''}
        <div class="panel">${vitals(s)}<h3>Заметки</h3><p class="notes">${esc(d.notes)||'Заметок пока нет.'}</p></div>
        <div class="panel">${journal(events)}</div>
      </aside>
    </div></div>`
}

export { sheet, vitals, reasons, skills, statsView, gear }
