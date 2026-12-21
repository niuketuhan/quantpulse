import {parseStrategy,validateStrategy,schema,storageKey} from './core/aiStrategy.js';
import {STRATEGY_DEFS} from './core/backtestEngine.js';
const $=id=>document.getElementById(id);
let result=null,controller=null;
function clear(){result=null;$('preview').hidden=true;$('message').textContent=''}
function show(x,label){
  result=validateStrategy(x);
  $('name').textContent=STRATEGY_DEFS[result.strategyId].name;
  $('explanation').textContent=result.explanation;
  $('json').textContent=JSON.stringify(result,null,2);
  $('preview').hidden=false;$('message').textContent=label;
}
for(const id of ['prompt','endpoint','key','model'])$(id).addEventListener('input',clear);
$('demo').onclick=()=>show({strategyId:'dual_ma',params:{fast:10,slow:60},explanation:'离线示例：10 EMA 上穿 60 EMA 买入，下穿卖出，下一根开盘成交。'},'离线示例，未调用 AI API');
$('generate').onclick=async()=>{
  clear();
  try{
    const endpoint=new URL($('endpoint').value);
    if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.hash||endpoint.search)throw Error('API 地址须为 HTTPS，不含账号、查询参数或片段');
    const model=$('model').value.trim(),description=$('prompt').value.trim();
    if(!model||!description)throw Error('请填写模型 ID 和策略描述');
    if(description.length>2000)throw Error('描述最多 2000 字');
    controller=new AbortController();
    const timer=setTimeout(()=>controller?.abort(),90000);
    $('generate').disabled=$('demo').disabled=true;$('cancel').disabled=false;
    for(const id of ['prompt','endpoint','key','model'])$(id).disabled=true;
    $('message').textContent='正在生成…';
    try{
      const token=$('key').value.trim();
      const response=await fetch(endpoint.href,{method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,
        headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
        body:JSON.stringify({model,messages:[
          {role:'system',content:'你是策略配置生成器。仅输出 JSON，不生成代码。严格遵循下列四类策略的现有信号语义与参数范围、步长，不添加风控或组合条件。如果用户要求无法表达，输出 {"unsupported":true}。格式 {"strategyId":"...","params":{},"explanation":"用中文准确说明信号、参数和限制"}。双均线慢线至少比快线大2。规格 '+JSON.stringify(schema)},
          {role:'user',content:description}
        ]})});
      if(!response.ok)throw Error('接口返回 HTTP '+response.status+'，请检查地址、密钥、配额和模型');
      const data=await response.json();
      const parsed=parseStrategy(data.choices?.[0]?.message?.content);
      if(!controller.signal.aborted)show(parsed,'已生成，请核对参数与描述后应用。');
    }finally{clearTimeout(timer)}
  }catch(e){$('message').textContent=e.name==='AbortError'?'请求已取消或超过 90 秒':e instanceof TypeError?'请求失败，请检查接口网络及 CORS 配置':e.message}
  finally{controller=null;$('generate').disabled=$('demo').disabled=false;$('cancel').disabled=true;for(const id of ['prompt','endpoint','key','model'])$(id).disabled=false}
};
$('cancel').onclick=()=>controller?.abort();
$('apply').onclick=()=>{if(result){sessionStorage.setItem(storageKey,JSON.stringify(validateStrategy(result)));location.href='./index.html'}};
$('download').onclick=()=>{
  if(!result)return;
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));a.download='quantpulse-strategy.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
