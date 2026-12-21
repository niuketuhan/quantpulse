import {STRATEGY_DEFS} from './backtestEngine.js';
export const storageKey='quantpulse-ai-strategy-v1';
export const schema=Object.fromEntries(Object.entries(STRATEGY_DEFS).map(([id,d])=>[id,{description:d.summary,params:d.params}]));
export function validateStrategy(x){
  if(!x||typeof x!=='object'||Array.isArray(x))throw Error('策略必须是 JSON 对象');
  if(x.unsupported)throw Error('当前引擎不支持该描述，请改用均线交叉、布林回归、RSI反转或网格。');
  const d=Object.hasOwn(STRATEGY_DEFS,x.strategyId)&&STRATEGY_DEFS[x.strategyId];
  if(!d||!x.params||typeof x.params!=='object')throw Error('策略类型或参数无效');
  const params={};
  if(Object.keys(x.params).some(k=>!d.params.some(p=>p.key===k)))throw Error('包含不支持的参数');
  for(const p of d.params){
    const v=x.params[p.key];
    if(!Number.isFinite(v)||v<p.min||v>p.max||Math.abs(v/p.step-Math.round(v/p.step))>1e-6)throw Error('参数越界或步长不符 '+p.key);
    params[p.key]=v;
  }
  if(x.strategyId==='dual_ma'&&params.fast>params.slow-2)throw Error('慢线至少比快线大 2');
  if(typeof x.explanation!=='string'||x.explanation.length>2000)throw Error('缺少有效策略说明');
  return {strategyId:x.strategyId,params,explanation:x.explanation};
}
export function parseStrategy(text){
  if(typeof text!=='string'||text.length>12000)throw Error('模型输出为空或过长');
  return validateStrategy(JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'')));
}
