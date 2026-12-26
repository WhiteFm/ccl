// The same catalogue, class filters and IDs as the character builder.
import {books,article} from './knowledge.js'
import {picker,findItems} from './advancement.js'
import {esc} from './model.js'
import {changeWallet} from './session.js'

function chooser(d,s,kind){
  const gear=kind==='items',counts=new Map()
  const lookup=selector=>document.querySelector('#dialog '+selector)
  const price=id=>books.items[id].price
  const cost=()=>[...counts].reduce((a,[id,n])=>a+Math.round(price(id)*100)*n,0)
  const html=`<h2 id="modalHeading">${gear?'Добавить предметы':'Добавить заклинания'}</h2>
    <div class="cart-view">${picker(d,s,kind)}<div class="cart-info" aria-live="polite"></div></div>
    <form data-form="quick" data-do="cart"><div class="cart-picks"></div><p class="error" role="alert"></p>
    <button class="primary" type="submit" disabled>Добавить</button></form>`
  function search(){
    lookup('#results-'+kind).innerHTML=findItems(d,s,kind,lookup('#find-'+kind).value,lookup('#filter-'+kind).value)
  }
  function inspect(b){lookup('.cart-info').innerHTML=article(b.dataset.kind,b.dataset.id)}
  function update(b){
    const id=b.dataset.id
    if(!Object.hasOwn(books[kind],id))throw Error('Запись не найдена.')
    let n=(counts.get(id)||0)+(b.dataset.act==='take'?1:-1)
    if(!gear&&n>1)n=1
    if(n>999)throw Error('Не более 999 экземпляров.')
    if(n>0)counts.set(id,n)
    else counts.delete(id)
    const total=gear&&[...counts.keys()].every(id=>Number.isFinite(price(id)))?cost():null
    lookup('.cart-picks').innerHTML=[...counts].map(([key,v])=>`<div class="pair"><span>${esc(books[kind][key].name)}</span><b>× ${v}
      <button class="link" type="button" aria-label="Убрать ${esc(books[kind][key].name)}" data-act="cart-minus" data-id="${key}">−</button></b></div>`).join('')+
      (gear&&counts.size?`<small>${total===null?'Цена известна не для всех вещей':'По справочнику · '+(total/100).toLocaleString('ru-RU')+' зм'}</small>`:'')+
      (total>0?'<label class="inline"><input name="pay" type="checkbox">Списать из кошелька</label>':'')
    lookup('form[data-form=quick] button[type=submit]').disabled=!counts.size
    lookup('.error').textContent=''
  }
  function apply(form){
    if(!counts.size)throw Error('Сначала сделайте выбор.')
    for(const [id,qty] of counts)d.build[kind].push(gear?{id,qty,attuned:false}:id)
    try{
      if(gear&&form.has('pay')){
        const n=Math.round(s.gold*100)
        const wallet=d.play.wallet||{gp:Math.floor(n/100),sp:Math.floor(n%100/10),cp:n%10,ep:0,pp:0}
        d.play.wallet=changeWallet(wallet,'cp',cost(),true)
      }
      return structuredClone(d)
    }finally{
      d.build[kind].splice(-counts.size)
      if(gear){if(oldWallet)d.play.wallet=oldWallet;else delete d.play.wallet}
    }
  }
  const oldWallet=d.play.wallet
  return {html,search,update,apply,inspect}
}
export {chooser}
