import {research,date,version} from './core/research.js'
import {generatePresetDataset,parseOHLCVCSV} from './core/marketData.js'
let pool=[], source=''
const $=id=>document.getElementById(id)
const form=$('form')
for(const key of ['fee','slip','tax','min']) Object.assign(form.elements[key],{step:'0.01',min:0,max:100})
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const pct=n=>(n*100).toFixed(2)+'%'
const color=n=>'<b class="'+(n<0?'neg':'pos')+'">'+pct(n)+'</b>'
const table=(head,rows,select=false)=>'<table><thead><tr>'+head.split(' ').map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map((r,i)=>'<tr '+(select?'data-i="'+i+'"':'')+'>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
let snapshot,reports=[],errors=[],busy=false
function plot(a,b,capital){
  const data=[...a,...b,capital]
  const lo=Math.min(...data),hi=Math.max(...data),y=v=>191-172*(v-lo)/(hi-lo||1)
  const path=(arr,c)=>'<polyline fill="none" stroke="'+c+'" stroke-width="2" vector-effect="non-scaling-stroke" points="'+arr.map((v,i)=>[90+i*900/(arr.length-1),y(v)].join(',')).join(' ')+'"/>'
  return '<svg viewBox="0 0 1000 210" preserveAspectRatio="none" aria-label="样本外净值走势">'+[0,.25,.5,.75,1].map(r=>{
    const v=lo+(hi-lo||1)*r
    return '<path stroke="#283747" d="M90 '+y(v)+'H990"/><text x="0" y="'+(y(v)+5)+'" fill="#9aaec1" font-size="14">'+(v/capital).toFixed(3)+'</text>'
  }).join('')+path(b,'#91a4c7')+path(a,'#4fdfbc')+'</svg>'
}
function select(i){
  document.querySelectorAll('[data-i]').forEach((tr,k)=>tr.classList.toggle('active',k===i))
  const {code,name,result:r,bench,days,windows,audit,first}=reports[i]
  $('detail').innerHTML='<section><div class="line"><h2>'+escape(name)+' · '+code+'</h2><span><b class="pos">━ 策略</b>　━ 买入持有　/　样本外净值</span></div>'+
    plot(r.curve,bench.curve,snapshot.cfg.capital)+'<div class="line"><span>'+days[0]+'</span><span>'+days.length+' 根 · 持仓 '+pct(r.exposure)+' · 税佣 '+r.fees.toFixed(2)+' 元 · 拒单 '+r.blocked+' 次</span><span>'+days.at(-1)+'</span></div></section>'+
    '<section><h2>窗口明细 · '+windows.length+' 段</h2><p>数据始于 '+first+'　公司行动 '+audit.count+' 次　零量 '+audit.zeros+' 根　长间隔 '+audit.gaps+' 次</p>'+
    table('训练区间 EMA 训练夏普 测试区间 净收益 持有收益 超额',windows.map(w=>[w.trainFrom+' → '+w.trainTo,w.pair,w.score?.toFixed(2)??'—',w.from+' → '+w.to,color(w.ret),pct(w.bench),color(w.ret-w.bench)]))+'</section>'
}
function download(name,body){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([body],{type:'application/octet-stream'}))
  a.download='QuantPulse-'+name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
$('save').onclick=()=>download('research.json',JSON.stringify(snapshot))
$('csv').onclick=()=>{
  const rows=['code,date,signal_date,side,qty,price,commission_and_tax,cash,shares,rejection']
  for(const r of reports) for(const t of r.result.trades) rows.push([r.code,...Object.values(t)].join(','))
  download('orders.csv','\ufeff'+rows.join('\r\n'))
}
function reset(){
  reports=[]; errors=[]
  $('summary').replaceChildren()
  $('detail').replaceChildren()
  $('save').disabled=$('csv').disabled=true
  $('note').textContent=''
}
form.oninput=reset
async function run(saved){
  if(busy)return
  const cfg=Object.fromEntries(new FormData(form))
  for(const k of ['train','test','capital','fee','min','slip','tax'])cfg[k]=Number(cfg[k])
  const codes=[...new Set(cfg.codes.toLowerCase().trim().split(/[,，\s]+/))]
  reset()
  if(codes.length>20||codes.some(c=>! /^(sh|sz|bj|demo|csv)\d{6}$/.test(c))) {
    $('note').textContent='请输入 1–20 个带市场前缀的代码，例如 sh600036'
    return
  }
  busy=true
  for(const el of [...form.elements,$('load')])el.disabled=true
  snapshot={version,cfg,data:[],created:saved?.created??new Date().toISOString()}
  for(const code of codes){
    $('note').textContent='计算中 · '+code
    try{
      const d=pool.find(d=>d.code===code)
      if(!d||d.code!==code)throw Error(d?.error||'快照无此数据')
      const report=research(d,cfg)
      reports.push(report)
      snapshot.data.push(d)
    }catch(e){errors.push(code+' '+e.message)}
  }
  busy=false
  for(const el of [...form.elements,$('load')])el.disabled=false
  $('note').textContent=errors.join('　')
  if(!reports.length)return
  snapshot.cfg.codes=reports.map(r=>r.code).join(', ')
  $('save').disabled=$('csv').disabled=false
  $('summary').innerHTML=table('股票·点击切换 测试起止 净收益 基准 超额 年化 最大回撤 夏普 成交 双倍成本收益',reports.map(({name,code,result:r,bench,stress,days})=>[
    escape(name)+' '+code,days[0]+' ~ '+days.at(-1),color(r.ret),pct(bench.ret),color(r.ret-bench.ret),pct(r.annual),pct(r.dd),r.sharpe.toFixed(2),r.fills,color(stress)
  ]),true)
  $('status').textContent=source+' · '+reports.length+' 只 · 最晚 '+reports.map(r=>r.days.at(-1)).sort().at(-1)+' · '+version
  select(0)
}
$('summary').onclick=e=>{const tr=e.target.closest('[data-i]');if(tr)select(Number(tr.dataset.i))}
form.onsubmit=e=>{e.preventDefault();run()}
$('load').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0]
  if(!file)return
  e.target.value=''
  try{
    const saved=JSON.parse(await file.text())
    if(saved.version!==version||!Array.isArray(saved.data))throw Error('快照版本或格式不符')
    reset()
    for(const el of form.elements)if(el.name)el.value=saved.cfg[el.name]??''
    if(!form.checkValidity())throw Error('快照参数无效')
    pool=saved.data
    source='快照回放'
    await run(saved)
  }catch(e){$('note').textContent=e.message}
}
function dataset(d,code,name,n=d.time.length){
  if(n>30000)throw Error('单个文件最多 30000 根日线')
  const obj={assetType:'stock',adj:'raw',actions:[],code,name}
  for(const k of ['time','open','high','low','close','volume'])obj[k]=Array.from(d[k].slice(0,n))
  return obj
}
function use(items,label){
  pool=items
  source=label
  form.elements.codes.value=items.map(d=>d.code).join(', ')
  form.elements.from.value=date(Math.min(...items.map(d=>d.time[0])))
  form.elements.to.value=date(Math.max(...items.map(d=>d.time.at(-1))))
  return run()
}
$('upload').onchange=async e=>{
  const files=[...e.target.files]
  e.target.value=''
  if(!files.length)return
  try{
    if(files.length>20)throw Error('最多 20 个日线文件')
    const items=[]
    for(const f of files){
      if(f.size>6000000)throw Error('每个文件最大 6 MB')
      const text=await f.text()
      if(!/(^|,)\s*"?(vol|volume)"?\s*(,|$)/i.test(text.split('\n')[0]))throw Error('缺少 volume 列')
      const d=parseOHLCVCSV(text,f.name)
      items.push(dataset(d,'csv'+String(items.length+1).padStart(6,'0'),d.symbol))
    }
    await use(items,'本地 CSV')
  }catch(e){$('note').textContent=e.message}
}
$('import').onclick=()=>$('upload').click()
$('demo').onclick=()=>{
  form.reset()
  const times=[]
  for(let t=Date.UTC(2019,0,1);times.length<1650;t+=86400000)
    if(![0,6].includes(new Date(t).getUTCDay()))times.push(t/1000)
  use(['BTC_1H','NVDA_15M','GOLD_1H'].map((key,i)=>{
    const d=dataset(generatePresetDataset(key),'demo00000'+(i+1),'模拟 '+['A','B','C'][i],times.length)
    d.time=times
    for(const k of ['open','high','low','close'])d[k]=d[k].map(v=>v/[1000,3,100][i])
    return d
  }),'模拟日线')
}
$('demo').click()
