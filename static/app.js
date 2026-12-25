import {R,initRules,demo,presets,demoNote,short,title,template,esc,recommend,bonusOptions} from './model.js'
import {icon} from './icons.js'
import {header,home,quick,auth,library,cardList,rulesPage} from './pages.js'
import {builder} from './builder.js'
import {sheet} from './sheet.js'
import {calculate,demoRequest} from './demo.js'
import {readCharacter,downloadCharacter} from './portable.js'

const $ = sel => document.querySelector(sel)
const main = $('#content'), dialog=$('#dialog')
let session, page, libraryData, details, tab=0, start=0, editing=null, step=0, draft, pendingSave=false
let routeId=0, timer, busy=false, changed=false, lastRoute=''
async function request(path,method='GET',body){
  if(demo) return demoRequest(path,method,body)
  const opts={method,headers:{'Accept':'application/json'}}
  if(body){
    opts.headers['Content-Type']='application/json'
    opts.headers['X-CSRF-Token']=session.csrf
    opts.body=JSON.stringify(body)
  }
  const response=await fetch('./api'+path,opts)
  if(!response.headers.get('Content-Type')?.includes('application/json')) throw Error('Сервер CCL не отвечает. Обновите страницу.')
  const result=await response.json()
  if(!response.ok) throw Error(result.error||'Не удалось выполнить действие.')
  return result
}
function toast(message,error=false){
  const el=$('#toast')
  el.textContent=message
  el.hidden=false
  el.className=error?'error':''
  clearTimeout(timer)
  timer=setTimeout(()=>el.hidden=true,4800)
}
function report(err){
  const msg=err instanceof TypeError?'Не удалось завершить действие. Проверьте соединение и обновите страницу.':err.message
  const area=dialog.open && dialog.querySelector('.error')
  if(area)area.textContent=msg
  else toast(msg,true)
}
function modal(html){
  dialog.innerHTML=`<button class="close" aria-label="Закрыть" data-act="close">${icon('close')}</button>${html}`
  if(!dialog.open) dialog.showModal()
  dialog.querySelector('[autofocus]')?.focus()
}
function nav(){
  $('#header').innerHTML=header(session.user,page==='card'&&details&&!demo&&session.user?.id!==details.card.ownerId?'queue':page)
  $('#mode').textContent=demo?'Демо · Сохранение в этом браузере':'CCL · Локальный сервер'
}
const canStore=()=>demo||!!session.user
function updateTab(){
  const comment=$('#comment')
  if(comment) details.card.review=comment.value
  main.innerHTML=sheet(details,session.user,tab)
}
function editView(focus){
  let stats=null
  if(step===4 || draft.skills.length===R.classes[draft.classId].skillCount) stats=calculate(draft,R)
  main.innerHTML=builder(draft,step,editing,stats)
  if(focus) $(focus)?.focus({preventScroll:true})
}
async function goToStep(n){
  if(n>0&&!draft.name.trim()){
    step=0
    editView('#name')
    throw Error('Укажите имя персонажа.')
  }
  if(n===4){
    if(draft.skills.length!==R.classes[draft.classId].skillCount){
      step=3
      editView()
      scrollTo(0,0)
    }
    calculate(draft,R)
    if(canStore())await request('/preview','POST',{data:draft})
  }
  step=n
  editView()
  scrollTo(0,0)
}
function navigate(hash){
  if(location.hash===hash) route()
  else location.hash=hash
}
async function route(){
  if(changed && lastRoute!==location.hash && !confirm('Покинуть конструктор и потерять несохранённые изменения?')){
    history.replaceState(null,'',lastRoute)
    return
  }
  lastRoute=location.hash
  const current=++routeId
  dialog.close()
  changed=false
  pendingSave=false
  draft=null; editing=null; details=null; libraryData=null; tab=0; step=0
  const [to,arg]=location.hash.slice(1).split('/')
  page=to||'home'
  const id=/^\d+$/.test(arg)?Number(arg):-1
  try {
    const fresh=await request('/session')
    if(current!==routeId) return
    session=fresh
    initRules(session.rules)
    let html
    if(page==='mine'||page==='queue'){
      if(page==='queue'&&session.user?.role!=='moderator') throw Error('Раздел доступен только модераторам.')
      const list=canStore()?await request(page==='queue'?'/queue':'/characters'):{cards:[]}
      if(current!==routeId)return
      libraryData=list
      html=library(page==='queue',libraryData,!canStore())
    } else if(page==='new'||page==='preset'||page==='edit'){
      if(page==='edit'){
        const result=await request('/characters/'+id)
        if(current!==routeId)return
        editing=result.card
        if(!demo&&editing.ownerId!==session.user?.id)throw Error('Карточку может изменить только владелец.')
        if(editing.status==='submitted')throw Error('Сначала отзовите заявку.')
        draft=structuredClone(editing.data)
      }else{
        draft=template(page==='preset'&&presets[id]?id:0)
        if(page==='new')draft.name=''
      }
      html=builder(draft,0,editing,calculate(draft,R))
    }else if(page==='card'){
      const result=await request('/characters/'+id)
      if(current!==routeId)return
      details=result
      html=sheet(details,session.user,tab)
    }else if(page==='rules')html=rulesPage()
    else {page='home';start=0;html=home()}
    if(current!==routeId)return
    nav()
    main.innerHTML=html
    document.title=(page==='home'?'Мастерская персонажей':main.querySelector('h1')?.textContent||'Персонаж')+' · CCL'
  }catch(err){
    if(current!==routeId)return
    if(session)nav()
    main.innerHTML=`<div class="wrap page"><div class="panel empty"><h2>Не удалось открыть раздел</h2><p>${esc(err.message)}</p>
      <div class="actions"><a href="#home" class="btn secondary">На главную</a><button class="primary" data-act="refresh">Повторить</button></div></div></div>`
  }
  scrollTo(0,0)
  main.focus({preventScroll:true})
}
function filterLibrary(){
  const q=$('#query').value.trim().toLowerCase(), status=$('#filter')?.value
  const cards=libraryData.cards.filter(c=>(!status||status===c.status)&&[c.data.name,title(c.data),c.owner].join(' ').toLowerCase().includes(q))
  $('#library').innerHTML=cardList(cards,page==='queue',!!(q||status))
}
function choose({field,value}){
  if(draft[field]===value)return
  draft[field]=value
  if(field==='classId'||field==='backgroundId')recommend(draft,field==='classId')
  changed=true
  editView(`[data-field="${field}"][data-value="${value}"]`)
}
function skill(value){
  if(draft.skills.includes(value))draft.skills=draft.skills.filter(k=>k!==value)
  else{
    if(draft.skills.length>=R.classes[draft.classId].skillCount)throw Error('Снимите отметку с одного навыка, чтобы выбрать другой.')
    draft.skills.push(value)
  }
  changed=true
  editView(`[data-value="${value}"]`)
}
async function persist(data,original=null){
  const result=await request(original?'/characters/'+original.id:'/characters',original?'PUT':'POST',original?{data,version:original.version}:{data})
  changed=false
  dialog.close()
  navigate('#card/'+result.card.id)
  toast(original?'Изменения сохранены':'Черновик сохранён')
}
async function save(){
  if(!canStore()){
    pendingSave=true
    modal(auth(false,true))
    return
  }
  await persist(draft,editing)
}
async function changeStatus(action){
  const {id,version}=details.card
  const comment=$('#comment')?.value.trim()||''
  if(action==='return'&&!comment){
    $('#comment').focus()
    throw Error('Укажите, что нужно исправить.')
  }
  await request(`/characters/${id}/status`,'POST',{action,version,comment})
  await route()
  toast('Статус обновлён')
}
function importDialog(){
  modal(`<h2 id="modalHeading">Импорт JSON</h2><p>Выберите файл CCL до 64 КиБ. Будет создан отдельный черновик с пересчётом всех параметров.</p>
    <form data-form="upload"><label>Файл персонажа<input type="file" name="file" accept=".json,application/json" required></label>
    <p class="error" role="alert"></p><button class="primary" type="submit">Создать черновик</button></form>`)
}
async function act(b){
  const {act:a,index,value}=b.dataset
  switch(a){
    case 'menu':b.setAttribute('aria-expanded',String($('#nav').classList.toggle('open')));break
    case 'next':case 'prev':
      start=(start+(a==='next'?1:-1)+presets.length)%presets.length
      $('#presets').innerHTML=quick(start);break
    case 'about':modal(`<h2 id="modalHeading">Демо-режим</h2><p>${demoNote}</p>
      <p>Очистка данных сайта удалит черновики. Скачайте JSON, чтобы перенести персонажа на другой компьютер.</p>
      <a class="btn primary" href="https://github.com/WhiteFm/ccl#readme" target="_blank" rel="noopener">Как запустить сервер ↗</a>`);break
    case 'close':dialog.close();pendingSave=false;break
    case 'profile':modal(`<h2 id="modalHeading">${esc(session.user.username)}</h2><p>${session.user.role==='moderator'?'Модератор':'Владелец персонажей'}</p><button class="secondary" data-act="logout">${icon('exit')} Выйти</button>`);break
    case 'login':case 'register':modal(auth(a==='register',pendingSave));break
    case 'logout':
      if(changed&&!confirm('Выйти без сохранения изменений?'))return
      await request('/logout','POST',{})
      changed=false; navigate('#home'); break
    case 'refresh':await route();break
    case 'tab':tab=Number(index);updateTab();break
    case 'choose':choose(b.dataset);break
    case 'skill':skill(value);break
    case 'recommended':draft.base={...R.classes[draft.classId].recommended};draft.bonus=bonusOptions(draft)[0];changed=true;editView();break
    case 'back':await goToStep(step-1);break
    case 'forward':await goToStep(step+1);break
    case 'step':await goToStep(Number(index));break
    case 'save':await save();break
    case 'submit':case 'withdraw':case 'approve':case 'return':await changeStatus(a);break
    case 'export':
      if(draft) downloadCharacter(draft,R)
      else if(demo||details.card.ownerId===session.user?.id)downloadCharacter(details.card.data,R)
      break
    case 'import':importDialog();break
  }
}
async function send(form){
  const data=new FormData(form), kind=form.dataset.form
  if(kind==='upload'){
    await persist(await readCharacter(data.get('file'),R))
    return
  }
  if(kind==='register'&&data.get('password')!==data.get('repeat'))throw Error('Пароли не совпадают.')
  await request('/'+kind,'POST',{username:data.get('username'),password:data.get('password')})
  session=await request('/session')
  nav()
  dialog.close()
  if(pendingSave){pendingSave=false;await save()}
  else if(!draft) navigate('#mine')
}
async function run(fn){
  if(busy)return
  busy=true
  try{await fn()}catch(err){report(err)}finally{busy=false}
}
document.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-act]')
  if(b){ev.preventDefault();run(()=>act(b))}
  if(ev.target.closest('a')){
    $('#nav')?.classList.remove('open')
    $('.burger')?.setAttribute('aria-expanded','false')
  }
})
document.addEventListener('submit',ev=>{ev.preventDefault();run(()=>send(ev.target))})
dialog.addEventListener('cancel',()=>pendingSave=false)
document.addEventListener('input',({target:t})=>{
  if(t.id==='query')filterLibrary()
  if(t.id==='comment')$('#toast').hidden=true
  if(t.id==='name'||t.id==='notes'){
    draft[t.id]=t.value;changed=true
    if(t.id==='name')$('#liveName').textContent=t.value.trim()||'Без имени'
  }
})
document.addEventListener('change',({target:t})=>{
  if(t.id==='filter')return filterLibrary()
  if(t.dataset.base){
    const prev=Object.keys(short).find(k=>draft.base[k]===Number(t.value))
    draft.base[prev]=draft.base[t.dataset.base]
    draft.base[t.dataset.base]=Number(t.value)
  }else if(t.id==='bonus')draft.bonus=bonusOptions(draft)[Number(t.value)]
  else if(t.id==='armor')draft.armorId=t.value
  else return
  changed=true
  editView('#'+t.id)
})
addEventListener('beforeunload',event=>{if(changed){event.preventDefault();event.returnValue=true}})
addEventListener('hashchange',route)
route()
