import {rich} from './knowledge.js'
import {icon} from './icons.js'
import {R, demo, statusNames, portraits, presets, short, esc, sign, date, names, avatar, status, title, bonusOptions, recommend, template, statsLine, notice, demoNote} from './model.js'
import {calculate} from './demo.js'

function header(user,page) {
  const current = page==='card' ? 'mine' : page
  const link=(href,label)=>`<a href="#${href}" ${current===href?'aria-current="page"':''}>${icon(({home:1,mine:8,queue:128,catalog:87,rules:88})[href])} ${label}</a>`
  return `<div class="wrap bar">
    <a href="#home" class="wordmark" aria-label="CCL, главная"><img src="./static/mark.svg" width="48" height="52" alt="">CCL</a>
    <nav id="nav" aria-label="Главное меню">
      ${link('home','Главная')}${link('mine','Мои персонажи')}
      ${user?.role==='moderator'?link('queue','Модерация'):''}
      ${link('catalog','Справочник')}${link('rules','Правила')}
    </nav>
    <div class="account">${demo?`<button class="outline" data-act="about">${icon('disk',18)} Демо-режим</button>`:user?
      `<button class="outline" data-act="profile">${icon('user',18)}<span>${esc(user.username)}</span></button>`:
      `<button class="outline" data-act="login">${icon(11)} Войти</button>`}
    <button class="square burger" aria-label="Меню" aria-expanded="false" aria-controls="nav" data-act="menu">${icon('menu')}</button></div>
    </div>`
}
function home(){
  return `<section class="hero"><div class="wrap"><div class="welcome">
    <div class="eyebrow"><i></i>Dungeons &amp; Dragons &nbsp;·&nbsp; 2024</div>
    <h1>Мастерская<br><em>персонажей</em></h1>
    <p>Выберите класс, вид и предысторию. Мы рассчитаем характеристики, навыки и защиту вашего героя.</p>
    <div class="actions"><a class="btn primary" href="#new">${icon(7,28)} Создать персонажа</a>
    <a class="btn secondary" href="#mine">${icon(8,28)} Мои персонажи</a></div>
  </div>
    <div class="class-start"><div class="row"><h2>${icon(59,28)} Начать с класса</h2><i class="rule"></i></div>
      <div class="class-links">${Object.entries(R.classes).sort((a,b)=>a[1].name.localeCompare(b[1].name,'ru')).map(([id,c])=>
        `<a href="#new/${id}"><span>${c.name}</span><small>к${c.hitDie}</small>${icon('right',15)}</a>`).join('')}</div>
      <small>Число рядом с классом обозначает кость хитов.</small>
    </div>
  </div><span class="seal" aria-hidden="true"></span></section>
  <section class="wrap starter">
    <div class="row"><h2>${icon(9,28)} Быстрый старт</h2><i class="rule"></i><div class="actions tight">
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
      ${avatar(d.name)}<span class="preset-in"><span class="minor">${R.species[d.speciesId].name}</span>
      <strong>${esc(d.name)}</strong><span>${R.classes[d.classId].name}</span>${statsLine(calculate(d,R))}</span>${icon('right',18)}</a>`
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
  <button class="primary" type="submit">${icon(register?12:11)} ${register?'Создать аккаунт':'Войти'}</button>
  </form><button class="link" data-act="${register?'login':'register'}">${icon(register?11:12)} ${register?'У меня есть аккаунт':'Зарегистрироваться'}</button>`
}
function heading(title,sub='',actions=''){
  return `<div class="page-title"><div><h1>${title}</h1>${sub?`<p>${sub}</p>`:''}</div>${actions?`<div class="actions">${actions}</div>`:''}</div>`
}
const importButton='<button type="button" class="secondary" data-act="import">'+icon(36)+' Импорт JSON</button>'
const exportButton='<button type="button" class="secondary" data-act="export">'+icon(37)+' Скачать JSON</button>'
const newButton=`<a class="btn primary" href="#new">${icon('plus')} Создать персонажа</a>`
function library(queue,list,guest=false){
  const sub=queue?'Откройте карточку, проверьте расчёты и оставьте решение.':demo?demoNote:'Карточки героев и история их проверки.'
  const filters=Object.entries(statusNames).filter(([k])=>!queue||k!=='draft')
  return `<div class="wrap page">
    ${heading(queue?'Модерация':'Мои персонажи',sub,queue?'':`${guest?'':importButton}${newButton}`)}
    ${guest ? `<div class="panel empty">${icon('book',42)}<h2>Войдите в свою библиотеку</h2>
      <p>Здесь появятся сохранённые герои. После входа можно также импортировать файл JSON.</p>
      <div class="actions"><button class="primary" data-act="login">${icon(11)} Войти</button><button class="secondary" data-act="register">${icon(12)} Регистрация</button></div></div>` :
    `${list.warning?notice(esc(list.warning)):''}
    <div class="toolbar">
      <label class="search">${icon('search')}<input id="query" type="search" aria-label="Поиск" placeholder="Поиск по имени, классу${queue?', владельцу':''}"></label>
      ${demo?'':`<select id="filter" aria-label="Статус"><option value="">Все статусы (${list.cards.length})</option>
        ${filters.map(([k,v])=>`<option value="${k}">${v} (${list.cards.filter(c=>c.status===k).length})</option>`).join('')}</select>`}
      <button class="secondary" data-act="refresh">${icon(31)} Обновить</button>
    </div>
    <div id="library">${cardList(list.cards,queue)}</div>`}</div>`
}
function cardList(cards,queue,searched=false) {
  if(!cards.length) return `<div class="panel empty">${icon('book',42)}
    <h2>${searched?'Совпадений нет':queue?'Нет заявок':'Пока нет персонажей'}</h2>
    <p>${searched?'Измените запрос или фильтр.':queue?'Здесь появятся отправленные на проверку карточки.':'Создайте героя с нуля, импортируйте JSON или выберите готовый образ.'}</p>
    ${!queue&&!searched?'<a class="link" href="#home">Посмотреть готовых героев →</a>':''}</div>`
  return `<div class="card-list">${cards.map(c=>`<a class="saved panel" href="#card/${c.id}">
    ${avatar(c.data.name)}
    <div class="identity"><h3>${esc(c.data.name)}</h3><span>${title(c.data)} · ${c.stats.level} ур.</span></div>
    ${statsLine(c.stats)}<div class="saved-meta">${status(c.status)}
    <small>${queue?esc(c.owner)+' · ':''}${date(c.updatedAt)}</small></div>${icon('right')}
    </a>`).join('')}</div>`
}


function rulesPage(){
  return `<div class="wrap page prose">
    ${heading('Правила мастерской','D&D 2024 · Уровни 1–20')}
    <article class="panel">
    <h2>Путь героя</h2>
    <p>Выберите класс и вид. Предыстория даёт два навыка и черту. Распределите 15, 14, 13, 12, 10 и 8 по одному разу, затем прибавьте +2 и +1 либо трижды +1 в рамках предыстории.</p>
    <p>${rich('Модификатор равен разности значения характеристики и 10, делённой на 2 с округлением вниз. Бонус мастерства зависит от общего уровня.')}</p>
    <p>${rich('На первом уровне берётся максимум кости хитов, дальше можно взять фиксированное значение класса или записать бросок. Модификатор Телосложения действует на каждый уровень. Класс защиты зависит от брони, щита и особенностей героя.')}</p>
    <h3>Развитие</h3>
    <p>На шаге «Развитие» можно повысить уровень или добавить другой класс. Для мультикласса проверьте порог 13 у исходного и нового классов. Выберите подкласс с 3-го уровня класса, а в отмеченных строках — черту или повышение характеристик.</p>
    <p>Повышение доступно и за этап истории. Опыт ведётся отдельно. Записывайте текущие значения в разделе «Игра» в карточке. Долгий отдых обновляет здоровье и поддерживаемые ресурсы, короткий — часть ресурсов. Лечение за кости хитов укажите вручную.</p>
    <h3>Что требует решения игрока</h3>
    <p>События боя, часть бонусов подклассов, черт и предметов, замены заклинаний и особая подготовка остаются за столом. Для отмеченных заклинаний проверяются доступные круги и количество подготовленных заклинаний и заговоров. В рюкзак добавляются уже приобретённые вещи.</p>
    <a class="btn secondary" href="#catalog">${icon(87)} Открыть справочник</a>
    <ccl-symbols></ccl-symbols>
    <h3>Сохранение и проверка</h3>
    <p>${demo?demoNote:'На время проверки правки заблокированы. Изменение сборки вернёт карточку в черновики. Игровые счётчики можно вести без повторного согласования.'} В JSON сохраняются выборы, заметки и состояние героя. Импорт создаёт свой черновик с пересчётом параметров.</p>
    <a class="link" href="#legal">Правовая информация</a></article></div>`
}
export { header,home,quick,auth,library,cardList,rulesPage,heading,exportButton,importButton }
