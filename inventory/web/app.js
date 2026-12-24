import {dashboard,updateReport} from './analysis.js'
import {api,esc,fmt,logo,icon,options,kinds,roles,image,status,weight} from './ui.js'

const $=s=>document.querySelector(s)
const app=$('#app'), dialog=$('dialog')
let data,admin,tab='stock',day='',search='',pack='',filter='',timer,seq=0,modal,connected=true
let activation=new URLSearchParams(location.hash.slice(1)).get('setup')
history.replaceState(null,'',location.pathname)
function notice(msg){
  $('#notice').textContent=msg
  clearTimeout(timer)
  timer=setTimeout(()=>$('#notice').textContent='',4500)
}

function form(title,content,submit,save){
  modal=save
  dialog.innerHTML=`<form><div class="toolbar"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="plain" aria-label="Cancel" data-action="cancel">${icon('x')}</button></div>
    <div class="fields">${content}</div>
    <div class="foot"><p class="error" role="alert"></p><button class="primary">${submit}</button></div></form>`
  if(!dialog.open) dialog.showModal()
  dialog.scrollTop=0
}
const entries={
  sale:'Record sale',return:'Retailer return',assign_sale:'Link existing sale',assign_return:'Link existing return',
  correct_sale:'Reduce sale',correct_return:'Reduce return'
}
function addMenu(){
  const group=(title,choices)=>`<h3>${title}</h3><div class="entry-options">${choices.map(k=>`<button data-entry="${k}">${entries[k]||kinds[k]}${icon('sale')}</button>`).join('')}</div>`
  dialog.innerHTML=`<div class="toolbar"><h2 id="dialog-title">Add entry</h2><button class="plain" aria-label="Cancel" data-action="cancel">${icon('x')}</button></div>
    <div class="fields">
    ${group('Client transactions',['sale','return'])}
    ${group('Already counted in the grid',['assign_sale','assign_return'])}
    ${group('Correct a client’s totals',['correct_sale','correct_return'])}
    ${correcting()?'':group('Stock',['opening','receipt','gain','loss','damage',...(admin?['issue','unload']:[])])}
    </div>`
  dialog.showModal()
}
function entry(kind,client=''){
  const retail=Object.hasOwn(entries,kind)
  const sale=kind.endsWith('sale')
  const route=['issue','unload'].includes(kind)
  const key=crypto.randomUUID()
  const title=entries[kind]||kinds[kind]
  const description=kind.startsWith('assign_')?'Link quantities already counted today. Stock and revenue stay unchanged.':
    kind.startsWith('correct_')?'Enter the quantity to subtract from this client’s total today. This also reverses the stock change.':
    kind==='opening'?'Enter the corrected opening count. Leave other packs blank.':
    kind==='return'?'Returns add stock without reducing revenue.':
    kind==='sale'?'Enter new sales only. Use Link existing sale for packs already counted.':'Enter quantities in packs.'
  const people=data.staff.filter(u=>u.active&&u.id!==data.user.id)
  const names=data.clientNames||[]
  form(title,`<p>${description}</p>
    ${retail?`<label>Client<input required maxlength="160" list="shops" name="client" autocomplete="off" placeholder="Select or type shop name" value="${esc(client)}"></label>
      <datalist id="shops">${names.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>`:''}
    ${route?`<label>Employee<select required name="carrier"><option value="">Choose employee</option>${options(Object.fromEntries(people.map(u=>[u.id,u.name+' · '+u.username])))}</select></label>`:''}
    ${kind!=='opening'?`<label>${['gain','loss','damage'].includes(kind)?'Reason':'Note (optional)'}<input name="note" maxlength="160" ${['gain','loss','damage'].includes(kind)?'required':''}></label>`:''}
    ${Object.entries(Object.groupBy(data.variants,v=>v.product)).map(([product,items])=>`<fieldset><legend>${esc(product)}</legend><div class="quantities">
    ${items.map(v=>`<div><label>${esc(v.pack)}<input type="number" name="v${v.id}" min="0" max="1000000" inputmode="numeric" placeholder="${kind==='opening'?v.opening:0}"></label>
      ${sale&&v.price==null?`<label>Price ₹<input type="number" min="0" max="1000000" step=".01" inputmode="decimal" name="p${v.id}"></label>`:`<small>${sale?money(v.price):fmt(v.stock)+' in stock'}</small>`}</div>`).join('')}</div></fieldset>`).join('')}`,
    'Save',body=>{
      const selected=data.variants.filter(v=>kind==='opening'?body['v'+v.id]!=='':Number(body['v'+v.id])>0)
      if(!selected.length) throw Error('Enter at least one quantity.')
      const base=writeContext()
      if(kind==='opening') return api('sheet',{...base,rows:selected.map(v=>({...v,opening:Number(body['v'+v.id])}))})
      const items=selected.map(v=>({id:v.id,qty:Number(body['v'+v.id]),price:body['p'+v.id]?Math.round(Number(body['p'+v.id])*100):null}))
      if(retail) return api('entry',{...base,kind,client:body.client,note:body.note,items}).then(()=>{correction=null})
      return api('movement',{...base,request_id:key,kind,note:body.note,carrier:Number(body.carrier)||null,items})
    })
  dialog.querySelector('form').oninput=e=>{
    const body=new FormData(e.currentTarget)
    let qty=0,amount=0,missing=false
    for(const v of data.variants){
      const n=Number(body.get('v'+v.id))
      if(!n) continue
      qty+=n
      const price=v.price??(body.get('p'+v.id)?Math.round(Number(body.get('p'+v.id))*100):null)
      if(price==null) missing=true
      amount+=price*n
    }
    dialog.querySelector('.primary').textContent='Save · '+fmt(qty)+' packs'+(sale&&!missing?' · '+money(amount):'')
  }
}

function settings(v){
  form(v.product+' · '+v.pack,`
    <p>${fmt(v.warehouse)} packs in warehouse · ${fmt(v.held)} with employees</p>
    ${v.grams?'<p>Net weight · '+v.grams+' g</p>':'<label>Net grams per sachet (optional)<input type="number" name="grams" min="1" max="1000000"></label><small>Confirm the weight on the pack. This applies to all dates and cannot be edited later.</small>'}`,
    'Save settings',b=>api('variant',{id:v.id,minimum:v.minimum,grams:v.grams||Number(b.grams)||null}))
}
app.onchange=e=>{
  if(e.target.dataset.filter){
    updateReport(data,{filter:e.target.dataset.filter,value:e.target.value})
    return render()
  }
  if(e.target.dataset.row) return
  if(e.target.id==='day'){
    correction=null
    updateReport(data,{report:'date'})
    day=e.target.value===data.today?'':e.target.value
    return refresh(true)
  }
  if(e.target.id==='pack') pack=e.target.value
  if(e.target.id==='filter') filter=e.target.value
  if(tab==='stock'&&data) updateTable()
}
document.addEventListener('click',async e=>{
  const button=e.target.closest('button')
  if(!button) return
  const {tab:next,action,variant:id,toggle,remove}=button.dataset
  if(saving) return
  if(button.dataset.clearDate){buffers.delete(button.dataset.clearDate);render();return}
  if(action==='save') return saveSheet()
  if(action==='discard'){buffers.delete(data.day);correction=null;render();return refresh(true)}
  if(action==='correctDay'&&admin&&data.closed){
    return form('Correct '+data.day,`<p>Only you can edit this closed day. Stock changes carry forward. Past price changes apply only to the selected day.</p>
      <label>Reason for correction<input name="reason" required maxlength="160" placeholder="Example: Missing retailer sale"></label>`,
      'Start correction',b=>{
        if(!b.reason.trim()) throw Error('Enter a reason.')
        correction={day:data.day,reason:b.reason.trim()}
        tab='stock'
        render()
      })
  }
  if(action==='endCorrection'){correction=null;render();return}
  if(remove){
    const employee=data.staff.find(u=>u.id===Number(remove))
    return form('Delete employee account',`
      <p>Permanently delete <strong>${esc(employee.name)}</strong> and sign them out on every device? Their name and login details will be erased. Sales and stock records will remain under Deleted employee #${employee.id}.</p>
      <label>Type <strong>${esc(employee.username)}</strong> to confirm
      <input required name="username" maxlength="40" autocomplete="off"></label>`,
      'Delete permanently',body=>api('delete-staff',{id:employee.id,username:body.username}))
  }
  if(action==='add') return addMenu()
  if(button.dataset.entry) return entry(button.dataset.entry,button.dataset.client||'')
  if(button.dataset.metric||button.dataset.month||button.dataset.report||button.dataset.range){
    if(updateReport(data,button.dataset)) render()
    return
  }
  if(next){
    ++seq
    tab=next
    render()
    window.scrollTo(0,0)
    if(['clients','analysis'].includes(next)) await refresh(true)
    return
  }
  if(id) return settings(variant(Number(id)))
  if(toggle) return form('Change access','<p>Change sign-in access for '+user(Number(toggle))+'? This will end their current sessions.</p>','Confirm',()=>api('staff',{id:Number(toggle)}))
  switch(action){
    case 'cancel':dialog.close();break
    case 'today':correction=null;day='';updateReport(data,{report:'date'});refresh(true);break
    case 'retry':location.reload();break
    case 'logout':
      if(buffers.size&&!window.confirm('Sign out and discard your unsaved inventory edits?')) return
      try{await api('logout',{});buffers.clear();location.reload()}catch{notice('Could not sign out. Check connection.')}break
    case 'export':download();break
    case 'unload':return api('movement',{day:data.day,kind:'unload',carrier:Number(button.dataset.carrier),request_id:crypto.randomUUID(),items:data.holdings.filter(h=>h.carrier===Number(button.dataset.carrier)).map(h=>({id:h.variant,qty:h.packets}))}).then(()=>refresh(true)).catch(e=>notice(e.message))
    case 'addStaff':form('Add employee',credentials(true),'Create account',b=>api('staff',b));break
    case 'close':form('Close '+data.day+'?','<p>Lock sales, returns and stock for this day. Only the founder can make a correction after closing.</p>','Confirm close',()=>api('close',{day:data.day,version:data.version}));break
  }
})
dialog.onsubmit=async e=>{
  e.preventDefault()
  const button=dialog.querySelector('.primary')
  if(button.disabled) return
  button.disabled=true
  dialog.querySelector('[data-action=cancel]').disabled=true
  dialog.oncancel=e=>e.preventDefault()
  try{
    const starting=dialog.querySelector('[name=reason]')?.name==='reason'
    await modal(Object.fromEntries(new FormData(e.target)))
    dialog.close()
    if(!starting) notice('Saved')
    await refresh(true)
  }catch(err){
    if(err.status===401) return location.reload()
    dialog.querySelector('.error').textContent=err.message
    button.disabled=false
    dialog.querySelector('[data-action=cancel]').disabled=false
  }finally{dialog.oncancel=null}
}
dialog.onclose=()=>refresh(true)
const user=id=>esc(data.staff.find(u=>u.id===id)?.name??(admin?'Deleted employee #'+id:'Stock team'))
const variant=id=>data.variants.find(v=>v.id===id)
const sum=(key,list=data.variants)=>list.reduce((n,v)=>n+v[key],0)
let correction=null
const correcting=()=>admin&&data.closed&&correction?.day===data.day
const editing=()=>correcting()||(!data.closed&&data.day===data.today)
const writeContext=()=>({day:data.day,version:data.version,...(correcting()?{correction:correction.reason}:{})})
const pages=()=>({stock:'Inventory',clients:'Clients',analysis:'Analysis',activity:'Activity',...(admin?{team:'Team',close:'Day close'}:{})})
const credentials=setup=>`
  ${setup?'<label>Full name<input required name="name" maxlength="80" autocomplete="name"></label>':''}
  <label>Username<input required name="username" maxlength="40" autocomplete="username" autocapitalize="none"></label>
  <label>Password<input required name="password" type="password" maxlength="128" autocomplete="${setup?'new':'current'}-password"
  ${setup?'minlength="12" placeholder="At least 12 characters"':''}></label>`

const themeButton=`<button type="button" class="theme-button" data-theme-toggle>
  <span class="to-dark"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z"/></svg>Dark mode</span>
  <span class="to-light"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>Light mode</span>
</button>`
async function init(){
  try{
    const {user,setup}=await api('session')
    if(user) return refresh(true)
    app.innerHTML=`<main class="auth"><section><div>${themeButton}${logo}
      <p class="eyebrow">Dosi Spices · Inventory</p>
      <h1>${setup?'Set up your workspace':'Welcome back'}</h1>
      <p>${setup?'Create the founder account on this computer.':'Sign in to manage stock and record sales.'}</p>
      <form>${credentials(setup)}
      ${setup&&!activation?'<label>Setup key<input type="password" name="key" required></label><small>Use the private setup key for this workspace.</small>':''}
      <p class="error" role="alert"></p><button class="primary">${setup?'Create founder account':'Sign in'} ${icon('sale')}</button>
      </form></div></section><aside><h2>Stock &amp; sales</h2><span>Mandsaur, Madhya Pradesh</span></aside></main>`
    $('form').onsubmit=async e=>{
      e.preventDefault()
      const form=e.target
      form.querySelector('button').disabled=true
      try{
        const body=Object.fromEntries(new FormData(form))
        if(activation) body.key=activation
        await api(setup?'setup':'login',body)
        activation=null
        await refresh(true)
      }catch(err){
        form.querySelector('.error').textContent=err.message
        form.querySelector('button').disabled=false
      }
    }
  }catch{offline()}
}
function offline(){
  connected=false
  if(!data) app.innerHTML='<main><h1>Connection unavailable</h1><p>Check your connection and retry.</p><button data-action="retry">Retry</button></main>'
  else if($('#sync')) $('#sync').textContent='Offline · retrying'
}
async function refresh(force=false){
  if(!force&&tab==='stock'&&editing()&&pending()) return
  const ticket=++seq
  try{
    const response=await api('state?day='+day+'&view='+tab+'&since='+(force?'':data?.tag||''))
    if(seq!==ticket || dialog.open) return
    connected=true
    if(response.unchanged){
      if($('#sync')) $('#sync').textContent=syncLabel()
      return
    }
    if(data&&response.user.id!==data.user.id){buffers.clear();correction=null}
    data=response
    admin=data.user.role==='founder'
    render()
  }catch(err){
    if(seq!==ticket) return
    if(err.status===401) return location.reload()
    if(err.status){notice(err.message);day='';return}
    offline()
    if(data) render()
  }
}
setInterval(()=>{if(data&&!document.hidden&&!dialog.open) refresh()},5000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&data&&!dialog.open) refresh()})
const syncLabel=()=>!connected?'Offline · retrying':correcting()?'Founder correction':data.closed?'Closed':data.day!==data.today?'Past day':tab==='stock'&&pending()?'Unsaved':'Live'
function render(){
  const focused=document.activeElement.id
  const plot=document.querySelector('.plot')
  const offset=plot?.scrollWidth-plot?.clientWidth-plot?.scrollLeft
  const pos=focused==='search'?$('#search').selectionStart:0
  const title={stock:'Daily stock & sales',clients:'Clients',analysis:'Sales analysis',activity:'Daily activity',team:'Team overview',close:'Day close'}[tab]
  const me=data.user
  app.innerHTML=`<header><div class="wrap bar">
    <div class="brand">${logo}<b>Inventory</b></div>
    <nav>${Object.entries(pages()).map(([key,label])=>`<button data-tab="${key}" ${tab===key?'aria-current="page"':''}>${icon(key)}${label}${key==='stock'&&buffers.size&&tab!=='stock'?'<span class="draft-dot" aria-label="Unsaved edits"></span>':''}</button>`).join('')}</nav>
    <div class="profile">${themeButton}<i>${esc(me.name[0].toUpperCase())}</i><div><strong>${esc(me.name)}</strong><small>${roles[me.role]}</small></div>
    <button class="plain" aria-label="Sign out" title="Sign out" data-action="logout">${icon('signout')}</button></div>
    </div></header>
    <main class="wrap"><div class="title"><div><h1>${title}</h1><span class="sync ${syncLabel()==='Live'?'live':''}" id="sync">${syncLabel()}</span></div>
    <div class="actions"><input id="day" type="date" aria-label="Business date in India" max="${data.today}" value="${data.day}">
    ${day?`<button data-action="today">${buffers.has(data.today)?'Today · Unsaved edits':'Today'}</button>`:''}
    ${tab==='team'&&me.role==='founder'?`<button class="primary" data-action="addStaff">${icon('plus')}Add employee</button>`:''}
    ${admin&&data.closed&&!correcting()&&['stock','close'].includes(tab)?'<button class="primary" data-action="correctDay">Correct closed day</button>':''}
    ${correcting()?'<button data-action="endCorrection">Exit correction</button>':''}
    ${editing()&&['stock','clients','activity'].includes(tab)?`<button class="primary" data-action="add">${icon('plus')}Add entry</button>`:''}
    </div></div>
    ${({stock:overview,clients:clientView,analysis:analysisView,team,activity:historyView,close:closing})[tab]()}
    <footer>Dosi Spices · Mandsaur <span>Times shown in IST</span></footer></main>`
  if(tab==='analysis'){
    const chart=$('.plot')
    if(chart) chart.scrollLeft=chart.scrollWidth-chart.clientWidth-(offset||0)
  }
  if(tab==='clients'&&$('#findClient')) $('#findClient').oninput=e=>{
    clientSearch=e.target.value
    for(const el of document.querySelectorAll('[data-shop]')) el.hidden=!el.dataset.shop.toLowerCase().includes(clientSearch.trim().toLowerCase())
  }
  if(tab==='stock'){
    $('#pack').value=pack
    if($('#filter')) $('#filter').value=filter
    $('#search').oninput=e=>{search=e.target.value;updateTable()}
    updateTable()
  }
  if(focused&&$('#'+CSS.escape(focused))){
    $('#'+CSS.escape(focused)).focus({preventScroll:true})
    if(focused==='search') $('#search').setSelectionRange(pos,pos)
  }
}
const fields={opening:'Opening',added:'Added',sold:'Sold',returned:'Returns',adjusted:'Adjust.',price:'Price ₹'}
// Drafts live only in this signed-in page. Reports always use committed values.
const buffers=new Map()
const pending=()=>buffers.get(data.day)?.edits.size||0
const draftFor=id=>tab==='stock'&&editing()?buffers.get(data.day)?.edits.get(id):undefined
let saving=false
const money=p=>'₹'+(p/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const value=(v,k)=>k==='price'?(v.price==null?'':(v.price/100).toFixed(2)):String(v[k])
function preview(v){
  const row={...v}
  for(const [k,s] of Object.entries(draftFor(v.id)||{})){
    const valid=k==='price'?/^\d+(\.\d{0,2})?$/.test(s):/^-?\d+$/.test(s)
    row[k]=valid?(k==='price'?Math.round(Number(s)*100):Number(s)):NaN
    if(k==='price'&&!s&&v.price==null) row[k]=null
    if(row[k]<(k==='adjusted'?-1000000:0)||row[k]>(k==='price'?100000000:1000000)) row[k]=NaN
  }
  row.stock=row.opening+row.added-row.sold+row.returned+row.adjusted
  row.revenue=row.sold&&row.price==null?null:row.sold*row.price
  return row
}
function revenue(v){
  return Number.isFinite(v.revenue)?money(v.revenue):'Set price'
}
function totals(){
  const list=data.variants.map(preview)
  const total=k=>fmt(sum(k,list))
  const missing=list.some(v=>!Number.isFinite(v.revenue))
  return `<span>Sold <b>${total('sold')}</b></span><span>Returns <b>${total('returned')}</b></span><span>Stock <b>${total('stock')}</b></span><span>Day revenue <b>${missing?'Unpriced sales':money(sum('revenue',list))}</b></span>`
}
function overview(){
  const packs=[...new Set(data.variants.map(v=>v.pack))]
  return `<section class="panel"><div class="toolbar"><h2>Inventory <small id="count"></small></h2>
    <div class="tools"><label class="search">${icon('search')}<input aria-label="Search products" placeholder="Search products" type="search" value="${esc(search)}" id="search"></label>
    <select aria-label="Pack size" id="pack"><option value="">All sizes</option>${options(Object.fromEntries(packs.map(p=>[p,p])))}</select>
    <select aria-label="Stock status" id="filter"><option value="">All statuses</option><option>In stock</option><option>Out of stock</option></select>
    <button data-action="export" aria-label="Download CSV" title="Download CSV">${icon('export')}</button></div></div>
    <div id="table"></div></section>
    <div class="sheetbar"><div id="summary">${totals()}</div>
    ${editing()?`<div id="savebar" ${pending()?'':'hidden'}><button data-action="discard">Discard</button> <button class="primary" data-action="save">Save changes</button></div>`:''}</div>
    ${[...buffers].filter(([date])=>date===data.day?!editing():date!==data.today).map(([date,buffer])=>
      `<details><summary>Unsaved edits from ${date} · Day locked</summary><div class="detail">${describeDraft(buffer)}
      <button data-clear-date="${date}">Discard these edits</button></div></details>`).join('')}
    <p class="hint">Revenue = sold × price per pack. Returns restore stock. ${data.day===data.today?'A price change applies to all sales for that pack today and carries forward.':'Past price corrections apply only to the selected date.'}</p>`
}
const filtered=()=>data.variants.filter(v=>(v.product+' '+v.pack).toLowerCase().includes(search.trim().toLowerCase())&&(!pack||v.pack===pack)&&(!filter||filter===status(preview(v))))
function cell(v,k){
  const draft=draftFor(v.id)
  const raw=draft?.[k]??value(v,k)
  if(!editing()) return esc(raw||'—')
  return `<input class="cell${draft&&k in draft?' dirty':''}" data-row="${v.id}" data-key="${k}" aria-label="${esc(v.product+' '+v.pack+' '+fields[k])}" inputmode="${k==='price'?'decimal':k==='adjusted'?'text':'numeric'}" value="${esc(raw)}" placeholder="—" maxlength="10">`
}
const badge=v=>v.stock<v.held||!Number.isFinite(v.stock)?'<small role="alert">Invalid quantity</small>':`<span class="badge ${v.stock>0?'green':'red'}">${status(v)}</span>`
function updateTable(){
  const list=filtered()
  $('#count').textContent=list.length+' packs'
  $('#table').innerHTML=list.length?`<table><thead><tr><th>Product</th><th>Size</th>${Object.values(fields).map(x=>'<th>'+x+'</th>').join('')}<th>Current</th><th>Status</th><th>Revenue</th></tr></thead>
    <tbody>${list.map(v=>{
      const p=preview(v)
      return `<tr><td><div class="product">${image(v)}${admin?`<button class="plain" data-variant="${v.id}">${esc(v.product)}</button>`:esc(v.product)}</div></td><td><span class="size">${esc(v.pack)}</span></td>
      ${Object.entries(fields).map(([k,name])=>`<td data-label="${name}" class="${k}">${cell(v,k)}</td>`).join('')}
      <td data-label="Current" class="stock">${fmt(p.stock)}</td><td class="status">${badge(p)}</td><td data-label="Revenue" class="revenue">${revenue(p)}</td></tr>`
    }).join('')}</tbody></table>`:'<p class="empty">No packs match these filters.</p>'
}
app.oninput=e=>{
  const input=e.target
  const {row,key}=input.dataset
  if(!row||saving) return
  const buffer=buffers.get(data.day)||{edits:new Map(),original:new Map()}
  const v=variant(Number(row)), draft=buffer.edits.get(v.id)||{}
  const id=row+':'+key
  const raw=input.value
  const same=raw===value(v,key)||(raw!==''&&value(v,key)!==''&&Number(raw)===Number(value(v,key)))
  if(same){
    delete draft[key]
    buffer.original.delete(id)
  }else{
    if(!(key in draft)) buffer.original.set(id,value(v,key))
    draft[key]=raw
  }
  if(Object.keys(draft).length) buffer.edits.set(v.id,draft)
  else buffer.edits.delete(v.id)
  if(buffer.edits.size) buffers.set(data.day,buffer)
  else buffers.delete(data.day)
  const p=preview(v), tr=input.closest('tr')
  tr.querySelector('.stock').textContent=Number.isFinite(p.stock)?fmt(p.stock):'—'
  tr.querySelector('.status').innerHTML=badge(p)
  tr.querySelector('.revenue').textContent=revenue(p)
  input.classList.toggle('dirty',key in draft)
  $('#summary').innerHTML=totals()
  $('#savebar').hidden=!pending()
  $('#sync').textContent=syncLabel()
}
function describeDraft(buffer,conflictsOnly=false){
  const lines=[]
  for(const [id,edit] of buffer.edits){
    const v=variant(id)
    for(const [key,raw] of Object.entries(edit)){
      const current=value(v,key)
      if(conflictsOnly&&(current===buffer.original.get(id+':'+key)||current===raw)) continue
      lines.push(v.product+' '+v.pack+' · '+fields[key]+': '+(conflictsOnly?(current||'unset')+' → ':'')+raw)
    }
  }
  return conflictsOnly?lines.join('\n'):lines.map(line=>'<p>'+esc(line)+'</p>').join('')
}
async function saveSheet(){
  const rows=[]
  const buffer=buffers.get(data.day)
  if(!buffer||!editing()) return
  for(const id of buffer.edits.keys()){
    const v=preview(variant(id))
    if(!Number.isFinite(v.stock)||v.stock<v.held||Number.isNaN(v.price)||(v.sold&&v.price==null))
      return notice('Check quantities and price for '+v.product+' '+v.pack)
    rows.push({id,...Object.fromEntries(Object.keys(fields).map(k=>[k,v[k]]))})
  }
  const conflicts=describeDraft(buffer,true)
  if(conflicts&&!window.confirm('These cells changed since you edited them. Replace the saved values with your edits?\n\n'+conflicts)) return
  saving=true
  app.inert=true
  try{
    await api('sheet',{...writeContext(),rows})
    correction=null
    buffers.delete(data.day)
    await refresh(true)
    notice('Changes saved')
  }catch(err){
    if(err.status===409) await refresh(true)
    notice(err.status===409&&err.message.includes('Someone else')?'Latest values loaded. Your edits are still highlighted.':err.message)
  }
  finally{saving=false;app.inert=false}
}
if(window.addEventListener) window.addEventListener('beforeunload',e=>{
  if(buffers.size){e.preventDefault();e.returnValue=true}
})
let clientSearch=''
const amountLabel=r=>money(r.revenue)+(r.unpriced?' + '+fmt(r.unpriced)+' unpriced':'')
const packName=id=>esc(variant(Number(id)).product+' · '+variant(Number(id)).pack)
const summaryCards=pairs=>`<section class="cards report-cards">${pairs.map(([name,value])=>`<article><small>${name}</small><strong>${value}</strong></article>`).join('')}</section>`
const signedQty=r=>r.qty*(r.kind.startsWith('correct_')?-1:1)
function clientProducts(items){
  const packs=new Map()
  for(const r of items){
    if(!packs.has(r.variant)) packs.set(r.variant,{sold:0,returned:0,unpriced:0,revenue:0})
    const pack=packs.get(r.variant)
    if(r.kind.endsWith('sale')){
      pack.sold+=signedQty(r)
      if(r.price==null) pack.unpriced+=signedQty(r)
      else pack.revenue+=signedQty(r)*r.price
    }else pack.returned+=signedQty(r)
  }
  return [...packs].sort((a,b)=>b[1].sold-a[1].sold).map(([id,p])=>
    `<div class="transaction"><div>${packName(id)}<small>${fmt(p.sold)} sold · ${fmt(p.returned)} returned</small></div><strong>${amountLabel(p)}</strong></div>`).join('')
}
function clientView(){
  if(!data.clients) return '<p>Loading clients…</p>'
  const accounts=new Map()
  let linked=0,returns=0
  for(const row of data.clients){
    if(!accounts.has(row.client)) accounts.set(row.client,{name:row.client,sold:0,returned:0,revenue:0,unpriced:0,items:[]})
    const c=accounts.get(row.client), n=signedQty(row)
    c.items.push(row)
    if(row.kind.endsWith('sale')){
      linked+=n
      c.sold+=n
      c.revenue+=n*row.price
      if(row.price==null) c.unpriced+=n
    }else{returns+=n;c.returned+=n}
  }
  const list=[...accounts.values()].sort((a,b)=>b.revenue-a.revenue||b.sold-a.sold)
  return `<p>All client activity through ${data.day}. Totals use each day’s pack price.</p>
    ${summaryCards([['Clients',list.length],['Linked sales · packs',fmt(linked)],['Linked returns',fmt(returns)],['Client revenue',money(sum('revenue',list))]])}
    <section class="panel"><div class="toolbar"><h2>Retailers</h2>
      <input type="search" id="findClient" aria-label="Search clients" value="${esc(clientSearch)}" placeholder="Search clients"></div>
      ${list.map(c=>`<details data-shop="${esc(c.name)}" ${c.name.toLowerCase().includes(clientSearch.trim().toLowerCase())?'':'hidden'}>
        <summary><div><strong>${esc(c.name)}</strong><small>${fmt(c.sold)} sold · ${fmt(c.returned)} returned</small></div><b>${amountLabel(c)}</b>${icon('more')}</summary>
        <div class="detail">
          ${editing()?`<div class="client-actions">${Object.entries(entries).map(([k,label])=>`<button data-entry="${k}" data-client="${esc(c.name)}">${label}</button>`).join('')}</div>`:''}
          <h3>By product</h3>${clientProducts(c.items)}
          <h3>Transactions</h3>
          ${c.items.map(r=>`<div class="transaction"><div><strong>${packName(r.variant)}</strong>
          <small>${r.day} · ${r.time} · ${entries[r.kind]}${r.note?' · '+esc(r.note):''}</small></div>
          <span>${fmt(signedQty(r))} packs${r.kind.endsWith('sale')?' · '+(r.price==null?'Unpriced':money(signedQty(r)*r.price)):''}</span></div>`).join('')}
        </div></details>`).join('')||'<p class="empty">Use Add entry to record a client sale or link packs already in the grid.</p>'}
    </section>
    <p class="hint">Without a client · ${fmt(data.total.sold-linked)} sold · ${fmt(data.total.returned-returns)} returned. ${editing()?'Use Link existing sale or return for today’s grid entries.':''}</p>
    ${data.total.unpriced?`<p>Revenue excludes ${fmt(data.total.unpriced)} packs without a daily price.</p>`:''}`
}
function analysisView(){return dashboard(data)}
function historyView(){
  return `<section class="panel"><div class="toolbar"><h2>Daily activity</h2><span>${fmt(sum('sold'))} packs sold</span></div>
  ${data.edits.map(m=>`<details><summary><time>${m.time}</time><div><strong>${packName(m.variant)}</strong><small>${user(m.author)} · ${m.client?esc(m.client)+' · '+entries[m.kind]+' · '+fmt(m.qty)+' packs':'Table edit'}</small></div>${icon('more')}</summary>
    ${m.correction_reason?`<p class="detail">Founder correction · ${esc(m.correction_reason)}</p>`:''}
    ${m.note?`<p class="detail">${esc(m.note)}</p>`:''}
    <div class="detail">${Object.entries(fields).filter(([k])=>k!=='price'&&m[k]).map(([k,label])=>label+' '+(m[k]>0?'+':'')+m[k]).join(' · ')}
    ${m.price!==m.previous_price?' Price '+(m.previous_price==null?'unset':money(m.previous_price))+' → '+money(m.price):''}</div></details>`).join('')}
  ${data.history.map(m=>`<details><summary><time>${m.time}</time><div><strong>${m.kind==='sale'?'Sale':kinds[m.kind]} ${m.note?'· '+esc(m.note):''}</strong><small>${user(m.author)||'Stock team'} · ${m.carrier?user(m.carrier):'Warehouse'}</small></div><b>${fmt(sum('qty',m.items))} packs</b>${icon('more')}</summary>
  <div class="detail">#${m.id} ${m.amount_paise!=null?'· ₹'+fmt(m.amount_paise/100):''}${m.items.map(i=>`<p>${esc(variant(i.id).product)} · ${variant(i.id).pack} × ${fmt(i.qty)}</p>`).join('')}</div></details>`).join('')||(data.edits.length?'':'<p class="empty">No movements recorded on this day.</p>')}</section>`
}
function team(){
  return `<section class="panel"><div class="toolbar"><h2>${data.staff.filter(u=>u.active).length} active accounts</h2><span>${fmt(sum('held'))} packs with employees</span></div>
  ${data.staff.map(u=>{
    const held=data.holdings.filter(h=>h.carrier===u.id)
    const edits=data.edits.filter(m=>m.author===u.id).length
    return `<details><summary><i>${esc(u.name[0])}</i><div><strong>${esc(u.name)}</strong><small>${roles[u.role]} · ${u.active?esc(u.username):'Disabled'}</small></div>
    <span>${fmt(sum('packets',held))} held · ${edits} edits</span>${icon('more')}</summary>
    <div class="detail">${held.map(h=>`<p>${esc(variant(h.variant).product)} · ${variant(h.variant).pack} × ${h.packets}</p>`).join('')||'<p>No assigned stock</p>'}
    ${held.length&&editing()&&!data.closed?`<button data-action="unload" data-carrier="${u.id}">Receive remaining stock</button>`:''}
    ${data.user.role==='founder'&&u.id!==data.user.id?`<button data-toggle="${u.id}">${u.active?'Disable':'Enable'} account</button>
    <button data-remove="${u.id}">Delete account</button>`:''}</div></details>`
  }).join('')}</section>`
}
function closing(){
  return `<section class="panel"><div class="toolbar"><h2>${fmt(sum('stock'))} packs · ${weight(data.variants,'stock')}</h2><button data-action="export">${icon('export')} Daily CSV</button></div>
  <div class="detail"><p>${data.closed?'This day is locked.':editing()?'Check warehouse counts and employee holdings before locking today. Edit quantities in Inventory before closing.':'Historical balance at end of day.'}</p>
  ${data.variants.map(v=>`<div class="balance"><b>${esc(v.product)} · ${v.pack}</b><span>${fmt(v.warehouse)} warehouse + ${fmt(v.held)} held = <strong>${fmt(v.stock)}</strong></span></div>`).join('')}
  ${correcting()?'<button data-tab="stock">Edit inventory</button>':editing()?(pending()?'<button data-tab="stock">Review unsaved inventory before closing</button>':'<button data-action="close" class="primary">Close business day</button>'):''}</div></section>`
}
function download(){
  const list=(tab==='close'?data.variants:filtered()).map(preview)
  const records=[['Date','Product','Pack','Weight (g)',...Object.values(fields),'Current','Status','Revenue (INR)'],
    ...list.map(v=>[data.day,v.product,v.pack,v.grams,...Object.keys(fields).map(k=>value(v,k)),v.stock,status(v),v.revenue==null?'':(v.revenue/100).toFixed(2)])]
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+records.map(r=>r.map(c=>'"'+String(c??'').replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv'}))
  a.download='dosi-inventory-'+data.day+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
init()
