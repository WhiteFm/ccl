import {R,sign,esc} from './model.js'
import {upgrade} from './advancement.js'
import {books,ref,circle} from './knowledge.js'
import {resourceList,rest,validatePlay,coinValues,maxCoins,conditionIds} from './play.js'
import {calculate,validatePrepared} from './demo.js'

const currencies={gp:['ЗМ','Золотые'],cp:['ММ','Медные'],sp:['СМ','Серебряные'],ep:['ЭМ','Электрумовые'],pp:['ПМ','Платиновые']}
const coinKeys=Object.keys(coinValues)
const totalCopper=w=>coinKeys.reduce((n,k)=>n+coinValues[k]*w[k],0)
const walletTotal=w=>(totalCopper(w)/100).toLocaleString('ru-RU')+' зм'
function startingCoins(gold){
  const n=Math.round(gold*100)
  return {gp:Math.floor(n/100),sp:Math.floor(n%100/10),cp:n%10,ep:0,pp:0}
}
function trackerSave(readOnly){
  return readOnly?'':'<button type="submit" class="secondary tracker-save" form="playForm">Сохранить показатели</button>'
}
function combatTrackers(d,s,readOnly=false){
  const p=d.play||{},active=p.conditions||[],down=p.damage===s.hp
  const attr=`form="playForm" ${readOnly?'disabled':''}`
  const toggle=(name,id,checked)=>`<div class="tracker-row">
    <input type="checkbox" ${attr} name="${name}" value="${id}" aria-label="${esc(books.terms[id].name)}" ${checked?'checked':''}>
    ${ref('terms',id)}</div>`
  const marks=(key,title)=>`<div class="death-ticks"><span>${title}</span>${[1,2,3].map(i=>
    `<input type="checkbox" form="playForm" name="${key}" value="${i}" aria-label="${title} · ${i} из 3"
      ${p.deathSaves?.[key]>=i?'checked':''} ${readOnly||!down?'disabled':''}>`).join('')}</div>`
  return `<div class="combat-trackers">
    <input type="hidden" ${attr} name="combatTrackers" value="1">
    ${toggle('heroicInspiration','heroic_inspiration',p.heroicInspiration)}
    <h3>${ref('terms','death_save','Спасброски от смерти')} <small>при 0 ОЗ</small></h3>
    ${marks('successes','Успехи')}${marks('failures','Провалы')}
    <details><summary>Активные состояния · <span data-condition-count>${active.length+(p.exhaustion?1:0)}</span></summary>
      <div class="conditions-grid">${conditionIds(books).map(id=>toggle('conditions',id,active.includes(id))).join('')}</div>
      <div class="tracker-row">${ref('terms','exhaustion')}<label class="inline">Степень
        <input type="number" ${attr} name="exhaustion" value="${p.exhaustion||0}" min="0" max="6" step="1" required></label></div>
      <small>Эффекты состояний учитывайте вручную.</small>
    </details>
    ${trackerSave(readOnly)}
  </div>`
}
function walletControls(d,s,readOnly=false){
  const w=d.play?.wallet||startingCoins(s.gold),attr=`form="playForm" ${readOnly?'disabled':''}`
  return `<details class="wallet-controls">
    <summary>Кошелёк · <span data-wallet-total aria-live="polite">${walletTotal(w)}</span></summary>
    <input type="hidden" ${attr} name="walletList" value="${d.play?.wallet?'current':'initial'}">
    <div class="wallet-grid">${coinKeys.map(k=>`<label title="${currencies[k][1]} монеты">${currencies[k][0]}
      <input type="number" ${attr} name="wallet-${k}" aria-label="${currencies[k][1]} монеты" required min="0" max="${maxCoins}" step="1" value="${w[k]}"></label>`).join('')}</div>
    ${readOnly?'':`<div class="wallet-actions">
      <input type="number" data-wallet-amount aria-label="Количество монет" placeholder="0" min="1" max="${maxCoins}" step="1">
      <select data-wallet-unit aria-label="Вид монет">${coinKeys.map(k=>
        `<option value="${k}">${currencies[k][0]}</option>`).join('')}</select>
      <button type="button" class="secondary" data-act="wallet-add" aria-label="Добавить монеты" title="Добавить монеты">+</button>
      <button type="button" class="secondary" data-act="wallet-spend" aria-label="Потратить монеты со сдачей" title="Потратить со сдачей">−</button>
    </div>`}
    <details><summary>Стартовое золото · ${s.gold} зм</summary>
      <p>${esc(s.goldReason)}</p><small>Из золота вычитается только стартовая защита.</small></details>
    ${trackerSave(readOnly)}
  </details>`
}
function readWallet(form){
  return Object.fromEntries(coinKeys.map(k=>{
    const v=form.get('wallet-'+k),n=Number(v)
    if(!v?.trim()||!Number.isInteger(n)||n<0||n>maxCoins)throw Error('Проверьте количество монет в кошельке.')
    return [k,n]
  }))
}
function changeWallet(w,key,amount,spend){
  if(!Object.hasOwn(coinValues,key)||!Number.isInteger(amount)||amount<1||amount>maxCoins)
    throw Error('Укажите целое количество монет от 1 до '+maxCoins+'.')
  if(!spend&&w[key]+amount>maxCoins)throw Error('Слишком много монет одного вида.')
  if(!spend||w[key]>=amount)return {...w,[key]:w[key]+(spend?-amount:amount)}
  let balance=totalCopper(w)-amount*coinValues[key]
  if(balance<0)throw Error('Недостаточно монет в кошельке.')
  const result={}
  for(const k of ['pp','gp','ep','sp','cp']){
    result[k]=Math.min(maxCoins,Math.floor(balance/coinValues[k]))
    balance-=result[k]*coinValues[k]
  }
  return result
}
function handleWalletAction(button){
  const container=button.closest('.wallet-controls'),amount=container.querySelector('[data-wallet-amount]')
  const first=container.querySelector('[name="wallet-gp"]'),key=container.querySelector('[data-wallet-unit]').value
  const w=changeWallet(readWallet(new FormData(first.form)),key,Number(amount.value),button.dataset.act==='wallet-spend')
  for(const k of coinKeys)container.querySelector('[name="wallet-'+k+'"]').value=w[k]
  amount.value=''
  handleTrackerInput(first)
}
function handleTrackerInput(t){
  if(t.form?.id!=='playForm')return
  const group=t.closest('.combat-trackers')
  if(t.name==='current'){
    for(const box of document.querySelectorAll('.death-ticks input')){
      box.disabled=t.valueAsNumber!==0
      if(t.valueAsNumber>0)box.checked=false
    }
  }else if(group&&(t.name==='successes'||t.name==='failures')){
    const count=Number(t.value)-(t.checked?0:1)
    for(const box of group.querySelectorAll('[name="'+t.name+'"]'))box.checked=Number(box.value)<=count
  }else if(group&&(t.name==='conditions'||t.name==='exhaustion')){
    group.querySelector('[data-condition-count]').textContent=group.querySelectorAll('[name="conditions"]:checked').length+
      Number(group.querySelector('[name="exhaustion"]').valueAsNumber>0)
  }else if(t.name?.startsWith('wallet-')){
    const panel=t.closest('.wallet-controls'),total=panel.querySelector('[data-wallet-total]')
    panel.querySelector('[name="walletList"]').value='current'
    try{total.textContent=walletTotal(readWallet(new FormData(t.form)))}
    catch{total.textContent='Проверьте сумму'}
  }
}
function refreshTrackers(d,s,readOnly=false){
  const combat=document.querySelector('.combat-trackers')
  if(combat)combat.outerHTML=combatTrackers(d,s,readOnly)
  // Rest cannot change the wallet. Leave the open panel, fields and in-progress amount intact.
}
function readTrackers(form,p,s){
  if(form.has('combatTrackers')){
    if(form.has('heroicInspiration'))p.heroicInspiration=true
    else delete p.heroicInspiration
    const successes=form.getAll('successes').length,failures=form.getAll('failures').length
    if(successes||failures)p.deathSaves={successes,failures}
    else delete p.deathSaves
    const conditions=form.getAll('conditions')
    if(conditions.length)p.conditions=conditions
    else delete p.conditions
    const exhaustion=form.get('exhaustion')
    if(!exhaustion?.trim()||!Number.isInteger(Number(exhaustion))||Number(exhaustion)<0||Number(exhaustion)>6)throw Error('Укажите степень истощения от 0 до 6.')
    if(Number(exhaustion)!==0)p.exhaustion=Number(exhaustion)
    else delete p.exhaustion
  }
  // Other tabs can perform a long rest without rendering the combat section.
  else{
    if(form.get('restInspiration')==='1')p.heroicInspiration=true
    if(form.has('restExhaustion'))p.exhaustion=Number(form.get('restExhaustion'))
  }
  if(form.has('walletList')){
    const wallet=readWallet(form),start=startingCoins(s.gold)
    if(p.wallet||form.get('walletList')==='current'||coinKeys.some(k=>wallet[k]!==start[k]))p.wallet=wallet
  }
}

