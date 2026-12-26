// Optional, player-owned annotations. Never supply derived bonuses or approvals.
const slots=['head','cloak','amulet','armor','bracers','belt','boots','ring1','ring2','main1','off1','main2','off2','eyes','clothes','gloves']
const extras=['climb','fly','swim','vision','blindsight','resistances','vulnerabilities','retaliation','tools']
const kinds=['weapon','armor','gear','potion','ammo','tool','ring']
const fields=['type','damage','damageType','scaling','properties','protection','requires','effects']
const valid=ok=>{if(!ok)throw Error('Проверьте заметки, ячейки снаряжения и личные предметы.')}
function object(v,keys,exact=false){
  valid(v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))&&(!exact||Object.keys(v).length===keys.length))
}
function line(v,max,required=false){
  valid(typeof v==='string'&&[...v].length<=max&&(!required||!!v.trim())&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(v))
}
const number=(n,max,min=0)=>valid(Number.isInteger(n)&&n>=min&&n<=max)
function validateSheet(sheet,inventory){
  object(sheet,['notes','gear','active','items','extra'])
  const {notes=[],gear={},active=1,items=[],extra={}}=sheet
  object(gear,slots);object(extra,extras);number(active,2,1)
  for(const v of Object.values(extra))line(v,160)
  valid(Array.isArray(notes)&&notes.length<=40&&Array.isArray(items)&&items.length<=60)
  for(const n of notes){
    object(n,['title','body'],true);line(n.title,80,true);line(n.body,2500)
  }
  const counts=new Map(inventory.map(i=>[i.id,i.qty]))
  for(const v of items){
    object(v,['id','name','kind','qty','cp','grams',...fields],true)
    valid(typeof v.id==='string'&&/^custom_[0-9a-f]{24}$/.test(v.id)&&!counts.has(v.id)&&kinds.includes(v.kind))
    line(v.name,80,true);number(v.qty,999,1);number(v.cp,999999999);number(v.grams,9999999)
    for(const k of fields)line(v[k],k==='effects'?1000:160)
    counts.set(v.id,v.qty)
  }
  for(const set of [1,2]){
    const left=new Map(counts)
    for(const [key,id] of Object.entries(gear)){
      if(/^(main|off)/.test(key)&&!key.endsWith(String(set)))continue
      valid(left.get(id)>0)
      left.set(id,left.get(id)-1)
    }
  }
}
function reconcileGear(d){
  const sheet=d.play?.sheet
  if(!sheet?.gear)return
  const counts=new Map([...d.build.items,...(sheet.items||[])].map(i=>[i.id,i.qty]))
  for(const set of [1,2]){
    const left=new Map(counts)
    for(const key of slots){
      const id=sheet.gear[key]
      if(!id||(/^(main|off)/.test(key)&&!key.endsWith(String(set))))continue
      if(!left.get(id))delete sheet.gear[key]
      else left.set(id,left.get(id)-1)
    }
  }
}
export {validateSheet,reconcileGear,slots,extras,kinds,fields}
