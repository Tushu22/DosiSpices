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
function movement(kind){
  const key=crypto.randomUUID()
  const route=['issue','unload'].includes(kind)
  const retailer=['sale','return'].includes(kind)
  const location=route||retailer||kind==='damage'
  const staff=data.staff.filter(u=>u.active)
  const choices=Object.fromEntries(staff.map(u=>[u.id,u.id===data.user.id?'My stock':u.name+' · '+u.username]))
  const products=Object.groupBy(data.variants.filter(v=>kind!=='opening'||v.unused),v=>v.product)
  if(!Object.keys(products).length){dialog.close();return notice('Opening counts already set. Use Stock in.')}
  form(kinds[kind],`
    ${location?`<label>${route?'Employee':'Stock location'}<select name="carrier">
    ${route?'':'<option value="">Warehouse</option>'}${options(choices)}</select></label>`:''}
    <label>${retailer?'Retailer':kind==='damage'||kind==='gain'||kind==='loss'?'Reason':'Reference (optional)'}
      <input name="note" maxlength="160" ${retailer||['damage','gain','loss'].includes(kind)?'required':''} placeholder="${retailer?'Shop name':'Add a note'}"></label>
    ${kind==='sale'?'<label>Sale total in ₹ (optional)<input name="rupees" type="number" min="0" step=".01" inputmode="decimal" placeholder="0.00"></label>':''}
    <p>Enter packet counts for each size.</p>
    ${Object.entries(products).map(([name,variants])=>`
      <fieldset><legend>${esc(name)}</legend><div class="quantities">
      ${variants.map(v=>`<label>${v.pack}<input name="v${v.id}" inputmode="numeric" type="number" min="0" max="1000000" placeholder="0" aria-label="${esc(name)} ${v.pack}"><small id="left${v.id}"></small></label>`).join('')}
      </div></fieldset>`).join('')}`,'Save',b=>{
    const items=data.variants.filter(v=>Number(b['v'+v.id])>0).map(v=>({id:v.id,qty:Number(b['v'+v.id])}))
    if(!items.length) throw Error('Enter at least one quantity.')
    return api('movement',{request_id:key,day:data.day,kind,note:b.note,carrier:Number(b.carrier)||null,
      items,amount:b.rupees?Math.round(Number(b.rupees)*100):null})
  })
  const update=()=>{
    let n=0
    const carrier=Number(dialog.querySelector('select')?.value)
    for(const v of data.variants){
      const input=dialog.querySelector('[name=v'+v.id+']')
      if(!input) continue
      n+=Number(input.value)
      if(['sale','issue','unload','damage','loss'].includes(kind)){
        const available=carrier&&kind!=='issue'?(data.holdings.find(h=>h.variant===v.id&&h.carrier===carrier)?.packets||0):v.warehouse
        $('#left'+v.id).textContent=fmt(available)+' avail.'
        input.max=Math.min(1000000,available)
      }
    }
    dialog.querySelector('.primary').textContent=kinds[kind]+' · '+fmt(n)+' packs'
  }
  if(!admin&&sum('mine')>0) dialog.querySelector('select').value=data.user.id
  dialog.querySelector('form').oninput=update
  update()
}
function actions(){
  dialog.innerHTML=`<div class="toolbar"><h2 id="dialog-title">Stock actions</h2><button aria-label="Cancel" class="plain" data-action="cancel">${icon('x')}</button></div>
  <div class="fields chooser">${Object.entries(kinds).filter(([k])=>k!=='sale').map(([k,l])=>`<button data-action="${k}">${l}${icon('sale')}</button>`).join('')}</div>`
  dialog.showModal()
}
function settings(v){
  form(v.product+' · '+v.pack,`
    <p>${fmt(v.warehouse)} packs in warehouse · ${fmt(v.held)} with employees</p>
    <label>Low-stock threshold in packets<input type="number" name="minimum" min="0" max="1000000" value="${v.minimum}" required></label>
    ${v.grams?'<p>Net weight · '+v.grams+' g</p>':'<label>Net grams per sachet (optional)<input type="number" name="grams" min="1" max="1000000"></label><small>Confirm the weight on the pack. This applies to all dates and cannot be edited later.</small>'}`,
    'Save settings',b=>api('variant',{id:v.id,minimum:Number(b.minimum),grams:v.grams||Number(b.grams)||null}))
}
app.onchange=e=>{
  if(e.target.id==='day'){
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
  const {tab:next,action,variant:id,toggle}=button.dataset
  if(next){tab=next;render();window.scrollTo(0,0);return}
  if(id) return settings(variant(Number(id)))
  if(toggle) return form('Change access','<p>Change sign-in access for '+user(Number(toggle))+'? This will end their current sessions.</p>','Confirm',()=>api('staff',{id:Number(toggle)}))
  if(Object.hasOwn(kinds,action)) return movement(action)
  switch(action){
    case 'cancel':dialog.close();break
    case 'today':day='';refresh(true);break
    case 'retry':location.reload();break
    case 'logout':try{await api('logout',{});location.reload()}catch{notice('Could not sign out. Check connection.')}break
    case 'export':download();break
    case 'other':admin?actions():movement('return');break
    case 'addStaff':form('Add employee',credentials(true)+'<label>Role<select name="role"><option value="sales">Salesperson</option><option value="manager">Manager</option></select></label>','Create account',b=>api('staff',b));break
    case 'close':form('Close '+data.day+'?','<p>All sales, returns and stock changes will be locked for the rest of today (IST). This cannot be undone.</p>','Confirm close',()=>api('close',{day:data.day,version:data.version}));break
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
    await modal(Object.fromEntries(new FormData(e.target)))
    dialog.close()
    notice('Saved')
    await refresh(true)
  }catch(err){
    if(err.status===401) return location.reload()
    dialog.querySelector('.error').textContent=err.message
    button.disabled=false
    dialog.querySelector('[data-action=cancel]').disabled=false
  }finally{dialog.oncancel=null}
}
dialog.onclose=()=>refresh(true)
const user=id=>esc(data.staff.find(u=>u.id===id)?.name)
const variant=id=>data.variants.find(v=>v.id===id)
const sum=(key,list=data.variants)=>list.reduce((n,v)=>n+v[key],0)
const editing=()=>!data.closed && data.day===data.today
const pages=()=>admin?{stock:'Inventory',activity:'Activity',team:'Team',close:'Day close'}:{stock:'My stock',activity:'Activity'}
const credentials=setup=>`
  ${setup?'<label>Full name<input required name="name" maxlength="80" autocomplete="name"></label>':''}
  <label>Username<input required name="username" maxlength="40" autocomplete="username" autocapitalize="none"></label>
  <label>Password<input required name="password" type="password" maxlength="128" autocomplete="${setup?'new':'current'}-password"
  ${setup?'minlength="12" placeholder="At least 12 characters"':''}></label>`

async function init(){
  try{
    const {user,setup}=await api('session')
    if(user) return refresh(true)
    app.innerHTML=`<main class="auth"><section><div>${logo}
      <p class="eyebrow">Dosi Spices · Inventory</p>
      <h1>${setup?'Set up your workspace':'Welcome back'}</h1>
      <p>${setup?'Create the founder account on this computer.':'Sign in to manage stock and record sales.'}</p>
      <form>${credentials(setup)}
      ${setup&&!activation?'<label>Setup key<input type="password" name="key" required></label><small>Use the setup link from Start-Inventory.cmd to fill this automatically.</small>':''}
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
  if(!data) app.innerHTML='<main><h1>Connection unavailable</h1><p>Check that the local inventory server is running.</p><button data-action="retry">Retry</button></main>'
  else if($('#sync')) $('#sync').textContent='Offline · retrying'
}
async function refresh(force=false){
  const ticket=++seq
  try{
    const response=await api('state?day='+day+'&since='+(force?'':data?.tag||''))
    if(seq!==ticket || dialog.open) return
    connected=true
    if(response.unchanged){
      if($('#sync')) $('#sync').textContent=syncLabel()
      return
    }
    data=response
    admin=data.user.role!=='sales'
    render()
  }catch(err){
    if(err.status===401) return location.reload()
    if(err.status){notice(err.message);day='';return}
    offline()
    if(data) render()
  }
}
setInterval(()=>{if(data&&!document.hidden&&!dialog.open) refresh()},5000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&data&&!dialog.open) refresh()})
const syncLabel=()=>!connected?'Offline · retrying':data.closed?'Closed':data.day!==data.today?'Past day':'Live'
function render(){
  const focused=document.activeElement.id
  const pos=focused==='search'?$('#search').selectionStart:0
  const title={stock:admin?'Stock overview':'My stock',activity:'Daily activity',team:'Team overview',close:'Day close'}[tab]
  const me=data.user
  app.innerHTML=`<header><div class="wrap bar">
    <div class="brand">${logo}<b>Inventory</b></div>
    <nav>${Object.entries(pages()).map(([key,label])=>`<button data-tab="${key}" ${tab===key?'aria-current="page"':''}>${icon(key)}${label}</button>`).join('')}</nav>
    <div class="profile"><i>${esc(me.name[0].toUpperCase())}</i><div><strong>${esc(me.name)}</strong><small>${roles[me.role]}</small></div>
    <button class="plain" aria-label="Sign out" title="Sign out" data-action="logout">${icon('signout')}</button></div>
    </div></header>
    <main class="wrap"><div class="title"><div><h1>${title}</h1><span class="sync ${syncLabel()==='Live'?'live':''}" id="sync">${syncLabel()}</span></div>
    <div class="actions"><input id="day" type="date" aria-label="Business date in India" max="${data.today}" value="${data.day}">
    ${day?'<button data-action="today">Today</button>':''}
    ${tab==='team'&&me.role==='founder'?`<button class="primary" data-action="addStaff">${icon('plus')}Add employee</button>`:''}
    ${(tab==='stock'||tab==='activity')&&editing()?`<button data-action="other">${admin?'Stock actions':'Return'}${icon('more')}</button>
    <button class="primary" data-action="sale">${icon('plus')}Record sale</button>`:''}</div></div>
    ${tab==='stock'?overview():tab==='team'?team():tab==='activity'?historyView():closing()}
    <footer>Dosi Spices · Mandsaur <span>Times shown in IST</span></footer></main>`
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
function card(label,key,pic,detail=''){
  return `<article><div><span>${label}</span><i class="${pic}">${icon(pic)}</i></div>
    <strong>${fmt(sum(key))}</strong> <small>packs</small>
    <small>${detail||weight(data.variants,key)}</small></article>`
}
function overview(){
  const packs=[...new Set(data.variants.map(v=>v.pack))]
  return `<section class="cards">
    ${admin?card('Opening stock','opening','stock'):card('Assigned to me','mine','team')}
    ${admin?card('Stock in','added','receipt'):card('Warehouse','warehouse','warehouse')}
    ${card(admin?'Sold':'My sales','sold','sale')}
    ${admin?card(editing()?'Current stock':'Closing stock','stock','warehouse',weight(data.variants,'stock')):card('My returns','returned','activity')}
    </section>
    ${admin&&editing()&&data.variants.every(v=>v.unused)?`<div class="intro"><div><b>Start with your physical count</b><p>Enter packets for each size. Leave unavailable packs blank.</p></div><button data-action="opening">Set opening stock</button></div>`:''}
    <section class="panel"><div class="toolbar"><h2>Inventory <small id="count"></small></h2>
    <div class="tools"><label class="search">${icon('search')}<input aria-label="Search products" placeholder="Search products" type="search" value="${esc(search)}" id="search"></label>
    <select aria-label="Pack size" id="pack"><option value="">All sizes</option>${options(Object.fromEntries(packs.map(p=>[p,p])))}</select>
    ${admin?'<select aria-label="Stock status" id="filter"><option value="">All statuses</option><option>In stock</option><option>Low stock</option><option>Out of stock</option></select>':''}
    <button data-action="export" aria-label="Download CSV" title="Download CSV">${icon('export')}</button></div></div>
    <div id="table"></div></section>
    ${admin?`<p class="hint">${fmt(sum('warehouse'))} packs in warehouse · ${fmt(sum('held'))} with employees. Select a pack to review its weight and alert threshold.</p>`:''}`
}
const filtered=()=>data.variants.filter(v=>(v.product+' '+v.pack).toLowerCase().includes(search.trim().toLowerCase())&&(!pack||v.pack===pack)&&(!admin||!filter||filter===status(v)))
const columns=()=>admin?{opening:'Opening',added:'Added',sold:'Sold',returned:'Returns',adjusted:'Adjust.',stock:editing()?'Current':'Closing'}:{warehouse:'Warehouse',mine:'Assigned',sold:'My sales',returned:'Returns'}
function updateTable(){
  const list=filtered()
  $('#count').textContent=list.length+' packs'
  $('#table').innerHTML=list.length?`<table><thead><tr><th>Product</th><th>Size</th>${Object.values(columns()).map(x=>'<th>'+x+'</th>').join('')}${admin?'<th>Status</th>':''}</tr></thead>
    <tbody>${list.map(v=>`<tr><td><div class="product">${image(v)}${admin?`<button class="plain" data-variant="${v.id}" aria-label="${esc(v.product+' '+v.pack)} details">${esc(v.product)}</button>`:esc(v.product)}</div></td><td><span class="size">${v.pack}</span></td>
    ${Object.entries(columns()).map(([k,name])=>`<td data-label="${name}" class="${k}">${fmt(v[k])}</td>`).join('')}
    ${admin?`<td><span class="badge ${!v.stock?'red':v.stock<=v.minimum?'amber':'green'}">${status(v)}</span></td>`:''}</tr>`).join('')}</tbody></table>`:'<p class="empty">No packs match these filters.</p>'
}
function historyView(){
  const sales=data.history.filter(m=>m.kind==='sale'&&(admin||m.author===data.user.id))
  return `<section class="panel"><div class="toolbar"><h2>${sales.length} sales · ${fmt(sum('sold'))} packs</h2>
  <span>Recorded value <b>₹${fmt(sales.reduce((n,m)=>n+(m.amount_paise||0),0)/100)}</b> · ${sales.filter(m=>m.amount_paise===null).length} unpriced</span></div>
  ${data.history.map(m=>`<details><summary><time>${m.time}</time><div><strong>${m.kind==='sale'?'Sale':kinds[m.kind]} ${m.note?'· '+esc(m.note):''}</strong><small>${user(m.author)||'Stock team'} · ${m.carrier?user(m.carrier):'Warehouse'}</small></div><b>${fmt(sum('qty',m.items))} packs</b>${icon('more')}</summary>
  <div class="detail">#${m.id} ${m.amount_paise!=null?'· ₹'+fmt(m.amount_paise/100):''}${m.items.map(i=>`<p>${esc(variant(i.id).product)} · ${variant(i.id).pack} × ${fmt(i.qty)}</p>`).join('')}</div></details>`).join('')||'<p class="empty">No movements recorded on this day.</p>'}</section>`
}
function team(){
  return `<section class="panel"><div class="toolbar"><h2>${data.staff.filter(u=>u.active).length} active accounts</h2><span>${fmt(sum('held'))} packs with employees</span></div>
  ${data.staff.map(u=>{
    const held=data.holdings.filter(h=>h.carrier===u.id)
    const sales=data.history.filter(m=>m.kind==='sale'&&m.author===u.id)
    return `<details><summary><i>${esc(u.name[0])}</i><div><strong>${esc(u.name)}</strong><small>${roles[u.role]} · ${u.active?esc(u.username):'Disabled'}</small></div>
    <span>${fmt(sum('packets',held))} held · ${fmt(sales.reduce((n,m)=>n+sum('qty',m.items),0))} sold</span>${icon('more')}</summary>
    <div class="detail">${held.map(h=>`<p>${esc(variant(h.variant).product)} · ${variant(h.variant).pack} × ${h.packets}</p>`).join('')||'<p>No assigned stock</p>'}
    ${data.user.role==='founder'&&u.id!==data.user.id?`<button data-toggle="${u.id}">${u.active?'Disable':'Enable'} account</button>`:''}</div></details>`
  }).join('')}</section>`
}
function closing(){
  return `<section class="panel"><div class="toolbar"><h2>${fmt(sum('stock'))} packs · ${weight(data.variants,'stock')}</h2><button data-action="export">${icon('export')} Daily CSV</button></div>
  <div class="detail"><p>${data.closed?'This day is locked.':editing()?'Check warehouse counts and employee holdings before locking today. Enter any necessary corrections under Stock actions.':'Historical balance at end of day.'}</p>
  ${data.variants.map(v=>`<div class="balance"><b>${esc(v.product)} · ${v.pack}</b><span>${fmt(v.warehouse)} warehouse + ${fmt(v.held)} held = <strong>${fmt(v.stock)}</strong></span></div>`).join('')}
  ${editing()?'<button data-action="close" class="primary">Close business day</button>':''}</div></section>`
}
function download(){
  const keys=admin?{...columns(),warehouse:'Warehouse',held:'With employees'}:columns()
  const records=[['Date','Product','Pack','Weight (g)',...Object.values(keys)],...(tab==='close'?data.variants:filtered()).map(v=>[data.day,v.product,v.pack,v.grams,...Object.keys(keys).map(k=>v[k])])]
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+records.map(r=>r.map(c=>'"'+String(c??'').replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv'}))
  a.download='dosi-inventory-'+data.day+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
init()