function counter(label,key,value,max,tag=''){
  return `<label>${label}<span class="meter"><input type="number" min="0" max="${max}" required step="1" value="${value}" name="${key}"><small>${tag||'из '+max}</small></span></label>`
}
function playPanel(data,stats,readOnly){
  const d=upgrade(structuredClone(data)),s=data.build?stats:calculate(d,R),p=d.play
  const next=books.classes.advancement[s.level]?.xp
  const dice=Object.entries(s.hitDice).map(([die,limit])=>
    counter('Кость к'+die.slice(1),'hit-'+die,limit-(p.hitDiceSpent?.[die]||0),limit)
  ).join('')
  const normal=s.slots.map((n,i)=>n?counter(`${i+1}-й круг`,'slot-'+i,n-p.slots[i],n):'').join('')
  const pact=s.pact.count?counter(`Договор · ${s.pact.level}-й круг`,'pact',s.pact.count-p.pactSpent,s.pact.count):''
  const uses=Object.entries(resourceList(d,s,books)).map(([key,v])=>counter(v.name+' · '+R.classes[v.id].name,key,v.limit-(p.uses[key]||0),v.limit)).join('')
  return `<h2>Игра</h2><form data-form="play" id="playForm">
    <fieldset ${readOnly?'disabled':''}>
      ${p.heroicInspiration?'<input type="hidden" name="restInspiration" value="1">':''}
      ${p.exhaustion!==undefined?`<input type="hidden" name="restExhaustion" value="${p.exhaustion}">`:''}
      <div class="build-options">${counter('Текущие ОЗ','current',s.hp-p.damage,s.hp)}
      ${counter('Временные ОЗ','tempHp',p.tempHp,9999,'ОЗ')}
      ${counter('Опыт','xp',p.xp,999999999,'XP')}</div>
      <p>${next?`${next.toLocaleString('ru-RU')} опыта для следующего уровня. Можно повысить уровень и за этап истории.`:'Достигнут 20-й уровень.'}</p>
      <h3>Осталось костей хитов</h3>
      <div class="build-options">${dice}</div>
      ${!readOnly?`<small>На коротком отдыхе уменьшите остаток выбранных костей. К каждому броску прибавьте модификатор Телосложения (${sign(s.mods.con)}). Обновите текущие ОЗ вручную, максимум — ${s.hp}.</small>`:''}
      ${uses?`<h3>Осталось применений</h3><div class="build-options">${uses}</div>`:''}
      ${normal||pact?`<h3>Осталось ячеек</h3><div class="build-options">${normal+pact}</div>`:''}
      ${d.build.spells.length?`<h3>Подготовка заклинаний</h3><input type="hidden" name="spellList" value="1">
        ${Object.entries(s.spellcasting).map(([id,c])=>`<small>${R.classes[id].name} · заговоров ${c.cantrips} · подготовка ${c.prepared}</small>`).join('')}
        ${d.build.spells.map(id=>`<div class="pack-line">${ref('spells',id)} <small>${circle(books.spells[id].level)}</small>
        <label class="inline"><input name="prepared" type="checkbox" value="${id}" ${p.prepared.includes(id)?'checked':''}>Подготовлено</label></div>`).join('')}`:''}
      ${!readOnly?`<h3>Отдых</h3><p>Короткий отдых восстанавливает ячейки договора и доступные классовые ресурсы. Долгий отдых восполняет здоровье, все кости хитов и ресурсы, снимает временные ОЗ.</p>
        <div class="actions"><button type="button" class="secondary" data-act="rest-short">Короткий отдых</button>
        <button type="button" class="secondary" data-act="rest-long">Долгий отдых</button></div>
        <p id="restNote" aria-live="polite"></p><button class="primary" type="submit">Сохранить показатели</button>`:''}
    </fieldset>
    ${!data.build&&!readOnly?'<small>При сохранении эта карточка первого уровня перейдёт в новый формат. Исходный файл JSON останется без изменений. При переходе ранее одобренной карточке понадобится новая проверка.</small>':''}
  </form>`
}
function readPlay(data,form,action){
  const d=upgrade(structuredClone(data)),p=d.play,s=calculate(d,R)
  const n=k=>Number(form.get(k)),wasDown=p.damage===s.hp
  p.damage=s.hp-n('current');p.tempHp=n('tempHp');p.xp=n('xp')
  readTrackers(form,p,s)
  if(wasDown&&p.damage<s.hp)delete p.deathSaves
  // Older saves omit the map. Only a deliberate change creates a spent counter.
  for(const [die,limit] of Object.entries(s.hitDice)){
    const raw=form.get('hit-'+die)
    if(raw===null)continue
    const left=Number(raw)
    if(raw.trim()===''||!Number.isInteger(left)||left<0||left>limit)
      throw Error(`Число оставшихся костей к${die.slice(1)} должно быть целым от 0 до ${limit}.`)
    if(left<limit)(p.hitDiceSpent??={})[die]=limit-left
    else if(p.hitDiceSpent)delete p.hitDiceSpent[die]
  }
  if(p.hitDiceSpent&&!Object.keys(p.hitDiceSpent).length)delete p.hitDiceSpent
  p.slots=s.slots.map((limit,i)=>limit-n('slot-'+i))
  p.pactSpent=s.pact.count-n('pact')
  if(form.get('spellList'))p.prepared=form.getAll('prepared')
  p.uses={}
  for(const [key,r] of Object.entries(resourceList(d,s,books)))p.uses[key]=r.limit-n(key)
  if(action)rest(d,s,books,action==='rest-long')
  validatePlay(d,s,books)
  validatePrepared(d,s,books)
  return d
}

export { playPanel,readPlay,combatTrackers,walletControls,refreshTrackers,handleTrackerInput,handleWalletAction,changeWallet }
