import {speciesOptions,languageOptions,growth,inventory,skillRows,total,gainSummary} from './advancement.js'
import {ref,rich} from './knowledge.js'
import {icon} from './icons.js'
import {R, demo, statusNames, portraits, presets, short, esc, sign, date, names, avatar, status, title, bonusOptions, recommend, template, statsLine, notice, demoNote} from './model.js'
import {calculate} from './demo.js'
import {exportButton} from './pages.js'
import {vitals,reasons,statsView,skills} from './sheet.js'

const labels = ['Имя и класс','Происхождение','Характеристики','Навыки','Развитие','Рюкзак и магия','Проверка']
const clsOf = d => R.classes[d.classId]
const bgOf = d => R.backgrounds[d.backgroundId]
function choices(key,dict,value) {
  return `<div class="choices ${key}">${Object.entries(dict).map(([k,v])=>`<button data-act="choose" data-field="${key}" data-value="${k}" aria-pressed="${value===k}">${v.name}</button>`).join('')}</div>`
}
function identity(d,editing){
  const cls=clsOf(d)
  return `<label>Имя персонажа <input autocomplete="off" id="name" maxlength="40" value="${esc(d.name)}" placeholder="Например, Ренар" required></label>
    <h3>${icon(59)} Класс</h3>
    ${editing||d.build.languages?.length?'<p class="selection" role="note">Смена класса сбросит характеристики, навыки, защиту, языки класса и выборы вида.</p>':''}
    ${choices('classId',R.classes,d.classId)}
    <details class="hint"><summary>О классе · к${cls.hitDie} · ${cls.saves.map(k=>short[k]).join(', ')}</summary>
      <p>${ref("classes",d.classId)}. ${rich(cls.description)} Спасброски — ${names(cls.saves,R.abilities)}.</p>
      ${editing||d.build.languages?.length?'':'<small>Смена класса обновит характеристики, навыки, защиту и выборы вида.</small>'}</details>`
}
function origin(d){
  const sp=R.species[d.speciesId], bg=bgOf(d)
  return `<h3>${icon(61)} Вид</h3>${choices('speciesId',R.species,d.speciesId)}
    ${speciesOptions(d)}
    <details class="hint"><summary>Особенности вида · ${sp.lineages[d.build.lineage]?.speed||sp.speed} фт.</summary>
      <p>${ref('species',d.speciesId)}. ${rich(sp.description)}</p></details>
    <h3>${icon(62)} Предыстория</h3>${choices('backgroundId',R.backgrounds,d.backgroundId)}
    <p class="selection">${ref("feats",bg.featId.replace(/magic_initiate_.+/,"magic_initiate"),bg.feat)} · ${bg.abilities.map(k=>short[k]).join(', ')}</p>
    <details class="hint"><summary>Навыки и предыстория</summary>
      <p>${ref("backgrounds",d.backgroundId)}. ${rich(bg.description)}</p>
      <p>Навыки · ${rich(names(bg.skills,R.skills))}</p>
      <small>Смена предыстории обновит бонусы и заменит повторяющиеся навыки.</small></details>`
}
function abilities(d){
  const options=bonusOptions(d)
  return `<p class="selection">Выберите число, чтобы поменять значения местами.</p>
    <div class="ability-row legend"><span>Характеристика</span><span>База</span><span>Бонус</span><span>Итог</span><span>Мод.</span></div>
    ${Object.entries(R.abilities).map(([k,label])=>{
      const total=d.base[k]+d.bonus[k]
      return `<div class="ability-row"><label for="base-${k}">${label}</label>
        <select id="base-${k}" data-base="${k}">${R.standardArray.map(n=>`<option ${d.base[k]===n?'selected':''}>${n}</option>`).join('')}</select>
        <span>${d.bonus[k]?'+'+d.bonus[k]:'—'}</span><strong>${total}</strong><b>${sign(Math.floor((total-10)/2))}</b></div>`
    }).join('')}
    <label>Бонусы предыстории · ${bgOf(d).name}
      <select id="bonus">${options.map((o,i)=>`<option value="${i}" ${Object.keys(short).every(k=>o[k]===d.bonus[k])?'selected':''}>${Object.keys(short).filter(k=>o[k]).sort((a,b)=>o[b]-o[a]).map(k=>`${short[k]} +${o[k]}`).join(' · ')}</option>`).join('')}</select></label>
    <button class="link" data-act="recommended">${icon(65)} Вернуть рекомендации</button>
    <details class="hint"><summary>Бонусы и модификаторы</summary>
      <p>Каждое базовое значение используется один раз. Распределите +2 и +1 или по +1 к трём характеристикам. Модификатор равен (итог − 10) / 2 с округлением вниз.</p></details>`
}
function training(d){
  const cls=clsOf(d), bg=bgOf(d), item=R.armor[d.armorId]
  return `<h3>Навыки класса · ${d.skills.length} из ${cls.skillCount}</h3>
    <p class="selection">От предыстории · ${names(bg.skills,R.skills)}</p>
    <div class="choices skill-options">${cls.skills.filter(k=>!bg.skills.includes(k)).map(k=>`<button aria-pressed="${d.skills.includes(k)}" data-act="skill" data-value="${k}">${d.skills.includes(k)?icon('check',16):''}${R.skills[k].name} <small>${short[R.skills[k].ability]}</small></button>`).join('')}</div>
    ${skillRows(d)}${languageOptions(d)}<label>${icon(71)} Стартовая защита<select id="armor">${[...new Set([...cls.armor,d.armorId])].map(k=>`<option value="${k}" ${d.armorId===k?'selected':''}>${R.armor[k].name} · ${R.armor[k].cost} зм</option>`).join('')}</select></label>
    <details class="hint"><summary>Защита и владения</summary><p>${rich(item.description)}</p><p>К проверкам освоенных навыков добавляется бонус мастерства.</p></details>
    <label>Заметки ${demo?'':'<small>Видны модератору</small>'}
      <textarea id="notes" rows="3" maxlength="1500" placeholder="История, внешность и особенности героя">${esc(d.notes)}</textarea></label>`
}
function review(d,s){
  return `<h2>${esc(d.name)}</h2>
    <p class="selection">${title(d)} · ${R.backgrounds[d.backgroundId].name} · ${R.armor[d.build.wornArmorId||d.armorId].name}</p>
    ${statsView(d,s)}
    <details class="hint"><summary>Навыки</summary>${skills(d,s)}</details>
    <details class="hint"><summary>Развитие</summary>${gainSummary(d)}</details>
    ${d.notes?`<details class="hint"><summary>Заметки</summary><p class="notes">${esc(d.notes)}</p></details>`:''}
    <p class="save-hint">${icon(70,20)} ${demo?'Сохранение в этом браузере. Для переноса скачайте JSON.':'После сохранения черновик можно отправить на проверку.'}</p>`
}
function builder(d,step,original,s,problem="",packView='gear'){
  const last=step===6
  const next=`<button class="primary" data-act="${last?'save':'forward'}">${last?(original?'Сохранить изменения':'Сохранить персонажа'):'Далее'}${icon(last?28:22)}</button>`
  const current=[identity,origin,abilities,training,growth,inventory,review][step]
  const warning=problem||s?.pending?.[0]
  return `<div class="wrap page editor" data-step="${step}">
    <div class="page-title"><h1><span>${original?'Редактирование':'Новый персонаж'}</span><span class="step-name">${icon([46,61,47,48,55,72,97][step],24)} ${labels[step]}</span></h1>
      <a class="back" href="${original?'#card/'+original.id:'#home'}">${icon(27,20)} Отменить</a></div>
    <ol class="steps">${labels.map((v,i)=>`<li><button data-act="step" aria-label="Шаг ${i+1} · ${v}" data-index="${i}" ${i===step?'aria-current="step"':''}><span>${i+1}</span> ${v}</button></li>`).join('')}</ol>
    ${original?.status==='approved'?notice('При сохранении карточка вернётся в черновики. Понадобится новая проверка.'):''}
    <div class="columns"><section class="panel body" aria-label="${labels[step]}">
      ${step===0?identity(d,original):current(d,s,packView)}
      ${warning?`<p class="warn" role="alert">${esc(warning)}</p>`:""}
      <div class="step-actions"><div class="actions">
        ${step?`<button class="secondary" data-act="back">${icon('back',17)} Назад</button>`:''}
        ${last?exportButton:''}</div>${next}</div>
    </section>
    <aside><div class="panel preview">
      <div class="row">${last?'':`<div class="identity"><h3 id="liveName">${esc(d.name.trim())||'Без имени'}</h3><small>${title(d)}</small></div>`}
        <small>${total(d)}-й уровень</small></div>
      ${s?`${vitals(s)}
        <div class="balance"><span>Золото</span><strong>${s.gold} зм</strong></div>
        <details class="hint" data-keep="math"><summary>Как получились значения</summary>${reasons(s)}
          <p class="money">${s.gold} зм = ${s.goldReason}</p></details>`:'<small>Расчёты появятся после выбора параметров.</small>'}
    </div></aside></div></div>`
}

export { builder }
