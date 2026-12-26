import {books,loadBooks,legal,catalog,results,article,localDialog,clearNotes,readNotes} from './knowledge.js'
import {newBuild,upgrade,setSpecies,changePrimary,addLevel,undoLevel,choicesChanged,findItems} from './advancement.js'
import {treasurePage,mountTreasure} from './treasure.js'
import {adaptPlay} from './play.js'
import {setPortraitUser} from './portrait.js'
import {editable,editor,applyCommand} from './controls.js'
import {reconcileGear} from './sheetState.js'
import {chooser} from './chooser.js'
import {languageOptions} from './advancement.js'
import {playPanel,readPlay,handleTrackerInput,handleWalletAction,refreshTrackers} from './session.js'
import {R,initRules,demo,presets,demoNote,short,title,template,esc,recommend,bonusOptions} from './model.js'
import {icon} from './icons.js'
import {header,home,quick,auth,library,cardList,rulesPage} from './pages.js'
import {builder} from './builder.js'
import {sheet} from './sheet.js'
import {calculate,demoRequest,validatePrepared} from './demo.js'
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
  if(tab===1) $('#playForm input[name=current]:enabled')?.focus()
  else main.querySelector('.tabs [aria-pressed=true]')?.focus({preventScroll:true})
}


let problem='',lastOwner,packQueries={},packView='gear'
function bookSearch(offset=0){
  $('#bookResults').innerHTML=results($('#category').value,$('#bookSearch').value,offset)
}
function searchPack(kind){
  if(!draft||!$('#find-'+kind))return
  const q=$('#find-'+kind).value,filter=$('#filter-'+kind).value
  packQueries[kind]={q,filter}
  let s
  try{s=calculate(draft,R)}catch{}
  $('#results-'+kind).innerHTML=findItems(draft,s,kind,q,filter)
}
function redraw(focus){
  let stats=null
  problem=''
  try{stats=calculate(draft,R)}catch(err){problem=err.message}
  const expanded=Array.from(main.querySelectorAll('details[data-keep][open]'),el=>el.dataset.keep)
  const scroll=$('#pack-panel .pick-list')?.scrollTop||0
  main.innerHTML=builder(draft,step,editing,stats,problem,packView)
  for(const el of main.querySelectorAll('details[data-keep]'))el.open=expanded.includes(el.dataset.keep)
  if(step===5 && packQueries[packView]){
    const item=packQueries[packView]
    $('#find-'+packView).value=item.q
    $('#filter-'+packView).value=item.filter
    searchPack(packView)
  }
  if(step===5 && !focus && scroll && $('#pack-panel .pick-list'))$('#pack-panel .pick-list').scrollTop=scroll
  if(focus) $(focus)?.focus({preventScroll:true})
}
function setItem(kind,id,take){
  const bag=draft.build[kind]
  if(take)bag.push(kind==='items'?{id,qty:1,attuned:false}:id)
  else draft.build[kind]=bag.filter(it=>(it.id||it)!==id)
  if(kind==='items'&&!take)reconcileGear(draft)
  if(kind==='spells'&&!take)draft.play.prepared=draft.play.prepared.filter(k=>k!==id)
  changed=true
  const next=take?document.activeElement?.closest('[data-act="take"]')?.parentElement:null
  const index=next?Array.from(next.parentElement.children).indexOf(next):-1
  redraw()
  const rows=main.querySelectorAll('.pick-list [data-act="take"]')
  const target=index<0?null:rows[Math.min(index,rows.length-1)]
  if(next)(target||$('#find-'+kind))?.focus({preventScroll:true})
}
function complete(){
  const stats=calculate(draft,R)
  if(stats.pending?.length)throw Error(stats.pending[0])
  adaptPlay(draft,stats,books)
  validatePrepared(draft,stats,books)
  return stats
}
async function goToStep(n){
  if(n>0&&!draft.name.trim()){
    step=0
    redraw('#name')
    throw Error('Укажите имя персонажа.')
  }
  if(n===6){
    if(draft.skills.length!==R.classes[draft.classId].skillCount){
      step=3;redraw();scrollTo(0,0)
    }
    try{complete()}catch(err){
      if(draft.skills.length===R.classes[draft.classId].skillCount&&step!==5){step=4;redraw();scrollTo(0,0)}
      throw err
    }
    if(canStore())await request('/preview','POST',{data:draft})
  }
  step=n
  redraw()
  scrollTo(0,0)
}
function navigate(hash){
  if(location.hash===hash) route()
  else location.hash=hash
}
async function route(){
  if(changed && lastRoute!==location.hash && !confirm('Покинуть страницу и потерять несохранённые изменения?')){
    history.replaceState(null,'',lastRoute)
    return
  }
  lastRoute=location.hash
  const current=++routeId
  dialog.close()
  changed=false
  pendingSave=false
  draft=null; editing=null; details=null; libraryData=null; tab=0; step=0
  packQueries={}
  packView='gear'
  const [to,arg,section,pane]=location.hash.slice(1).split('/')
  page=to||'home'
  const id=/^\d+$/.test(arg)?Number(arg):-1
  try {
    const [fresh]=await Promise.all([request('/session'),loadBooks()])
    if(current!==routeId) return
    if(lastOwner!==fresh.user?.id)clearNotes()
    lastOwner=fresh.user?.id
    session=fresh
    setPortraitUser(session.user)
    initRules(session.rules)
    let html
    if(page==='treasure')html=treasurePage()
    else if(page==='catalog')html=catalog(session.user)
    else if(page==='legal')html=legal()
    else if(page==='mine'||page==='queue'){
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
        draft=upgrade(structuredClone(editing.data))
        if(['0','1','2','3','4','5'].includes(section))step=Number(section)
        if(step===4&&pane==='raise'&&Object.keys(draft.build.levels).length===1&&draft.build.levelOrder.length<20){
          addLevel(draft,draft.classId);changed=true
        }
        if(step===4&&pane==='lower'&&draft.build.levelOrder.length>1&&confirm('Убрать последний уровень и его выборы в редакторе? Для записи потребуется сохранить изменения.')){
          undoLevel(draft);changed=true
        }
        if(step===5 && ['items','spells'].includes(pane))packView=pane
      }else{
        draft=newBuild(template(page==='preset'&&presets[id]?id:0))
        if(page==='new'){
          draft.name=''
          if(Object.hasOwn(R.classes,arg)){
            draft.classId=arg
            recommend(draft)
            newBuild(draft)
          }
        }
      }
      let stats=null
      problem=''
      try{stats=calculate(draft,R)}catch(err){problem=err.message}
      html=builder(draft,step,editing,stats,problem,packView)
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
    if(page==='treasure')mountTreasure(main)
    document.title=(page==='home'?'Мастерская персонажей':main.querySelector('h1')?.textContent||'Персонаж')+' · CCL'
  }catch(err){
    if(current!==routeId)return
    if(session)nav()
    main.innerHTML=`<div class="wrap page"><div class="panel empty"><h2>Не удалось открыть раздел</h2><p>${esc(err.message)}</p>
      <div class="actions"><a href="#home" class="btn secondary">На главную</a><button class="primary" data-act="refresh">Повторить</button></div></div></div>`
  }
  scrollTo(0,0)
  main.focus({preventScroll:true})
  if(page==='edit' && section==='3') $('.skill-options button')?.focus({preventScroll:true})
}
function filterLibrary(){
  const q=$('#query').value.trim().toLowerCase(), status=$('#filter')?.value
  const cards=libraryData.cards.filter(c=>(!status||status===c.status)&&[c.data.name,title(c.data),c.owner].join(' ').toLowerCase().includes(q))
  $('#library').innerHTML=cardList(cards,page==='queue',!!(q||status))
}
function choose({field,value}){
  if(draft[field]===value)return
  const old=draft[field]
  draft[field]=value
  if(field==='classId'){
    try{changePrimary(draft,old)}catch(e){draft[field]=old;throw e}
  }
  if(field==='classId'||field==='backgroundId')recommend(draft,field==='classId')
  if(field==='speciesId')setSpecies(draft)
  if(field==='backgroundId'){
    const b=draft.build,sp=R.species[draft.speciesId],bg=R.backgrounds[value]
    if(b.originFeat===bg.featId&&!R.originFeats[b.originFeat].repeatable)
      b.originFeat=sp.featOptions.find(k=>k!==bg.featId)||''
  }
  changed=true
  redraw(`[data-field="${field}"][data-value="${value}"]`)
}
function skill(value){
  if(draft.skills.includes(value))draft.skills=draft.skills.filter(k=>k!==value)
  else{
    if(draft.build.speciesSkill===value||draft.build.extraSkills.includes(value)||Object.values(draft.build.multiclassSkills).flat().includes(value))throw Error('Этот навык уже получен из другого источника.')
    if(draft.skills.length>=R.classes[draft.classId].skillCount)throw Error('Снимите отметку с одного навыка, чтобы выбрать другой.')
    draft.skills.push(value)
  }
  changed=true
  redraw(`[data-value="${value}"]`)
}
async function persist(data,original=null){
  const result=await request(original?'/characters/'+original.id:'/characters',original?'PUT':'POST',original?{data,version:original.version}:{data})
  changed=false
  dialog.close()
  if(location.hash==='#card/'+result.card.id)await route()
  else navigate('#card/'+result.card.id)
  toast(original?'Изменения сохранены':'Черновик сохранён')
}
async function save(){
  complete()
  if(!canStore()){
    pendingSave=true
    modal(auth(false,true))
    return
  }
  await persist(draft,editing)
}
async function changeStatus(action){
  if(changed && $('#playForm'))throw Error('Сначала сохраните игровые показатели.')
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
// Store identifiers only. Local notes never leave the active tab.
const articles=[]
function showArticle(){
  const item=articles.at(-1)
  if(!item)return
  const back=articles.length>1?'<button type="button" class="link" data-act="previous-article">← Назад</button>':''
  modal(back+article(item.kind,item.id))
  dialog.scrollTop=item.scroll
  dialog.querySelector('button.close')?.focus({preventScroll:true})
}
dialog.addEventListener('close',()=>{articles.length=0;quickDraft=cart=quickCard=null})
let quickDraft=null,cart=null,quickCard=null
function requireClean(){
  if(changed)throw Error('Сначала сохраните игровые показатели.')
}
async function keepTab(d,c){
  const destination=tab,y=scrollY
  const opened=Array.from(main.querySelectorAll('details')).map(el=>el.open)
  await persist(d,c)
  if(details?.card.id!==c.id)return
  tab=destination;updateTab()
  main.querySelectorAll('details').forEach((el,i)=>{if(opened[i])el.open=true})
  scrollTo(0,y)
}
async function sheetAction(b){
  const {do:cmd,key}=b.dataset,c=details?.card
  const d=editable(c,session.user,demo)
  if(cmd==='hpPlus'||cmd==='hpMinus'){
    const f=$('#playForm'),input=f.querySelector('[name=current]')
    if(cmd==='hpPlus')input.stepUp()
    else input.stepDown()
    input.dispatchEvent(new Event('input',{bubbles:true}))
    f.closest('details').open=true
    input.focus({preventScroll:true})
    return
  }
  requireClean()
  if(cmd==='items'||cmd==='spells'){
    cart=chooser(d,calculate(d,R),cmd)
    quickCard=c
    modal(cart.html)
    return
  }
  const content=editor(d,cmd,key)
  if(content){
    quickDraft=d;quickCard=c
    modal(content)
  }else if(applyCommand(d,cmd,key))await keepTab(d,c)
}
async function saveQuick(form,data,verb){
  requireClean()
  const {do:cmd,key}=form.dataset,c=details?.card
  const fresh=editable(c,session.user,demo)
  if(cmd!=='xp'&&quickCard!==c)throw Error('Откройте редактирование заново.')
  const d=cmd==='cart'?cart.apply(data):cmd==='languages'?quickDraft:fresh
  if(cmd!=='cart'&&cmd!=='languages'&&!applyCommand(d,cmd,key,data,verb))return
  await keepTab(d,c)
}

async function act(b){
  const {act:a,index,value}=b.dataset
  if(cart&&dialog.open&&dialog.contains(b)){
    if(a==='take'||a==='cart-minus')return cart.update(b)
    if(a==='article')return cart.inspect(b)
  }
  switch(a){
  case 'sheet':return sheetAction(b)
  case 'wallet-add':case 'wallet-spend':handleWalletAction(b);changed=true;break
  case 'article':
    if(!dialog.open)articles.length=0
    if(articles.length)articles.at(-1).scroll=dialog.scrollTop
    articles.push({kind:b.dataset.kind,id:b.dataset.id,scroll:0})
    if(articles.length>32)articles.shift()
    showArticle()
    break
  case 'previous-article':articles.pop();showArticle();break
  case 'local-text':if(session.user&&!demo)modal(localDialog());break
  case 'clear-text':clearNotes();dialog.close();toast('Личные пояснения удалены из памяти вкладки');break
  case 'more':bookSearch(Number(b.dataset.offset));$('#category').scrollIntoView({block:'center'});break
  case 'level':addLevel(draft,b.dataset.id);changed=true;redraw();break
  case 'undoLevel':
    if(confirm('Удалить последний уровень и связанные с ним повышения и выборы?')){
      undoLevel(draft);changed=true;redraw()
    }
    break
  case 'pack-view':
    if(step===5&&value!==packView&&['gear','items','spells'].includes(value)){
      packView=value
      redraw('[data-act=pack-view][data-value="'+value+'"]')
    }
    break
  case 'take':case 'drop':setItem(b.dataset.kind,b.dataset.id,a==='take');break
  case 'rest-short':case 'rest-long':{
    const f=$('#playForm')
    if(!f.reportValidity())return
    const d=readPlay(details.card.data,new FormData(f),a)
    f.parentElement.innerHTML=playPanel(d,calculate(d,R),false)
    refreshTrackers(d,calculate(d,R))
    $('#restNote').textContent='Отдых учтён. Сохраните показатели.'
    changed=true
    break
  }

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
      setPortraitUser(null)
      clearNotes()
      changed=false; navigate('#home'); break
    case 'refresh':await route();break
    case 'tab':
      if(changed&&!confirm('Переключить вкладку без сохранения показателей?'))return
      changed=false;tab=Number(index);updateTab();break
    case 'choose':choose(b.dataset);break
    case 'skill':skill(value);break
    case 'recommended':draft.base={...R.classes[draft.classId].recommended};draft.bonus=bonusOptions(draft)[0];changed=true;redraw();break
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
async function send(form,submitter){
  const data=new FormData(form), kind=form.dataset.form
  if(kind==='quick')return saveQuick(form,data,submitter?.value)
  if(kind==='play'){
    const c=details.card
    const next=readPlay(c.data,data)
    if(!form.contains(submitter)&&submitter)return keepTab(next,c)
    const destination=tab===3||tab===4?tab:1
    await persist(next,c)
    if(details?.card.id!==c.id)return
    tab=destination;updateTab()
    const panel=$('.sheet-play')
    if(panel && destination!==1){
      panel.open=true
      panel.querySelector('summary').focus()
    }
    return
  }
  if(kind==='local-text'&&session.user&&!demo){
    const count=await readNotes(data.get('file'))
    dialog.close();toast('Добавлено пояснений · '+count);return
  }
  if(kind==='upload'){
    await persist(await readCharacter(data.get('file'),R))
    return
  }
  if(kind==='register'&&data.get('password')!==data.get('repeat'))throw Error('Пароли не совпадают.')
  await request('/'+kind,'POST',{username:data.get('username'),password:data.get('password')})
  session=await request('/session')
  setPortraitUser(session.user)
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
document.addEventListener('submit',ev=>{ev.preventDefault();run(()=>send(ev.target,ev.submitter))})
dialog.addEventListener('cancel',()=>pendingSave=false)
document.addEventListener('input',({target:t})=>{
  if(t.form?.id==='playForm'){changed=true;handleTrackerInput(t)}
  if(t.dataset.find&&t.type==='search'&&cart&&dialog.contains(t))return cart.search()
  if(t.id==='bookSearch')bookSearch()
  if(t.dataset.find&&t.type==='search')searchPack(t.dataset.find)
  if(t.id==='query')filterLibrary()
  if(t.id==='comment')$('#toast').hidden=true
  if(t.id==='name'||t.id==='notes'){
    draft[t.id]=t.value;changed=true
    if(t.id==='name' && $('#liveName'))$('#liveName').textContent=t.value.trim()||'Без имени'
  }
})
document.addEventListener('change',({target:t})=>{
  if(cart&&dialog.contains(t)&&t.dataset.find)return t.tagName==='SELECT'?cart.search():undefined
  if(quickDraft&&t.closest('#languageList')&&t.dataset.build){
    try{
      choicesChanged(quickDraft,t)
      $('#languageList').innerHTML=languageOptions(quickDraft)
      $('#languageList [data-class="'+t.dataset.class+'"][data-pos="'+t.dataset.pos+'"]')?.focus({preventScroll:true})
    }catch(err){report(err)}
    return
  }
  if(t.id==='category')return bookSearch()
  if(t.dataset.find)return t.tagName==='SELECT' ? searchPack(t.dataset.find) : undefined
  if(t.dataset.build){
    try{
      choicesChanged(draft,t)
      changed=true
      redraw()
    }catch(err){report(err)}
    return
  }
  if(t.id==='filter')return filterLibrary()
  if(t.dataset.base){
    const prev=Object.keys(short).find(k=>draft.base[k]===Number(t.value))
    draft.base[prev]=draft.base[t.dataset.base]
    draft.base[t.dataset.base]=Number(t.value)
  }else if(t.id==='bonus')draft.bonus=bonusOptions(draft)[Number(t.value)]
  else if(t.id==='armor')draft.armorId=t.value
  else return
  changed=true
  redraw('#'+t.id)
})
addEventListener('beforeunload',event=>{if(changed){event.preventDefault();event.returnValue=true}})
addEventListener('hashchange',route)
route()
