import {speciesOptions,languageOptions,growth,inventory,skillRows,total,gainSummary} from './advancement.js'
import {ref,rich} from './knowledge.js'
import {icon} from './icons.js'
import {R, demo, statusNames, portraits, presets, short, esc, sign, date, names, avatar, status, title, bonusOptions, recommend, template, statsLine, notice, demoNote} from './model.js'
import {calculate} from './demo.js'
import {exportButton} from './pages.js'
import {vitals,reasons,statsView,skills} from './sheet.js'

const labels = ['Образ','Происхождение','Характеристики','Навыки','Развитие','Рюкзак и магия','Проверка']
const clsOf = d => R.classes[d.classId]
const bgOf = d => R.backgrounds[d.backgroundId]
function choices(key,dict,value) {
  return `<div class="choices">${Object.entries(dict).map(([k,v])=>`<button data-act="choose" data-field="${key}" data-value="${k}" aria-pressed="${value===k}">${v.name}</button>`).join('')}</div>`
}
function identity(d){
  const cls=clsOf(d)
  return `<label>Имя персонажа <input autocomplete="off" id="name" maxlength="40" value="${esc(d.name)}" placeholder="Например, Ренар" required></label>
    <h3>${icon(59)} Класс</h3>${choices('classId',R.classes,d.classId)}
    <div class="explain"><b>${ref("classes",d.classId)} · к${cls.hitDie}</b><p>${rich(cls.description)} Спасброски — ${names(cls.saves,R.abilities)}. </p></div>
    <small>При смене класса обновятся рекомендуемые характеристики, защита и навыки.</small>`
}
function origin(d){
  const sp=R.species[d.speciesId], bg=bgOf(d)
  return `<h3>${icon(61)} Вид</h3>${choices('speciesId',R.species,d.speciesId)}
    <div class="explain"><b>${ref("species",d.speciesId)} · ${sp.lineages[d.build.lineage]?.speed||sp.speed} фт.</b><p>${rich(sp.description)}</p></div>${speciesOptions(d)}
    <h3>${icon(62)} Предыстория</h3>${choices('backgroundId',R.backgrounds,d.backgroundId)}
    <div class="explain"><b>${ref("backgrounds",d.backgroundId)} · ${ref("feats",bg.featId.replace(/magic_initiate_.+/,"magic_initiate"),bg.feat)}</b><p>${rich(bg.description)}</p>
      <p>Повышает характеристики — ${rich(names(bg.abilities,R.abilities))}. Даёт навыки — ${rich(names(bg.skills,R.skills))}.</p></div>
    <small>Смена предыстории обновит бонусы и заменит повторяющиеся навыки.</small>`
}
function abilities(d){
  const options=bonusOptions(d)
  return `<p>Каждое базовое значение используется один раз. Выберите новое число, чтобы поменять местами две характеристики.</p>
    <div class="ability-row legend"><span>Характеристика</span><span>База</span><span>Бонус</span><span>Итог</span><span>Мод.</span></div>
    ${Object.entries(R.abilities).map(([k,label])=>{
      const total=d.base[k]+d.bonus[k]
      return `<div class="ability-row"><label for="base-${k}">${label}</label>
        <select id="base-${k}" data-base="${k}">${R.standardArray.map(n=>`<option ${d.base[k]===n?'selected':''}>${n}</option>`).join('')}</select>
        <span>${d.bonus[k]?'+'+d.bonus[k]:'—'}</span><strong>${total}</strong><b>${sign(Math.floor((total-10)/2))}</b></div>`
    }).join('')}
    <label>Бонусы предыстории · ${bgOf(d).name}
      <select id="bonus">${options.map((o,i)=>`<option value="${i}" ${Object.keys(short).every(k=>o[k]===d.bonus[k])?'selected':''}>${Object.keys(short).filter(k=>o[k]).sort((a,b)=>o[b]-o[a]).map(k=>`${short[k]} +${o[k]}`).join(' · ')}</option>`).join('')}</select></label>
    <small>Распределите +2 и +1 или по +1 к трём характеристикам. Модификатор равен (итог − 10) / 2 с округлением вниз.</small>
    <button class="link" data-act="recommended">${icon(65)} Вернуть рекомендацию класса</button>`
}
function training(d){
  const cls=clsOf(d), bg=bgOf(d), item=R.armor[d.armorId]
  return `<p>Уже есть от предыстории — <b>${names(bg.skills,R.skills)}</b>. Выберите ещё ${cls.skillCount} навыка класса. К проверке добавляется бонус мастерства.</p>
    <h3>Навыки класса · ${d.skills.length} из ${cls.skillCount}</h3>
    <div class="choices skill-options">${cls.skills.filter(k=>!bg.skills.includes(k)).map(k=>`<button aria-pressed="${d.skills.includes(k)}" data-act="skill" data-value="${k}">${d.skills.includes(k)?icon('check',16):''}${R.skills[k].name} <small>${short[R.skills[k].ability]}</small></button>`).join('')}</div>
    ${skillRows(d)}${languageOptions(d)}<label>${icon(71)} Стартовая защита<select id="armor">${[...new Set([...cls.armor,d.armorId])].map(k=>`<option value="${k}" ${d.armorId===k?'selected':''}>${R.armor[k].name} · ${R.armor[k].cost} зм</option>`).join('')}</select></label>
    <p>${rich(item.description)}</p>
    <label>Заметки <small>Видны модератору при проверке</small>
      <textarea id="notes" rows="3" maxlength="1500" placeholder="История, внешность и особенности героя">${esc(d.notes)}</textarea></label>`
}
function review(d,s){
  return `<p>${icon(70)} Параметры проверены. ${demo?'После сохранения скачайте JSON для переноса в другой браузер.':'После сохранения черновик можно отправить модератору.'}</p>
    <h3>${esc(d.name)} · ${title(d)}</h3>
    <p>${R.backgrounds[d.backgroundId].name} · ${R.armor[d.build.wornArmorId||d.armorId].name} · из стартового золота осталось ${s.gold} зм</p>
    ${statsView(d,s)}${gainSummary(d)}<details><summary>Все навыки</summary>${skills(d,s)}</details>
    ${d.notes?`<h3>Заметки</h3><p class="notes">${esc(d.notes)}</p>`:''}`
}
function builder(d,step,original,s,problem=""){
  const last=step===6
  const next=`<button class="primary" data-act="${last?'save':'forward'}">${last?(original?'Сохранить изменения':'Сохранить персонажа'):'Далее'}${icon(last?28:22)}</button>`
  return `<div class="wrap page editor">
    <div class="page-title"><h1>${original?'Редактирование':'Новый персонаж'}</h1>
      <a class="back" href="${original?'#card/'+original.id:'#home'}">${icon(27,20)} Отменить</a></div>
    <ol class="steps">${labels.map((v,i)=>`<li><button data-act="step" aria-label="Шаг ${i+1} · ${v}" data-index="${i}" ${i===step?'aria-current="step"':''}><span>${i+1}</span> ${v}</button></li>`).join('')}</ol>
    ${original?.status==='approved'?notice('При сохранении карточка вернётся в черновики. Понадобится новая проверка.'):''}
    <div class="columns"><section class="panel body">
      <h2>${icon([46,61,47,48,55,72,97][step],28)} ${labels[step]}</h2>${[identity,origin,abilities,training,growth,inventory,review][step](d,s)}
      ${problem?`<p class="warn" role="alert">${esc(problem)}</p>`:""}<div class="step-actions"><div class="actions">
        ${step?`<button class="secondary" data-act="back">${icon('back',17)} Назад</button>`:''}
        ${last?exportButton:''}</div>${next}</div>
    </section>
    <aside><div class="panel preview">
      <div class="row"><div class="identity"><small>${total(d)}-й уровень</small>
      <h3 id="liveName">${esc(d.name.trim())||'Без имени'}</h3><p>${title(d)}</p></div></div>
      ${s?`${vitals(s)}${reasons(s)}${s.pending?.length?`<p class="warn">${esc(s.pending[0])}</p>`:""}
        <p class="money">${s.gold} зм = ${s.goldReason}</p>`:`<p class="warn">${esc(problem||"Завершите выбор навыков.")}</p>`}
      <small>${demo?'Демо · Сохранение в этом браузере':'Карточка сохраняется на последнем шаге'}</small>
    </div></aside></div></div>`
}

export { builder }
