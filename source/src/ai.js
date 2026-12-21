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
          {role:'system',content:'你是自然语言策略配置生成器。用户可以用口语描述，也可以只说“帮我写一个能赚钱的策略”“稳健一点”“追涨”“低买高卖”。请主动从下列四类策略选择最贴近的一种，补全未指定的合理参数，必须返回可执行配置。宽泛或缺少参数不应拒绝。无法精确表达的要求用最接近的策略近似，并在说明中列出假设和未实现条件。不得保证收益。仅输出 JSON，不生成代码，不添加引擎不支持的字段。格式 {"strategyId":"...","params":{},"explanation":"中文说明参数、信号、选择理由、假设与限制"}。严格遵守范围与步长，双均线慢线至少比快线大2。默认可选双EMA趋势跟踪。规格 '+JSON.stringify(schema)},
          {role:'user',content:description}
        ]})});
      if(!response.ok)throw Error('接口返回 HTTP '+response.status+'，请检查地址、密钥、配额和模型');
      const data=await response.json();
      const parsed=parseStrategy(data.choices?.[0]?.message?.content,description);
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
