import {esc,fmt,status,icon,exportCsv} from './ui.js'

const metrics={revenue:'Revenue',sold:'Packs sold',returned:'Returns'}
const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2})
const cash=n=>currency.format(n/100)
const percent=n=>n.toLocaleString('en-IN',{maximumFractionDigits:1})+'%'
const show=(k,n)=>k==='revenue'?cash(n):fmt(n)
const compact=new Intl.NumberFormat('en-IN',{notation:'compact',maximumFractionDigits:1})
const short=(k,n)=>k==='revenue'?'₹'+compact.format(n/100):compact.format(n)
const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000)+1
const label=(d,month=false)=>new Date(d).toLocaleDateString('en-GB',{timeZone:'UTC',month:'short',...(month?{year:'2-digit'}:{day:'numeric'})})
const monthStart=d=>d.slice(0,7)+'-01'
const lastYear=d=>{
  const date=new Date(monthStart(d))
  date.setUTCMonth(date.getUTCMonth()-11)
  return date.toISOString().slice(0,10)
}
const defaults=()=>({range:'12m',from:'',product:'',size:'',client:'',stock:'',pricing:'',interval:'auto',metric:'revenue',
  group:'product',limit:'5',selected:'',horizon:'14',comparison:'on'})
let filters=defaults()
const blank=()=>({sold:0,returned:0,revenue:0,unpriced:0})
function add(out,r){
  out.sold+=r.sold
  out.returned+=r.returned
  out.revenue+=r.sold*(r.price??0)
  if(r.price==null) out.unpriced+=r.sold
}
function summarize(rows){
  const out=blank()
  for(const r of rows) add(out,r)
  return out
}
function group(rows,key){
  const map=new Map()
  for(const r of rows){
    const id=key(r)
    if(!map.has(id)) map.set(id,blank())
    add(map.get(id),r)
  }
  return map
}
function compare(a,b){
  if(!b) return a?'No prior baseline':'No change'
  return (a>b?'+':'')+percent((a-b)*100/b)
}
const name=v=>v.product+' · '+v.pack
const dayNames=['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const weekday=d=>(new Date(d).getUTCDay()+6)%7
const rangeLabel=(a,b)=>a===b?a:a+' – '+b
function startFor(end,f){
  if(f.range==='12m') return lastYear(end)
  if(f.range==='mtd') return monthStart(end)
  if(f.range==='custom') return f.from>=shift(end,-365)&&f.from<=end?f.from:end
  return shift(end,1-Number(f.range))
}
export function analyze(data,options={}){
  const f={...defaults(),...options}
  const end=data.day,start=startFor(end,f),length=days(start,end)
  const prior=shift(start,-length)
  const variants=data.variants.filter(v=>(!f.product||v.product===f.product)&&(!f.size||v.pack===f.size)&&(!f.stock||status(v)===f.stock))
  const variantsById=new Map(variants.map(v=>[v.id,v]))
  const now=[],before=[]
  for(const r of data.facts){
    if(r.day<prior||r.day>end||!variantsById.has(r.variant)) continue
    if(f.client==='linked'&&!r.client||f.client==='unlinked'&&r.client||f.client.startsWith('shop:')&&f.client.slice(5)!==r.client) continue
    if(f.pricing==='priced'&&r.price==null||f.pricing==='missing'&&r.price!=null) continue
    if(r.day<start) before.push(r)
    else now.push(r)
  }
  const total=summarize(now),previous=summarize(before)
  const unit=f.interval==='auto'?(length<=14?'day':length<=91?'week':'month'):f.interval
  const key=d=>unit==='month'?monthStart(d):unit==='week'?shift(start,7*Math.floor((days(start,d)-1)/7)):d
  const buckets=new Map()
  const week=dayNames.map(title=>({title,n:0,...blank()}))
  for(let i=0;i<length;i++){
    const d=shift(start,i),id=key(d)
    if(!buckets.has(id)) buckets.set(id,{id,from:d,prev:blank(),...blank()})
    buckets.get(id).to=d
    week[weekday(d)].n++
  }
  for(const r of now){
    add(buckets.get(key(r.day)),r)
    add(week[weekday(r.day)],r)
  }
  for(const r of before) add(buckets.get(key(shift(r.day,length))).prev,r)
  const selected=buckets.get(f.selected)
  const subset=selected?now.filter(r=>key(r.day)===selected.id):now
  const groupKey=r=>({product:variantsById.get(r.variant).product,size:variantsById.get(r.variant).pack,
    pack:name(variantsById.get(r.variant)),client:r.client||'Unassigned'})[f.group]
  const ranked=[...group(subset,groupKey)].sort((a,b)=>b[1][f.metric]-a[1][f.metric])
  const clientDays=new Map()
  for(const r of now) if(r.client&&r.sold>0){
    if(!clientDays.has(r.client)) clientDays.set(r.client,new Set())
    clientDays.get(r.client).add(r.day)
  }
  const repeat=[...clientDays.values()].filter(s=>s.size>1).length
  const priorClients=new Set(before.filter(r=>r.client&&r.sold>0).map(r=>r.client))
  const inactive=[...priorClients].filter(n=>!clientDays.has(n))
  const byPack=group(now,r=>r.variant)
  const cover=variants.map(v=>{
    const sold=byPack.get(v.id)?.sold||0
    const rate=sold/length
    return {v,sold,rate,days:rate?v.stock/rate:Infinity,need:Math.max(0,Math.ceil(sold*Number(f.horizon)/length)-v.stock)}
  }).sort((a,b)=>a.days-b.days||b.need-a.need)
  return {f,start,end,prior,length,unit,now,before,variantsById,total,previous,buckets:[...buckets.values()],week,
    selected,ranked,clientDays,repeat,priorClients,inactive,cover}
}

function select(f,id,title,choices){
  const list=Array.isArray(choices)?choices:Object.entries(choices)
  return `<label>${title}<select id="insight-${id}" data-filter="${id}">${list.map(([value,text])=>`<option value="${esc(value)}" ${f[id]===value?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`
}
function controls(data,m,compactView){
  const {f,start,end}=m
  const unique=key=>[...new Set(data.variants.map(v=>v[key]))].map(k=>[k,k])
  const shops=[...new Set(data.facts.map(r=>r.client).filter(Boolean))].sort().map(n=>['shop:'+n,n])
  return `<section class="panel lens">
    <div class="toolbar"><div><h2>${rangeLabel(start,end)}</h2><small>${m.length} days · Choose the end date above</small></div>
    <div class="segments">${[['7','7 days'],['30','30 days'],['90','90 days'],['mtd','This month'],['12m','12 months'],['custom','Custom']].map(([id,title])=>`<button data-range="${id}" aria-pressed="${id===f.range}">${title}</button>`).join('')}</div></div>
    ${compactView?`<details class="report-filters" ${f.range==='custom'?'open':''}><summary>${icon('filters')} Filters ${icon('more')}</summary>`:''}
    <div class="slicers">
    ${f.range==='custom'?`<label>Start date<input type="date" min="${shift(end,-365)}" max="${end}" value="${start}" data-filter="from"></label>`:''}
    ${select(f,'product','Product',[['','All products'],...unique('product')])}
    ${select(f,'size','Pack size',[['','All sizes'],...unique('pack')])}
    ${select(f,'client','Client',[['','Everyone'],['linked','Named clients'],['unlinked','Unassigned'],...shops])}
    ${select(f,'stock','Stock at end',{'':'All stock','In stock':'In stock','Out of stock':'Out of stock'})}
    ${select(f,'pricing','Daily price',{'':'All packs',priced:'Price set',missing:'Unpriced'})}
    ${select(f,'comparison','Comparison',{on:'Prior period',off:'Off'})}
    <button data-report="reset">Reset filters</button></div>${compactView?'</details>':''}
    </section>`
}
function cards(m){
  const {total:t,previous:p,f}=m
  const card=(title,k,detail)=>`<article><small>${title}</small><strong>${show(k,t[k])}</strong><small>${detail}</small>
    ${f.comparison==='on'?`<span class="delta">${compare(t[k],p[k])} · prior ${show(k,p[k])}</span>`:''}</article>`
  const priced=t.sold-t.unpriced
  const active=new Set(m.now.filter(r=>r.sold).map(r=>r.day)).size
  return `<div class="cards report-cards">
    ${card('Gross revenue','revenue',priced?cash(t.revenue/priced)+' per priced pack':'No priced sales')}
    ${card('Packs sold','sold',fmt(active)+' selling days')}
    ${card('Packs returned','returned',t.sold?percent(100*t.returned/t.sold)+' of period sales':'No sales in period')}
    <article><small>Buying clients</small><strong>${m.clientDays.size}</strong><small>${m.repeat} bought on multiple days</small>
    ${f.comparison==='on'?`<span class="delta">${m.priorClients.size} in prior period</span>`:''}</article></div>
    <p class="hint">${f.comparison==='on'?'Prior period '+rangeLabel(m.prior,shift(m.start,-1))+' · ':''}Returns restore stock. Gross revenue uses daily prices.${t.unpriced||p.unpriced?` <b>Excluded unpriced sales: ${fmt(t.unpriced)} packs${f.comparison==='on'?' · '+fmt(p.unpriced)+' prior':''}.</b>`:''}</p>`
}
export function drivers(t,p){
  if(!t.sold||!p.sold||t.unpriced||p.unpriced) return null
  // Hold the prior blended price constant for the volume effect.
  const change=t.revenue-p.revenue
  const volume=Math.round((t.sold-p.sold)*p.revenue/p.sold)
  return {change,volume,mix:change-volume}
}
function insights(m){
  if(m.f.comparison==='off'||!m.now.length) return ''
  const effects=drivers(m.total,m.previous)
  const current=group(m.now,r=>r.variant),prior=group(m.before,r=>r.variant)
  const changes=[...new Set([...current.keys(),...prior.keys()])].map(id=>({
    title:name(m.variantsById.get(id)),delta:(current.get(id)?.sold||0)-(prior.get(id)?.sold||0)
  })).sort((a,b)=>b.delta-a.delta)
  const up=changes[0],down=changes.at(-1)
  const signed=n=>(n>0?'+':'')+cash(n)
  return `<section class="panel drivers"><div class="toolbar"><h2>What changed?</h2><small>Compared with the prior ${m.length} days</small></div>
    ${effects?`<div class="effects">
      <div>Revenue change<b>${signed(effects.change)}</b></div>
      <div>From pack volume<b>${signed(effects.volume)}</b></div>
      <div>From price & product mix<b>${signed(effects.mix)}</b></div></div>
      <p>Volume uses the prior average price. The remainder reflects price changes and which packs sold.</p>`:
      '<p>A revenue breakdown needs priced sales in both periods.</p>'}
    ${m.previous.sold?`<p>${up.delta>0?`Largest increase · <b>${esc(up.title)}</b> sold ${fmt(up.delta)} more packs. `:''}
      ${down.delta<0?`Largest decrease · <b>${esc(down.title)}</b> sold ${fmt(-down.delta)} fewer packs.`:''}</p>`:''}</section>`
}
function trend(m){
  const {f,unit,buckets,selected}=m,k=f.metric,prior=f.comparison==='on'
  const max=Math.max(1,...buckets.map(b=>Math.max(b[k],prior?b.prev[k]:0)))
  function bar(x,w,n,type){
    const height=148*n/max
    return `<rect class="${type}" x="${x}" y="${150-height}" width="${w}" height="${height}" rx="2"/>`
  }
  return `<section class="panel report">
    <div class="toolbar"><h2>${metrics[k]} by ${unit}</h2>
    <div class="segments">${Object.entries(metrics).map(([id,title])=>`<button data-metric="${id}" aria-pressed="${k===id}">${title}</button>`).join('')}</div>
    ${select(f,'interval','Group by',{auto:'Automatic',day:'Daily',week:'7-day blocks',month:'Monthly'})}</div>
    <p><span class="key now"></span>Selected period ${prior?'<span class="key prior"></span>Prior period, aligned by elapsed days':''} · Select a bar to explore its product and client mix.</p>
    <div class="plot"><div class="bars">${buckets.map(b=>{
      const title=rangeLabel(b.from,b.to)+' · '+show(k,b[k])+(prior?' / '+rangeLabel(shift(b.from,-m.length),shift(b.to,-m.length))+' · '+show(k,b.prev[k]):'')
      return `<button class="month" data-month="${b.id}" aria-pressed="${selected===b}" aria-label="${title}" title="${title}">
        <span>${short(k,b[k])}</span><svg width="100%" height="150" viewBox="0 0 48 150" preserveAspectRatio="none" aria-hidden="true">
        ${prior?bar(3,19,b.prev[k],'prior'):''}${bar(prior?24:6,prior?21:36,b[k],'now')}</svg>
        <span>${label(b.from,unit==='month')}</span></button>`
    }).join('')}</div></div>
    ${selected?`<div class="focus-row"><b>${rangeLabel(selected.from,selected.to)}</b> ${cash(selected.revenue)} · ${fmt(selected.sold)} sold · ${fmt(selected.returned)} returned
      ${prior?' · '+compare(selected[k],selected.prev[k])+' vs prior':''}<button data-month="all">Clear selection</button></div>`:''}
    </section>`
}

function ranking(m){
  const {f,ranked,selected}=m,k=f.metric
  const total=selected||m.total
  const best=ranked.filter(([,v])=>v[k]>0)
  let running=0,count=0
  for(const [,v] of best){
    if(running>=total[k]*.8) break
    running+=v[k]
    count++
  }
  return `<section class="panel breakdown">
    <div class="toolbar"><div><h2>${metrics[k]} mix</h2><small>${selected?rangeLabel(selected.from,selected.to):'Entire filtered period'}</small></div>
    ${select(f,'group','Rank by',{product:'Product',pack:'Product & size',size:'Pack size',client:'Client'})}
    ${select(f,'limit','Show',{'5':'Top 5','10':'Top 10',all:'All'})}</div>
    ${best.length?`<p class="finding">The top ${count} of ${best.length} account for <b>${percent(100*running/total[k])}</b> of ${metrics[k].toLowerCase()}.</p>
      ${best.slice(0,f.limit==='all'?best.length:Number(f.limit)).map(([title,v])=>`<div class="rank">
        <span>${esc(title)}</span><b>${show(k,v[k])}</b>
        <meter min="0" max="${total[k]}" value="${v[k]}" aria-label="Share of ${metrics[k]}"></meter><small>${percent(100*v[k]/total[k])}</small>
        <small>${cash(v.revenue)} · ${fmt(v.sold)} sold · ${fmt(v.returned)} returned</small>
      </div>`).join('')}`:'<p class="empty">No values for this metric. Try another measure or a wider date range.</p>'}
  </section>`
}
function patterns(m){
  const k=m.f.metric,avg=r=>r.n?r[k]/r.n:0
  const sorted=m.week.filter(r=>r.n).sort((a,b)=>avg(b)-avg(a))
  const best=sorted[0],max=avg(best)
  const highlight=group(m.now,r=>r.day)
  const peak=[...highlight].sort((a,b)=>b[1][k]-a[1][k])[0]
  return `<section class="panel breakdown"><div class="toolbar"><div><h2>Weekday pattern</h2><small>Average ${metrics[k].toLowerCase()} per calendar day</small></div></div>
    <p class="finding">${max?`Peak day <b>${peak[0]}</b> · ${show(k,peak[1][k])}`:'No recorded activity for this metric.'}</p>
    ${m.week.map(r=>`<div class="weekday"><b>${r.title}</b><meter min="0" max="${max||1}" value="${avg(r)}" aria-label="${r.title} average"></meter><span>${r.n?show(k,avg(r)):'—'}</span></div>`).join('')}
    <p class="finding">${m.length<28?'Short sample. Compare at least four weeks for a steadier pattern.':'Includes days with no entries as zero.'}</p></section>`
}
function actions(m){
  const {f,cover,now,total}=m
  const needed=cover.filter(x=>x.need>0),slow=cover.filter(x=>x.v.stock&&!x.sold)
  const linked=now.reduce((n,r)=>n+(r.client?r.sold:0),0)
  const risk=cover.filter(r=>r.sold)
  const recent=[...group(now.filter(r=>r.client),r=>r.client)].filter(([,r])=>r.sold).sort((a,b)=>b[1].revenue-a[1].revenue)
  return `<div class="report-grid">
    <section class="panel breakdown"><div class="toolbar"><div><h2>Stock cover</h2><small>Based on daily sales across the full period</small></div>
    ${select(f,'horizon','Target cover',{'7':'7 days','14':'14 days','30':'30 days','60':'60 days'})}</div>
    ${f.client||f.pricing?'<p class="finding">Choose all clients and all prices to estimate cover against full demand.</p>':
      `<p class="finding">${needed.length?`<b>${fmt(needed.reduce((n,x)=>n+x.need,0))} packs</b> across ${needed.length} sizes would bring stock to ${f.horizon} days at this pace.`:'No shortfall at the selected pace.'}</p>
      ${risk.map(({v,days,need,rate})=>`<div class="transaction"><div>${esc(name(v))}<small>${fmt(v.stock)} left · ${fmt(rate)} sold/day</small></div><b>${days.toFixed(1)} days${need?' · +'+fmt(need):''}</b></div>`).join('')}
      ${slow.length?`<details><summary>${slow.length} stocked sizes with no sales ${icon('more')}</summary><div class="detail">${slow.map(x=>`<p>${esc(name(x.v))} · ${fmt(x.v.stock)} on hand</p>`).join('')}</div></details>`:''}
      <p class="finding">Uses end-date stock and average gross units sold. Missing days count as zero. Future receipts, returns and seasonal changes are excluded.</p>`}
    </section>
    <section class="panel breakdown"><div class="toolbar"><h2>Retailer activity</h2></div>
      <p class="finding">${total.sold?`<b>${percent(100*linked/total.sold)}</b> of packs sold are linked to retailers. ${fmt(total.sold-linked)} unassigned.`:'No packs sold in this period.'}</p>
      ${f.comparison==='on'&&m.inactive.length?`<details><summary>${m.inactive.length} prior buyers with no sales this period ${icon('more')}</summary><div class="detail">${m.inactive.map(n=>`<p>${esc(n)}</p>`).join('')}</div></details>`:''}
      ${recent.map(([n,r])=>`<div class="transaction"><div>${esc(n)}<small>${m.clientDays.get(n).size} buying days · ${fmt(r.sold)} packs</small></div><b>${cash(r.revenue)}</b></div>`).join('')}
    </section></div>`
}
export function dashboard(data,compactView=false){
  if(!data.facts) return '<p>Loading analysis…</p>'
  const m=analyze(data,filters)
  return `<div class="insights">${controls(data,m,compactView)}${cards(m)}
    ${!m.now.length?'<p class="finding">No matching sales or returns. Change the date range or reset the filters.</p>':''}
    ${trend(m)}${insights(m)}<div class="report-grid">${ranking(m)}${patterns(m)}</div>${actions(m)}
    <div class="toolbar"><small>Saved sales and returns only · Includes corrections</small><button data-report="csv">${icon('export')} Export filtered data</button></div></div>`
}
export function csv(m){
  const rows=[['Date','Product','Pack','Client','Sold','Returns','Price INR','Gross INR','Unpriced sold']]
  for(const r of [...m.now].sort((a,b)=>a.day.localeCompare(b.day))){
    const v=m.variantsById.get(r.variant)
    rows.push([r.day,v.product,v.pack,r.client||'Unassigned',r.sold,r.returned,r.price==null?'':(r.price/100).toFixed(2),
      r.price==null?'':(r.sold*r.price/100).toFixed(2),r.price==null?r.sold:0])
  }
  return rows.map(row=>row.map(x=>{
    const s=String(x)
    return '"'+(/^[\s]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
  }).join(',')).join('\r\n')
}
export function updateReport(data,d){
  if(d.report==='csv'){
    const m=analyze(data,filters)
    exportCsv(`sales-${m.start}-${m.end}.csv`,csv(m))
    return false
  }
  if(d.report==='reset') filters=defaults()
  if(d.range){
    filters.from=startFor(data.day,filters)
    filters.range=d.range
  }
  if(d.filter) filters[d.filter]=d.value
  if(d.metric) filters.metric=d.metric
  if(d.month) filters.selected=d.month==='all'||filters.selected===d.month?'':d.month
  if(d.range||['from','interval'].includes(d.filter)||d.report==='date') filters.selected=''
  return true
}
