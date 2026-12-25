import {R,sign} from './model.js'
import {upgrade} from './advancement.js'
import {books,ref,circle} from './knowledge.js'
import {resourceList,rest,validatePlay} from './play.js'
import {calculate,validatePrepared} from './demo.js'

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
  const n=k=>Number(form.get(k))
  p.damage=s.hp-n('current');p.tempHp=n('tempHp');p.xp=n('xp')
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

export { playPanel,readPlay }
