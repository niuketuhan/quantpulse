import { computeEMA } from './indicators.js'

export const version = 'qp-walk-1'
export const date = t => new Date(t * 1000).toISOString().slice(0,10)
export function prepare(data, cfg) {
  if(data.assetType!=='stock'||data.adj!=='raw') throw Error('仅支持未复权股票日线')
  const events = [...data.actions].sort((a,b)=>a.ex_date.localeCompare(b.ex_date))
  const bars=[]
  let j=0, gaps=0, zeros=0, count=0
  for(let i=0;i<data.time.length;i++){
    const t=data.time[i], day=date(t)
    if(day<cfg.from || day>cfg.to) continue
    const prev=bars.at(-1)
    const [o,h,l,c,v]=['open','high','low','close','volume'].map(k=>data[k][i])
    if(![t,o,h,l,c,v].every(Number.isFinite)||l<=0||v<0||l>Math.min(o,c)||h<Math.max(o,c)||prev?.day>=day)
      throw Error(day+' 日期重复、乱序或行情异常')
    if(prev && t-prev.t>7*86400) gaps++
    if(!v) zeros++
    let cash=0, bonus=0
    while(j<events.length && events[j].ex_date<=day){
      const a=events[j++]
      if(!prev) continue
      if(a.rights) throw Error(a.ex_date+' 含配股，暂不支持')
      if(![a.cash??0,a.bonus??0].every(x=>Number.isFinite(x)&&x>=0)) throw Error(day+' 公司行动异常')
      cash+=a.cash||0
      bonus+=a.bonus||0
      count++
    }
    const ref=prev?(prev.c-cash)/(1+bonus):o
    if(ref<=0) throw Error(day+' 除权参考价异常')
    bars.push({day,t,o,h,l,c,v,cash,bonus,ref,signal:prev?prev.signal*c/ref:c})
  }
  if(bars.length<cfg.train+30) throw Error('仅 '+bars.length+' 根，至少需要 '+(cfg.train+30)+' 根')
  return {bars,gaps,zeros,count}
}

// A single target per session. Portfolio and entitlements carry across test windows.
export function simulate(bars,start,end,target,cfg){
  let money=cfg.capital, shares=0, fees=0, blocked=0, peak=money, dd=0, exposure=0
  const trades=[],curve=[],returns=[]
  let last=money
  for(let i=start;i<end;i++){
    const b=bars[i]
    money+=shares*b.cash
    shares=Math.floor(shares*(1+b.bonus)+1e-4)
    const long=target(i-1)
    const side=long?1:-1
    if(long !== (shares>0)){
      const price=b.o*(1+side*cfg.slip/10000)
      const commission=q=>Math.max(cfg.min,q*price*cfg.fee/10000)
      let q=long?Math.floor(money/price/100)*100:shares
      while(long && q>0 && q*price+commission(q)>money) q-=100
      const reason=!b.v?'零成交量':b.h===b.l && side*(b.o-b.ref)>0?'单价封板代理':!q?'不足一手':''
      const tax=long?0:q*price*cfg.tax/10000
      const cost=reason?0:commission(q)+tax
      if(reason) blocked++
      else {
        money-=side*q*price+cost
        shares+=side*q
        fees+=cost
      }
      trades.push({date:b.day,signal:bars[i-1].day,side:long?'BUY':'SELL',qty:reason?0:q,price:reason?0:price,fee:cost,cash:money,shares,reason})
    }
    const value=money+shares*b.c
    if(shares) exposure++
    peak=Math.max(value,peak)
    dd=Math.min(dd,value/peak-1)
    returns.push(value/last-1)
    curve.push(value)
    last=value
  }
  const n=returns.length
  const mean=returns.reduce((a,b)=>a+b,0)/n
  const sd=Math.sqrt(returns.reduce((s,r)=>s+(r-mean)**2,0)/Math.max(1,n-1))
  return {curve,trades,fees,blocked,dd,exposure:exposure/n,sharpe:sd?mean/sd*Math.sqrt(242):0,
    ret:last/cfg.capital-1,annual:(last/cfg.capital)**(242/n)-1, fills:trades.length-blocked}
}

export function research(data,cfg){
  for(const [k,min,max] of [['train',120,3000],['test',30,1000],['capital',1000,1e10],['fee',0,100],['slip',0,100],['tax',0,100],['min',0,100]]){
    if(!Number.isFinite(cfg[k])||cfg[k]<min||cfg[k]>max||(['train','test'].includes(k)&&!Number.isInteger(cfg[k]))) throw Error('参数错误 '+k)
  }
  if(!cfg.from||!cfg.to||cfg.from>=cfg.to) throw Error('请检查日期范围')
  const {bars,...audit}=prepare(data,cfg)
  const values=bars.map(b=>b.signal)
  const ema=Object.fromEntries([5,10,20,30,60,90].map(n=>[n,computeEMA(values,n)]))
  const windows=[], targets=[]
  for(let i=cfg.train;i<bars.length;i+=cfg.test){
    const end=Math.min(i+cfg.test,bars.length)
    let best
    for(const f of [5,10,20]) for(const s of [30,60,90]){
      const target=k=>ema[f][k]>ema[s][k]
      const train=simulate(bars,Math.max(i-cfg.train,90),i,target,cfg)
      if(train.fills>=2 && (!best||train.sharpe>best.score)) best={f,s,score:train.sharpe,target}
    }
    for(let k=i-1;k<end-1;k++) targets[k]=best?.target(k)??false
    windows.push({trainFrom:bars[i-cfg.train].day,trainTo:bars[i-1].day,from:bars[i].day,to:bars[end-1].day,
      pair:best?best.f+'/'+best.s:'空仓',score:best?.score??null,start:i-cfg.train,end:end-cfg.train})
  }
  const run=(target,options=cfg)=>simulate(bars,cfg.train,bars.length,target,options)
  const result=run(k=>targets[k])
  const bench=run(()=>true)
  const stress=run(k=>targets[k],{...cfg,fee:cfg.fee*2,slip:cfg.slip*2,min:cfg.min*2})
  for(const w of windows){
    const gain=a=>a[w.end-1]/(a[w.start-1]??cfg.capital)-1
    w.ret=gain(result.curve)
    w.bench=gain(bench.curve)
  }
  return {code:data.code,name:data.name,audit,first:bars[0].day,days:bars.slice(cfg.train).map(b=>b.day),
    windows,result,bench,stress:stress.ret}
}
