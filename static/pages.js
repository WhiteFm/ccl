import {icon} from './icons.js'
import {R, demo, statusNames, portraits, presets, short, esc, sign, date, names, avatar, status, title, bonusOptions, recommend, template, sourceLink, statsLine, notice, demoNote} from './model.js'
import {calculate} from './demo.js'

function header(user,page) {
  const current = page==='card' ? 'mine' : page
  const link=(href,label)=>`<a href="#${href}" ${current===href?'aria-current="page"':''}>${label}</a>`
  return `<div class="wrap bar">
    <a href="#home" class="wordmark" aria-label="CCL, главная"><img src="./static/mark.svg" width="48" height="52" alt="">CCL</a>
    <nav id="nav" aria-label="Главное меню">
      ${link('home','Главная')}${link('mine','Мои персонажи')}
      ${user?.role==='moderator'?link('queue','Модерация'):''}
      ${link('rules','Правила')}
    </nav>
    <div class="account">${demo?`<button class="outline" data-act="about">${icon('disk',18)} Демо-режим</button>`:user?
      `<button class="outline" data-act="profile">${icon('user',18)}<span>${esc(user.username)}</span></button>`:
      `<button class="outline" data-act="login">${icon('user',18)} Войти</button>`}
    <button class="square burger" aria-label="Меню" aria-expanded="false" aria-controls="nav" data-act="menu">${icon('menu')}</button></div>
    </div>`
}
function home(){
  return `<section class="hero"><div class="wrap">
    <div class="eyebrow"><i></i>Dungeons &amp; Dragons &nbsp;·&nbsp; 2024</div>
    <h1>Мастерская<br><em>персонажей</em></h1>
    <p>Выберите класс, вид и предысторию. Мы рассчитаем характеристики, навыки и защиту вашего героя.</p>
    <div class="actions"><a class="btn primary" href="#new">${icon('feather',22)} Создать персонажа</a>
    <a class="btn secondary" href="#mine">${icon('book',22)} Мои персонажи</a></div>
  </div><span class="seal" aria-hidden="true"></span></section>
  <section class="wrap starter">
    <div class="row"><h2>Быстрый старт</h2><i class="rule"></i><div class="actions tight">
    <button class="square" data-act="prev" aria-label="Предыдущие герои">${icon('left')}</button>
    <button class="square" data-act="next" aria-label="Следующие герои">${icon('right')}</button></div></div>
    <p>Выберите готового героя и измените его под себя.</p>
    <div id="presets" class="cards" aria-live="polite">${quick(0)}</div>
    ${demo?notice(demoNote):''}
  </section>`
}
function quick(start){
  return [0,1,2].map(n=>{
    const i=(start+n)%presets.length, d=template(i)
    return `<a class="preset" href="#preset/${i}" aria-label="Выбрать героя ${esc(d.name)}">
      ${avatar(d.portrait)}<span class="preset-in"><span class="minor">${R.species[d.speciesId].name}</span>
      <strong>${R.classes[d.classId].name}</strong>${statsLine(calculate(d,R))}</span>${icon('right',18)}</a>`
  }).join('')
}
function auth(register,after) {
  return `<h2 id="modalHeading">${register?'Регистрация':'Вход в CCL'}</h2>
  <p>${after?'Чтобы сохранить персонажа, войдите в локальную учётную запись. Выбранные параметры сохранятся.':'Персонажи привязаны к учётной записи на этом сервере.'}</p>
  <form data-form="${register?'register':'login'}">
  <label>Логин<input name="username" minlength="3" maxlength="32" required autocomplete="username" autofocus placeholder="Ваше имя в CCL"></label>
  ${register?'<small>3–32 символа. Буквы, цифры, точка, дефис или _.</small>':''}
  <label>Пароль<input type="password" name="password" minlength="10" maxlength="128" required autocomplete="${register?'new':'current'}-password" placeholder="Не менее 10 символов"></label>
  ${register?'<label>Повторите пароль<input type="password" name="repeat" required autocomplete="new-password"></label>':''}
  <p class="error" role="alert"></p>
  <button class="primary" type="submit">${register?'Создать аккаунт':'Войти'}</button>
  </form><button class="link" data-act="${register?'login':'register'}">${register?'У меня есть аккаунт':'Зарегистрироваться'}</button>`
}
function heading(title,sub='',actions=''){
  return `<div class="page-title"><div><h1>${title}</h1>${sub?`<p>${sub}</p>`:''}</div>${actions?`<div class="actions">${actions}</div>`:''}</div>`
}
const importButton='<button type="button" class="secondary" data-act="import">Импорт JSON</button>'
const exportButton='<button type="button" class="secondary" data-act="export">Скачать JSON</button>'
const newButton=`<a class="btn primary" href="#new">${icon('plus')} Создать персонажа</a>`
function library(queue,list,guest=false){
  const sub=queue?'Откройте карточку, проверьте расчёты и оставьте решение.':demo?demoNote:'Карточки первого уровня и история их проверки.'
  const filters=Object.entries(statusNames).filter(([k])=>!queue||k!=='draft')
  return `<div class="wrap page">
    ${heading(queue?'Модерация':'Мои персонажи',sub,queue?'':`${guest?'':importButton}${newButton}`)}
    ${guest ? `<div class="panel empty">${icon('book',42)}<h2>Войдите в свою библиотеку</h2>
      <p>Здесь появятся сохранённые герои. После входа можно также импортировать файл JSON.</p>
      <div class="actions"><button class="primary" data-act="login">Войти</button><button class="secondary" data-act="register">Регистрация</button></div></div>` :
    `${list.warning?notice(esc(list.warning)):''}
    <div class="toolbar">
      <label class="search">${icon('search')}<input id="query" type="search" aria-label="Поиск" placeholder="Поиск по имени, классу${queue?', владельцу':''}"></label>
      ${demo?'':`<select id="filter" aria-label="Статус"><option value="">Все статусы (${list.cards.length})</option>
        ${filters.map(([k,v])=>`<option value="${k}">${v} (${list.cards.filter(c=>c.status===k).length})</option>`).join('')}</select>`}
      <button class="secondary" data-act="refresh">Обновить</button>
    </div>
    <div id="library">${cardList(list.cards,queue)}</div>`}</div>`
}
function cardList(cards,queue,searched=false) {
  if(!cards.length) return `<div class="panel empty">${icon('book',42)}
    <h2>${searched?'Совпадений нет':queue?'Нет заявок':'Пока нет персонажей'}</h2>
    <p>${searched?'Измените запрос или фильтр.':queue?'Здесь появятся отправленные на проверку карточки.':'Создайте героя с нуля, импортируйте JSON или выберите готовый образ.'}</p>
    ${!queue&&!searched?'<a class="link" href="#home">Посмотреть готовых героев →</a>':''}</div>`
  return `<div class="card-list">${cards.map(c=>`<a class="saved panel" href="#card/${c.id}">
    ${avatar(c.data.portrait)}
    <div class="identity"><h3>${esc(c.data.name)}</h3><span>${title(c.data)} · 1 ур.</span></div>
    ${statsLine(c.stats)}<div class="saved-meta">${status(c.status)}
    <small>${queue?esc(c.owner)+' · ':''}${date(c.updatedAt)}</small></div>${icon('right')}
    </a>`).join('')}</div>`
}
function rulesPage(){
  return `<div class="wrap page prose">
    ${heading('Правила мастерской','D&D 2024 · Персонажи первого уровня')}
    <article class="panel">
      <h2>Как собрать персонажа</h2>
      <p>Выберите класс и вид. Предыстория даёт два навыка и черту, а также определяет, какие три характеристики можно повысить. Распределите бонусы как +2 и +1 или три раза по +1.</p>
      <p>Начальные значения — 15, 14, 13, 12, 10 и 8. Каждое используется один раз. При смене числа в конструкторе две характеристики меняются значениями.</p>
      <h3>Как считаются параметры</h3>
      <ul><li>Чтобы получить модификатор, вычтите 10 из характеристики и разделите результат на 2 с округлением вниз.</li>
      <li>Бонус мастерства на первом уровне равен +2. Он добавляется к проверкам освоенных навыков и спасброскам, которыми владеет класс.</li>
      <li>Очки здоровья — максимум кости хитов класса плюс модификатор Телосложения. Дварф получает ещё 1 ОЗ.</li>
      <li>Класс защиты зависит от доспеха, щита и особенностей класса. Формула видна в карточке. Выбираем стартовое золото и оплачиваем защиту из него.</li></ul>
      <h3>Доступно сейчас</h3>
      <p>${names(Object.keys(R.classes),R.classes)}. Виды — ${names(Object.keys(R.species),R.species)}. Предыстории — ${names(Object.keys(R.backgrounds),R.backgrounds)}.</p>
      <p>Выбор заклинаний и оружия, языки, полный инвентарь, повышение уровня и эффекты в бою оставлены для следующих версий. Варианты классов ограничены, у воина выбран стиль «Стрельба».</p>
      <h3>Сохранение и проверка</h3>
      <p>${demo?demoNote:'Сохраните черновик и отправьте его модератору. Пока идёт проверка, правки заблокированы. После редактирования одобренной карточки требуется новая проверка.'} JSON переносит сделанные выборы и заметки. При импорте создаётся новый черновик, все параметры пересчитываются.</p>
      <h3>Источники</h3>
      <p>${R.source.changes} <a href="${R.source.url}">Открыть SRD</a> · <a href="${R.source.licenseUrl}">CC BY 4.0</a></p>
      <small lang="en">${R.source.attribution}</small>
    </article></div>`
}

export { header,home,quick,auth,library,cardList,rulesPage,heading,exportButton,importButton }
