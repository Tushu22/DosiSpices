import {dashboard,updateReport} from './analysis.js'
import * as phone from './handheld.js'
import {api,esc,fmt,logo,icon,options,kinds,roles,image,status,weight,exportCsv} from './ui.js'

const $=s=>document.querySelector(s)
const app=$('#app'), dialog=$('dialog')
let data,admin,tab='stock',day='',search='',pack='',filter='',timer,seq=0,modal,connected=true
let shop='',clientPane='overview'
const narrow=window.matchMedia?.('(max-width:930px)')
const androidApp=globalThis.navigator?.userAgent?.includes(' DosiInventory/1')
if(androidApp) window.addEventListener('message',event=>{
  if(!event.isTrusted||event.source!==null||event.ports.length!==1) return
  if(event.data==='DosiExport'||event.data==='DosiFeedback') globalThis[event.data]=event.ports[0]
})
const bundled=document.documentElement?.dataset?.bundled==='true'
const nativeApp=bundled||androidApp||!!(globalThis.DosiExport||globalThis.webkit?.messageHandlers?.DosiExport)
const phonePreview=['127.0.0.1','localhost'].includes(location.hostname)&&new URLSearchParams(location.search).get('mobile')==='1'
if(phonePreview) document.documentElement.classList.add('phone-preview')
if(!bundled&&(nativeApp||phonePreview)) $('#handheld-style').media='all'
const handheld=()=>nativeApp||phonePreview||narrow?.matches
function feedback(event){
  try{
    const channel=globalThis.DosiFeedback??globalThis.webkit?.messageHandlers?.DosiFeedback
    channel?.postMessage(event)
  }catch{/* Haptics are optional and must never interrupt a save. */}
}
let mode='sold',filtersOpen=false
const expanded=new Set(),openRows=new Set()
narrow?.addEventListener('change',()=>{if(data&&!dialog.open) render()})
const clientOptions=(selected='')=>data.clientNames.map(n=>`<option value="${esc(n)}" ${n===selected?'selected':''}>${esc(n)}</option>`).join('')
let activation=new URLSearchParams(location.hash.slice(1)).get('setup')
if(!bundled) history.replaceState(null,'',location.pathname+(phonePreview?'?mobile=1':''))
function restart(){
  const reload=globalThis.webkit?.messageHandlers?.DosiReload
  if(bundled&&reload) reload.postMessage('reload')
  else location.reload()
}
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
    ${admin&&!correcting()?group('Stock',['opening','receipt','gain','loss','damage','issue','unload']):''}
    </div>`
  dialog.showModal()
}
function entry(kind){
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
  const byProduct=new Map()
  for(const v of data.variants){
    if(!byProduct.has(v.product)) byProduct.set(v.product,[])
    byProduct.get(v.product).push(v)
  }
  form(title,`<p>${description}</p>
    ${retail&&shop?`<p class="scope">Client · <strong>${esc(shop)}</strong></p>`:retail?`<label>Client<select required name="client"><option value="">Choose client</option>${clientOptions()}</select></label>
      ${!data.clientNames.length?'<p>Ask the founder to add a client under Clients first.</p>':''}`:''}
    ${route?`<label>Employee<select required name="carrier"><option value="">Choose employee</option>${options(Object.fromEntries(people.map(u=>[u.id,u.name+' · '+u.username])))}</select></label>`:''}
    ${kind!=='opening'?`<label>${['gain','loss','damage'].includes(kind)?'Reason':'Note (optional)'}<input name="note" maxlength="160" ${['gain','loss','damage'].includes(kind)?'required':''}></label>`:''}
    ${[...byProduct].map(([product,items])=>`<fieldset><legend>${esc(product)}</legend><div class="quantities">
    ${items.map(v=>`<div><label>${esc(v.pack)}<input type="number" name="v${v.id}" min="0" max="1000000" inputmode="numeric" placeholder="${kind==='opening'?v.opening:0}"></label>
      ${sale&&v.price==null?`<label>Price ₹<input type="number" min="0" max="1000000" step=".01" inputmode="decimal" name="p${v.id}"></label>`:`<small>${sale?money(v.price):fmt(v.stock)+' in stock'}</small>`}</div>`).join('')}</div></fieldset>`).join('')}`,
    'Save',body=>{
      const selected=data.variants.filter(v=>kind==='opening'?body['v'+v.id]!=='':Number(body['v'+v.id])>0)
      if(!selected.length) throw Error('Enter at least one quantity.')
      const base=writeContext()
      if(kind==='opening') return api('sheet',{...base,rows:selected.map(v=>({...v,opening:Number(body['v'+v.id])}))})
      const items=selected.map(v=>({id:v.id,qty:Number(body['v'+v.id]),price:body['p'+v.id]?Math.round(Number(body['p'+v.id])*100):null}))
      if(retail) return api('entry',{...base,kind,client:shop||body.client,note:body.note,items}).then(()=>{correction=null})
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
function chooseClient(){
  dialog.innerHTML=phone.chooseShop(data,shop)
  $('#match-shop').oninput=e=>{
    const term=e.target.value.trim().toLowerCase()
    let matches=0
    for(const button of dialog.querySelectorAll('[data-client]')){
      button.hidden=!(button.dataset.client||'All clients').toLowerCase().includes(term)
      if(!button.hidden&&button.dataset.client) matches++
    }
    $('#no-shop').hidden=matches>0
  }
  dialog.showModal()
}
function switchClient(name){
  shop=name
  mode='sold'
  if(handheld()&&name&&!expanded.size&&filtered().length) expanded.add(filtered()[0].product)
  render()
}
function showPack(row,open){
  const id=Number(row.dataset.packId)
  if(open) openRows.add(id)
  else openRows.delete(id)
  row.querySelector('.phone-details').hidden=!open
  for(const b of row.querySelectorAll('[data-action="pack-info"]')) b.setAttribute('aria-expanded',String(open))
}
app.onchange=e=>{
  if(e.target.id==='stock-client'){
    return switchClient(e.target.value)
  }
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
  if(tab==='stock'&&data){
    if(handheld()) $('.phone-tools [data-action="filters"]').classList.toggle('filtered',!!(filter||pack))
    updateTable()
  }
}
document.addEventListener('click',async e=>{
  const button=e.target.closest('button')
  if(!button) return
  const {tab:next,action,variant:id,toggle,remove}=button.dataset
  if(saving) return
  if(action==='account'){
    dialog.innerHTML=phone.accountMenu(data.user,themeButton)
    return dialog.showModal()
  }
  if(dialog.open&&(next||action==='logout')) dialog.close()
  if(action==='select-shop'){
    dialog.close()
    switchClient(button.dataset.client)
    window.scrollTo(0,0)
    return
  }
  if(action==='filters'){
    filtersOpen=!filtersOpen
    $('.pack-filters').hidden=!filtersOpen
    button.setAttribute('aria-expanded',String(filtersOpen))
    return
  }
  if(action==='reset-stock'){filter=pack=search='';filtersOpen=false;return render()}
  if(button.dataset.product){
    const product=button.dataset.product
    if(expanded.has(product)) expanded.delete(product)
    else expanded.add(product)
    button.setAttribute('aria-expanded',String(expanded.has(product)))
    button.nextElementSibling.hidden=!expanded.has(product)
    return
  }
  if(action==='pack-info'){
    const row=button.closest('[data-pack-id]')
    return showPack(row,!openRows.has(Number(row.dataset.packId)))
  }
  if(button.dataset.mode){
    mode=button.dataset.mode
    for(const b of app.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(mode===b.dataset.mode))
    return updateTable()
  }
  if(button.dataset.step){
    const field=button.closest('.stepper').querySelector('input')
    const value=Number(field.value)
    if(!Number.isInteger(value)||value<0) return notice('Enter a whole pack quantity.')
    const count=value+Number(button.dataset.step)
    if(count<0||count>1000000) return
    field.value=String(count)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    feedback('step')
    return
  }
  if(button.dataset.clearDraft){buffers.delete(button.dataset.clearDraft);render();return}
  if(action==='resume'){
    return switchClient(button.dataset.client)
  }
  if(action==='open-inventory'){
    tab='stock'
    ++seq
    switchClient(button.dataset.client)
    window.scrollTo(0,0)
    return refresh(true)
  }
  if(action==='save') return saveSheet()
  if(action==='pick-client'){
    if(handheld()) return chooseClient()
    const picker=$('#stock-client')
    picker.scrollIntoView({block:'center'})
    picker.focus({preventScroll:true})
    return notice(data.clientNames.length?'Choose a client to edit sales and returns.':'The founder can add a client in Clients.')
  }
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
  if(action==='add'&&tab==='stock'&&editing()){
    if(pending()) return notice('Save the current grid before adding a separate entry.')
    return addMenu()
  }
  if(button.dataset.entry&&tab==='stock'&&editing()) return entry(button.dataset.entry)
  if(button.dataset.pane){clientPane=button.dataset.pane;return render()}
  if(action==='newClient'&&data.legacyClients&&admin){
    return form('Select new client','<label>Shop or client name<input name="client" required maxlength="160" autocomplete="off"></label><p>This server adds clients when you save their first sale or return.</p>',
      'Use in Inventory',b=>{
        const name=b.client.trim().replace(/\s+/g,' ')
        if(!name) throw Error('Enter a client name.')
        shop=data.clientNames.find(n=>n.toLowerCase()===name.toLowerCase())||name
        firstClient=shop
        tab='stock'
        mode='sold'
      })
  }
  if(action==='newClient') return form('Add client',`<label>Shop or client name<input name="client" required maxlength="160" autocomplete="off" placeholder="Shop name and locality"></label>`,
    'Add client',b=>api('client',b).then(()=>{
      clientSearch='';clientPane='overview'
      if(tab==='stock'){
        shop=b.client.trim().replace(/\s+/g,' ')
        mode='sold'
      }
    }))
  if(action==='delete-client'||action==='restore-client'){
    const client=button.dataset.client, remove=action==='delete-client'
    return form(remove?'Delete client?':'Restore client?',`<p><strong>${esc(client)}</strong> ${remove?'will no longer appear in Inventory. Sales, payments and pending dues will stay in Clients. You can restore this client later.':'will appear in Inventory again with the same history.'}</p>`,
      remove?'Delete client':'Restore client',()=>api(action,{client}))
  }
  if(action==='payment'||action==='reverse') return paymentForm(button.dataset)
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
    case 'retry':restart();break
    case 'retryServer':return refresh(true)
    case 'logout':
      if(buffers.size&&!window.confirm('Sign out and discard your unsaved inventory edits?')) return
      try{await api('logout',{});buffers.clear();restart()}catch{notice('Could not sign out. Check connection.')}break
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
    if(!starting){notice('Saved');feedback('saved')}
    await refresh(true)
  }catch(err){
    if(err.status===401) return restart()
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
    app.innerHTML=`<main class="auth"><section><div>${logo}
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
function outdatedServer(){
  const local=['127.0.0.1','localhost'].includes(location.hostname)
  app.innerHTML=`<main class="wrap"><section class="panel"><div class="toolbar"><h1>Inventory server update required</h1></div>
    <div class="detail" role="alert"><p>This server does not support client management or settlements yet.</p>
    <p>${local?'Stop the old inventory server with Ctrl+C in its launcher window. Run Start-Inventory.cmd again, then retry here.':'Ask the administrator to update the inventory server, then retry.'}</p>
    <button class="primary" data-action="retryServer">Retry connection</button></div></section></main>`
}
let firstClient=''
async function refresh(force=false,retry=true){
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
    if(bundled&&!Array.isArray(response.clientTotals)){
      const report=tab==='clients'?response:await api('state?day='+response.day+'&view=clients')
      if(seq!==ticket||dialog.open) return
      if(report.version!==response.version){
        if(retry) return refresh(true,false)
        throw Error('Inventory changed during refresh.')
      }
      phone.adaptReport(response,report)
    }
    // A running Python process can serve newer JS from disk while keeping its old API.
    if(!Array.isArray(response.clientTotals)||(tab==='clients'&&!Array.isArray(response.accounts))){
      ++seq
      return outdatedServer()
    }
    if(data&&response.user.id!==data.user.id){buffers.clear();correction=null;shop='';firstClient='';clientSearch='';clientPane='overview'}
    data=response
    if(firstClient&&data.legacyClients&&!data.clientNames.includes(firstClient)) data.clientNames.push(firstClient)
    else firstClient=''
    if(!data.clientNames.includes(shop)) shop=''
    admin=data.user.role==='founder'
    render()
  }catch(err){
    if(seq!==ticket) return
    if(err.status===401) return restart()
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
  const openClients=handheld()&&tab==='clients'?
    new Set([...(app.querySelectorAll?.('details[data-shop][open]')||[])].map(el=>el.dataset.shop)):null
  const filtersExpanded=handheld()&&tab==='analysis'&&app.querySelector?.('.report-filters')?.open
  const plot=document.querySelector('.plot')
  const offset=plot?.scrollWidth-plot?.clientWidth-plot?.scrollLeft
  const pos=focused==='search'?$('#search').selectionStart:0
  const title={stock:'Daily stock & sales',clients:'Clients',analysis:'Sales analysis',activity:'Daily activity',team:'Team overview',close:'Day close'}[tab]
  const me=data.user
  const body=({stock:overview,clients:clientView,analysis:analysisView,team,activity:historyView,close:closing})[tab]()
  app.innerHTML=handheld()?phone.shell({data,tab,shop,sync:syncLabel(),editing:editing(),correcting:correcting(),
    hasDraft:buffers.size>0,todayDraft:dayPending(data.today),body}):`<header><div class="wrap bar">
    <div class="brand">${logo}<b>Inventory</b></div>
    <nav>${Object.entries(pages()).map(([key,label])=>`<button data-tab="${key}" ${tab===key?'aria-current="page"':''}>${icon(key)}${label}${key==='stock'&&buffers.size&&tab!=='stock'?'<span class="draft-dot" aria-label="Unsaved edits"></span>':''}</button>`).join('')}</nav>
    <div class="profile">${themeButton}<i>${esc(me.name[0].toUpperCase())}</i><div><strong>${esc(me.name)}</strong><small>${roles[me.role]}</small></div>
    <button class="plain" aria-label="Sign out" title="Sign out" data-action="logout">${icon('signout')}</button></div>
    </div></header>
    <main class="wrap"><div class="title"><div><h1>${title}</h1><span class="sync ${syncLabel()==='Live'?'live':''}" id="sync">${syncLabel()}</span></div>
    <div class="actions"><input id="day" type="date" aria-label="Business date in India" max="${data.today}" value="${data.day}">
    ${tab==='stock'?`<select id="stock-client" aria-label="Inventory client"><option value="">All clients</option>${clientOptions(shop)}</select>`:''}
    ${tab==='clients'&&admin?'<button class="primary" data-action="newClient">+ Add client</button>':''}
    ${day?`<button data-action="today">${dayPending(data.today)?'Today · Unsaved edits':'Today'}</button>`:''}
    ${tab==='team'&&me.role==='founder'?`<button class="primary" data-action="addStaff">${icon('plus')}Add employee</button>`:''}
    ${admin&&data.closed&&!correcting()&&['stock','close'].includes(tab)?'<button class="primary" data-action="correctDay">Correct closed day</button>':''}
    ${correcting()?'<button data-action="endCorrection">Exit correction</button>':''}
    ${editing()&&tab==='stock'?`<button class="primary" data-action="add">${icon('plus')}Add entry</button>`:''}
    </div></div>
    ${body}
    <footer>Dosi Spices · Mandsaur <span>Times shown in IST</span></footer></main>`
  if(tab==='analysis'){
    if(filtersExpanded&&$('.report-filters')) $('.report-filters').open=true
    const chart=$('.plot')
    if(chart) chart.scrollLeft=chart.scrollWidth-chart.clientWidth-(offset||0)
  }
  if(openClients?.size){
    for(const el of app.querySelectorAll('details[data-shop]')) el.open=openClients.has(el.dataset.shop)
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
const draftKey=()=>data.day+':'+shop
const dayPending=date=>[...buffers.values()].some(b=>b.day===date)
const pending=()=>buffers.has(draftKey())
const draftFor=id=>tab==='stock'&&editing()?buffers.get(draftKey())?.edits.get(id):undefined
let saving=false
const money=p=>'₹'+(p/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const value=(v,k)=>k==='price'?(v.price==null?'':(v.price/100).toFixed(2)):String(v[k])
function clientRow(v,name){
  if(!name) return v
  const row={...v,sold:0,returned:0}
  for(const t of data.clientTotals){
    if(t.client===name&&t.variant===v.id) row[t.kind==='sale'?'sold':'returned']=t.qty
  }
  return row
}
function gridRow(v){return tab==='stock'?clientRow(v,shop):v}
function preview(v){
  const base=gridRow(v)
  const row={...base}
  for(const [k,s] of Object.entries(draftFor(v.id)||{})){
    const valid=k==='price'?/^\d+(\.\d{0,2})?$/.test(s):/^-?\d+$/.test(s)
    row[k]=valid?(k==='price'?Math.round(Number(s)*100):Number(s)):NaN
    if(k==='price'&&!s&&v.price==null) row[k]=null
    if(row[k]<(k==='adjusted'?-1000000:0)||row[k]>(k==='price'?100000000:1000000)) row[k]=NaN
  }
  row.stock=row.opening+row.added-row.sold+row.returned+row.adjusted-(v.sold-base.sold)+(v.returned-base.returned)
  row.revenue=row.sold&&row.price==null?null:row.sold*row.price
  return row
}
function revenue(v){
  return Number.isFinite(v.revenue)?money(v.revenue):'Set price'
}
function totalValues(){
  const list=data.variants.map(preview)
  const missing=list.some(v=>!Number.isFinite(v.revenue))
  return {stock:sum('stock',list),sold:sum('sold',list),returned:sum('returned',list),
    revenue:missing?'Set price':money(sum('revenue',list)),shop}
}
function totals(values=totalValues()){
  if(handheld()) return phone.metrics(values)
  return `<span>Sold <b>${fmt(values.sold)}</b></span><span>Returns <b>${fmt(values.returned)}</b></span><span>All stock <b>${fmt(values.stock)}</b></span><span>${shop?'Client bill':'Day revenue'} <b>${values.revenue}</b></span>`
}
function otherDrafts(){
  return [...buffers].map(([key,b])=>{
    const deleted=b.shop&&!data.clientNames.includes(b.shop)
    if(b.day===data.day&&editing()&&!deleted){
      if(key===draftKey()) return ''
      return `<button class="draft-link" data-action="resume" data-client="${esc(b.shop)}">Unsaved · ${esc(b.shop||'All clients')}</button>`
    }
    if(b.day===data.today&&b.day!==data.day&&!deleted) return ''
    return `<details><summary>Unsaved · ${esc(b.shop||'All clients')} · ${b.day} · ${deleted?'Client deleted':'Day locked'}</summary>
      <div class="detail">${describeDraft(b)}<button data-clear-draft="${esc(key)}">Clear draft</button></div></details>`
  }).join('')
}
function overview(){
  if(handheld()){
    const values=totalValues()
    return phone.inventory({variants:data.variants,shop,summary:totals(values),drafts:otherDrafts(),search,pack,filter,
      mode,editing:editing(),pending:pending(),bill:values.revenue,filtersOpen})
  }
  const packs=[...new Set(data.variants.map(v=>v.pack))]
  return `${shop?`<p class="scope"><strong>${esc(shop)}</strong> · Sold, Returns and Revenue show this client’s day totals. Stock and prices are shared.</p>`:
    '<p class="hint">Select a client beside the date to enter sales and returns. All clients shows the full day.</p>'}
    ${otherDrafts()}
    <section class="panel"><div class="toolbar"><h2>Inventory <small id="count"></small></h2>
    <div class="tools"><label class="search">${icon('search')}<input aria-label="Search products" placeholder="Search products" type="search" value="${esc(search)}" id="search"></label>
    <select aria-label="Pack size" id="pack"><option value="">All sizes</option>${options(Object.fromEntries(packs.map(p=>[p,p])))}</select>
    <select aria-label="Stock status" id="filter"><option value="">All statuses</option><option>In stock</option><option>Out of stock</option></select>
    <button data-action="export" aria-label="Download CSV" title="Download CSV">${icon('export')}</button></div></div>
    <div id="table"></div></section>
    <div class="sheetbar"><div id="summary">${totals()}</div>
    ${editing()?`<div id="savebar"><button class="primary" data-action="save" ${pending()?'':'disabled'}>${shop?'Save for '+esc(shop):'Save changes'}</button></div>`:''}</div>
    <p class="hint">Revenue = sold × price per pack. Returns restore stock. ${data.day===data.today?'A price change applies to all sales for that pack today and carries forward.':'Past price corrections apply only to the selected date.'}</p>`
}
const filtered=()=>data.variants.filter(v=>(v.product+' '+v.pack).toLowerCase().includes(search.trim().toLowerCase())&&(!pack||v.pack===pack)&&(!filter||filter===status(preview(v))))
const needsPrice=v=>Number.isNaN(v.price)||(v.sold>0&&v.price==null)
function cell(v,k){
  const draft=draftFor(v.id)
  const raw=draft?.[k]??value(gridRow(v),k)
  if(!shop&&editing()&&['sold','returned'].includes(k)) return `<button class="plain pick-client" data-action="pick-client" aria-label="Select a client to edit ${fields[k]}">${esc(raw)}</button>`
  if(!editing()||(!admin&&!['sold','returned','price'].includes(k))) return esc(raw||'—')
  const invalid=k==='price'&&needsPrice(preview(v))
  return `<input class="cell${draft&&k in draft?' dirty':''}" data-row="${v.id}" data-key="${k}" aria-invalid="${invalid}" aria-label="${esc(v.product+' '+v.pack+' '+fields[k])}" inputmode="${k==='price'?'decimal':k==='adjusted'?'text':'numeric'}" value="${esc(raw)}" placeholder="${invalid?'Required':'—'}" maxlength="10">`
}
const currentStock=v=>v.stock<v.held||!Number.isFinite(v.stock)?'<small role="alert">Invalid quantity</small>':fmt(v.stock)
function updateTable(){
  const list=filtered()
  if(handheld()){
    $('#count').textContent=new Set(list.map(v=>v.product)).size
    $('#table').innerHTML=phone.groups({list,preview,expanded,mode,shop,cell,editing:editing(),admin,fields,
      dirty:draftFor,currentStock,revenue,openRows,money})
    return
  }
  $('#count').textContent=list.length+' packs'
  $('#table').innerHTML=list.length?`<table><thead><tr><th>Product</th><th>Size</th>${Object.values(fields).map(x=>'<th>'+x+'</th>').join('')}<th>Current</th><th>Revenue</th></tr></thead>
    <tbody>${list.map(v=>{
      const p=preview(v)
      return `<tr><td><div class="product">${image(v)}${admin?`<button class="plain" data-variant="${v.id}">${esc(v.product)}</button>`:esc(v.product)}</div></td><td><span class="size">${esc(v.pack)}</span></td>
      ${Object.entries(fields).map(([k,name])=>`<td data-label="${name}" class="${k}">${cell(v,k)}</td>`).join('')}
      <td data-label="Current" class="stock">${currentStock(p)}</td><td data-label="Revenue" class="revenue">${revenue(p)}</td></tr>`
    }).join('')}</tbody></table>`:'<p class="empty">No packs match these filters.</p>'
}
app.oninput=e=>{
  const input=e.target
  const {row,key}=input.dataset
  if(!row||saving||(!shop&&['sold','returned'].includes(key))) return
  const buffer=buffers.get(draftKey())||{edits:new Map(),original:new Map(),shop,day:data.day}
  const v=variant(Number(row)), base=gridRow(v), draft=buffer.edits.get(v.id)||{}
  const id=row+':'+key
  const raw=input.value
  const same=raw===value(base,key)||(raw!==''&&value(base,key)!==''&&Number(raw)===Number(value(base,key)))
  if(same){
    delete draft[key]
    buffer.original.delete(id)
  }else{
    if(!(key in draft)) buffer.original.set(id,value(base,key))
    draft[key]=raw
  }
  if(Object.keys(draft).length) buffer.edits.set(v.id,draft)
  else buffer.edits.delete(v.id)
  if(buffer.edits.size) buffers.set(draftKey(),buffer)
  else buffers.delete(draftKey())
  const p=preview(v), tr=input.closest(handheld()?'[data-pack-id]':'tr')
  const price=tr.querySelector('[data-key="price"]')
  price.setAttribute('aria-invalid',String(needsPrice(p)))
  price.placeholder=needsPrice(p)?'Required':'—'
  tr.querySelector('.stock').innerHTML=currentStock(p)
  tr.querySelector('.revenue').textContent=revenue(p)
  input.classList.toggle('dirty',key in draft)
  const values=totalValues()
  $('#summary').innerHTML=totals(values)
  if(handheld()){
    tr.classList.toggle('changed',!!draftFor(v.id))
    tr.querySelector('.phone-price').textContent=Number.isFinite(p.price)?money(p.price):'Set price'
    if(needsPrice(p)) showPack(tr,true)
    const group=tr.closest('.phone-product')
    const visible=[...group.querySelectorAll('[data-pack-id]')].map(el=>variant(Number(el.dataset.packId)))
    const count=sum('stock',visible.map(preview))
    group.querySelector('.product-qty').innerHTML=(Number.isFinite(count)?fmt(count):'—')+'<small>packs</small>'
    group.querySelector('.product-heading span small').textContent=visible.length+(visible.length===1?' size':' sizes')+
      (visible.some(x=>draftFor(x.id))?' · Unsaved':'')
    $('#phone-bill').textContent=values.revenue
    $('#savebar').hidden=!shop&&!pending()
  }
  $('#savebar button').disabled=!pending()
  $('#sync').textContent=syncLabel()
  $('#sync').classList?.toggle('live',syncLabel()==='Live')
}
function describeDraft(buffer,conflictsOnly=false){
  const lines=[]
  for(const [id,edit] of buffer.edits){
    const v=clientRow(variant(id),buffer.shop)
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
  const key=draftKey(), buffer=buffers.get(key)
  if(!buffer||!editing()) return
  for(const id of buffer.edits.keys()){
    const v=preview(variant(id))
    if(needsPrice(v)){
      if(handheld()){
        expanded.add(v.product)
        openRows.add(id)
        updateTable()
      }
      const selector=`[data-row="${id}"][data-key="price"]`
      if(!$(selector)){
        search=pack=filter=''
        render()
      }
      const price=$(selector)
      price.scrollIntoView({block:'center',inline:'center'})
      price.focus({preventScroll:true})
      return notice('Enter the selling price per pack for '+v.product+' '+v.pack+'. Your edits are still here.')
    }
    if(!Number.isFinite(v.stock)||v.stock<v.held){
      if(handheld()){
        expanded.add(v.product)
        openRows.add(id)
        search=pack=filter=''
        render()
        $(`[data-pack-id="${id}"]`)?.scrollIntoView({block:'center'})
      }
      return notice('Check quantities and price for '+v.product+' '+v.pack)
    }
    rows.push({id,...Object.fromEntries(Object.keys(fields).map(k=>[k,v[k]]))})
  }
  const conflicts=describeDraft(buffer,true)
  if(conflicts&&!window.confirm('These cells changed since you edited them. Replace the saved values with your edits?\n\n'+conflicts)) return
  saving=true
  app.inert=true
  try{
    if(data.legacyClients&&shop){
      await api('entry',phone.linkedEntry(rows,id=>clientRow(variant(id),shop),writeContext(),shop))
    }else{
      await api('sheet',{...writeContext(),rows,...(shop?{client:shop}:{})})
    }
    correction=null
    buffers.delete(key)
    await refresh(true)
    notice(buffer.shop?'Saved for '+buffer.shop:'Changes saved')
    feedback('saved')
  }catch(err){
    if(err.status===409) await refresh(true)
    notice(err.status===409&&err.message.includes('Someone else')?'Latest values loaded. Your edits are still highlighted.':err.message)
  }
  finally{saving=false;app.inert=false}
}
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
function paymentForm({client,id}){
  const c=data.accounts.find(a=>a.name===client)
  const p=id&&c.payments.find(p=>p.id===id)
  const context={client,day:data.day,version:data.version,request_id:crypto.randomUUID()}
  const due=(c.balance/100).toFixed(2)
  form(p?'Reverse payment?':'Record payment',`
    <div class="bill"><strong>${esc(client)}</strong><small>${p?'Received on '+p.day:'Outstanding today'}</small>
    <strong>${money(p?p.amount:c.balance)}</strong></div>
    ${p?'<p>This adds the payment back to the balance and keeps the original receipt in the history.</p>':`
    <label>Amount received (₹)<input required name="amount" type="number" inputmode="decimal" min="0.01" max="${due}" step="0.01" placeholder="0.00"></label>
    <button type="button" class="plain" data-full>Pay in full · ${money(c.balance)}</button>
    <p id="remaining" aria-live="polite">Remaining due · ${money(c.balance)}</p>`}
    <label>${p?'Reason for reversal':'Note or payment reference (optional)'}<input name="note" maxlength="160" ${p?'required':''}></label>`,
    p?'Reverse payment':'Save payment',b=>api('payment',{...context,note:b.note,
      ...(p?{reversal_of:id,amount:p.amount}:{amount:Math.round(Number(b.amount)*100)})}))
  if(!p){
    const amount=dialog.querySelector('[name="amount"]')
    amount.oninput=()=>{
      const left=c.balance-Math.round(Number(amount.value)*100)
      $('#remaining').textContent=left<0?'Amount exceeds balance':'Remaining due · '+money(left)
    }
    dialog.querySelector('[data-full]').onclick=()=>{amount.value=due;amount.oninput()}
  }
}
function settlementDetail(c){
  const today=data.day===data.today
  const bills=Object.entries(c.bills).filter(([,b])=>b.sold).sort(([a],[b])=>b.localeCompare(a))
  return `<div class="detail">
    ${today&&c.balance>0?`<button class="primary" data-action="payment" data-client="${esc(c.name)}">Record payment</button>`:''}
    ${c.unpriced?`<p>${fmt(c.unpriced)} unpriced packs excluded from the bill.</p>`:''}
    <h3>Daily bills</h3>${bills.map(([d,b])=>`<div class="transaction"><span>${d}<small>${fmt(b.sold)} sold</small></span>
      <strong>${money(b.amount)}${b.unpriced?' + '+fmt(b.unpriced)+' unpriced':''}</strong></div>`).join('')||'<p>No bills in this period.</p>'}
    <h3>Payment history</h3>${c.payments.map(p=>`<div class="transaction">
      <div>${p.reversal_of?'Reversal':p.reversed?'Payment · reversed':'Payment'}<small>${p.day} · ${p.time} · ${user(p.author)}</small>
        ${p.note?`<small>${esc(p.note)}</small>`:''}</div>
      <strong>${p.reversal_of?'−':''}${money(p.amount)}</strong>
      ${admin&&today&&!p.reversed&&!p.reversal_of?`<button data-action="reverse" data-id="${p.id}" data-client="${esc(c.name)}">Reverse</button>`:''}
      </div>`).join('')||'<p>No payments recorded.</p>'}
    </div>`
}
function settlementView(list){
  list.sort((a,b)=>b.balance-a.balance||a.name.localeCompare(b.name))
  const owing=list.filter(c=>c.balance>0)
  const credit=-sum('balance',list.filter(c=>c.balance<0))
  if(data.day<data.settlementsFrom) return `<p>Settlement tracking starts on ${data.settlementsFrom}. Earlier sales are in Overview and have no opening dues.</p>`
  return `<p>From ${data.settlementsFrom} through ${data.day}. Bills use sold × daily price. Returns restore stock only.</p>
    ${data.day!==data.today?'<p>Choose Today to record a payment.</p>':''}
    ${summaryCards([['Billed',money(sum('billed',list))],['Received',money(sum('paid',list))],['Outstanding',money(sum('balance',owing))],['Clients with dues',fmt(owing.length)]])}
    ${credit?`<p>Client credit · ${money(credit)}. Credits stay with the individual client.</p>`:''}
    <section class="panel"><div class="toolbar"><h2>Client balances</h2>${clientFilter()}</div>
    ${list.map(c=>`<details ${shopAttrs(c)}>
      <summary><div><strong>${esc(c.name)}${c.active?'':' · Deleted'}</strong>
        <small>Billed ${money(c.billed)} · Received ${money(c.paid)}${c.unpriced?' · '+fmt(c.unpriced)+' unpriced':''}</small></div>
        <b class="${c.balance>0?'due':'paid'}">${c.balance>0?'Due '+money(c.balance):c.balance<0?'Credit '+money(-c.balance):c.unpriced?'Check price':c.billed?'Settled':'No dues'}</b>${icon('more')}</summary>
      ${settlementDetail(c)}</details>`).join('')||'<p class="empty">No clients yet.</p>'}
    </section>`
}
const clientFilter=()=>`<input type="search" id="findClient" aria-label="Search clients" value="${esc(clientSearch)}" placeholder="Search clients">`
const shopAttrs=c=>`data-shop="${esc(c.name)}" ${c.name.toLowerCase().includes(clientSearch.trim().toLowerCase())?'':'hidden'}`
function clientView(){
  if(!data.clients) return '<p>Loading clients…</p>'
  const tabs=`<div class="segments client-tabs" role="group" aria-label="Clients">
    <button data-pane="overview" aria-pressed="${clientPane==='overview'}">Overview</button>
    <button data-pane="settlements" aria-pressed="${clientPane==='settlements'}">Settlements</button></div>`
  if(clientPane==='settlements'&&data.legacyClients) return tabs+'<p class="hint">Settlements need the inventory server update. Payments are unavailable until then.</p>'
  if(clientPane==='settlements') return tabs+settlementView([...data.accounts])
  const accounts=new Map(data.accounts.map(c=>[c.name,{name:c.name,active:c.active,sold:0,returned:0,revenue:0,unpriced:0,items:[]}]))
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
  const list=[...accounts.values()].sort((a,b)=>b.active-a.active||b.revenue-a.revenue||b.sold-a.sold||a.name.localeCompare(b.name))
  return tabs+`<p>All client activity through ${data.day}. Totals use each day’s pack price.</p>
    ${summaryCards([['Active clients',data.clientNames.length],['Linked sales · packs',fmt(linked)],['Linked returns',fmt(returns)],['Client revenue',money(sum('revenue',list))]])}
    <section class="panel"><div class="toolbar"><h2>Retailers</h2>
      ${clientFilter()}</div>
      ${list.map(c=>`<details ${shopAttrs(c)}>
        <summary><div><strong>${esc(c.name)}${c.active?'':' · Deleted'}</strong><small>${fmt(c.sold)} sold · ${fmt(c.returned)} returned</small></div><b>${amountLabel(c)}</b>${icon('more')}</summary>
        <div class="detail">
          ${handheld()&&c.active?`<div class="client-actions"><button data-action="open-inventory" data-client="${esc(c.name)}">${icon('stock')}Open in Inventory</button></div>`:''}
          ${admin&&!data.legacyClients?`<div class="client-actions"><button data-action="${c.active?'delete-client':'restore-client'}" data-client="${esc(c.name)}">${c.active?'Delete':'Restore'} client</button></div>`:''}
          ${!c.items.length?'<p>No sales or returns yet.</p>':''}
          <h3>By product</h3>${clientProducts(c.items)}
          <h3>Transactions</h3>
          ${c.items.map(r=>`<div class="transaction"><div><strong>${packName(r.variant)}</strong>
          <small>${r.day} · ${r.time} · ${entries[r.kind]}${r.note?' · '+esc(r.note):''}</small></div>
          <span>${fmt(signedQty(r))} packs${r.kind.endsWith('sale')?' · '+(r.price==null?'Unpriced':money(signedQty(r)*r.price)):''}</span></div>`).join('')}
        </div></details>`).join('')||'<p class="empty">The founder can add clients here before the first sale.</p>'}
    </section>
    <p class="hint">Without a client · ${fmt(data.total.sold-linked)} sold · ${fmt(data.total.returned-returns)} returned. ${editing()?'Use Link existing sale or return for today’s grid entries.':''}</p>
    ${data.total.unpriced?`<p>Revenue excludes ${fmt(data.total.unpriced)} packs without a daily price.</p>`:''}`
}
function analysisView(){return dashboard(data,handheld())}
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
  ${correcting()?'<button data-tab="stock">Edit inventory</button>':editing()?(dayPending(data.day)?'<button data-tab="stock">Review unsaved inventory before closing</button>':'<button data-action="close" class="primary">Close business day</button>'):''}</div></section>`
}
function download(){
  const list=(tab==='close'?data.variants:filtered()).map(preview)
  const client=tab==='stock'&&shop
  const records=[['Date',...(client?['Client']:[]),'Product','Pack','Weight (g)',...Object.values(fields),'Current','Revenue (INR)'],
    ...list.map(v=>[data.day,...(client?[client.replace(/^[=+@-]/,"'$&")]:[]),v.product,v.pack,v.grams,...Object.keys(fields).map(k=>value(v,k)),v.stock,v.revenue==null?'':(v.revenue/100).toFixed(2)])]
  exportCsv('dosi-inventory-'+data.day+'.csv',
    records.map(r=>r.map(c=>'"'+String(c??'').replaceAll('"','""')+'"').join(',')).join('\r\n'))
}
init()
