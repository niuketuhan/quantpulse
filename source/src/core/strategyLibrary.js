import {validateStrategy} from './aiStrategy.js';
const key='quantpulse-custom-strategies-v1';
export function readStrategies(){
  try{
    const rows=JSON.parse(localStorage.getItem(key)||'[]');
    if(!Array.isArray(rows))return [];
    return rows.slice(0,50).flatMap(r=>{
      try{
        if(typeof r.id!=='string'||!r.id.startsWith('custom-')||typeof r.name!=='string')return [];
        return [{id:r.id,name:r.name.slice(0,40),...validateStrategy(r)}];
      }catch{return []}
    });
  }catch{return []}
}
export function saveStrategy(config,name,id){
  const valid=validateStrategy(config),rows=readStrategies();
  const item={...valid,id:id||'custom-'+crypto.randomUUID(),name:String(name||'我的策略').trim().slice(0,40)||'我的策略'};
  const index=rows.findIndex(r=>r.id===item.id);
  if(index>=0)rows[index]=item;
  else {if(rows.length>=50)throw Error('最多保存 50 个策略');rows.push(item)}
  localStorage.setItem(key,JSON.stringify(rows));
  return item;
}
export function deleteStrategy(id){
  localStorage.setItem(key,JSON.stringify(readStrategies().filter(r=>r.id!==id)));
}
