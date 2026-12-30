import {esc,fmt,icon,image,roles,options,logo} from './ui.js'

const navItems={stock:'Inventory',clients:'Clients',analysis:'Analysis',activity:'Activity'}
const dayLabel=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'2-digit',timeZone:'UTC'})
const closeButton=()=>`<button class="plain" data-action="cancel" aria-label="Close">${icon('x')}</button>`
export function accountMenu(user,themeButton){
  return `<div class="toolbar"><h2 id="dialog-title">More</h2>${closeButton()}</div>
    <div class="fields menu-list"><div><strong>${esc(user.name)}</strong><small>${roles[user.role]}</small></div>
    ${user.role==='founder'?`<button data-tab="team">${icon('team')}Manage team ${icon('right')}</button>
    <button data-tab="close">${icon('close')}Day close ${icon('right')}</button>`:''}
    ${themeButton}<button data-action="logout">${icon('signout')}Sign out</button></div>`
}

export function chooseShop(data,shop){
  return `<div class="toolbar"><h2 id="dialog-title">Choose client</h2>${closeButton()}</div>
    <div class="fields menu-list">
      <label class="search">${icon('search')}<input type="search" id="match-shop" aria-label="Search clients" placeholder="Search clients" autocomplete="off"></label>
      ${['',...data.clientNames].map(name=>`<button data-action="select-shop" data-client="${esc(name)}" aria-pressed="${shop===name}">
        ${icon(name?'clients':'warehouse')}<span>${name?esc(name):'All clients'}${name?'':'<small>View shared stock</small>'}</span>
        ${name===shop?icon('check'):''}</button>`).join('')}
      <p id="no-shop" ${data.clientNames.length?'hidden':''}>No matching clients.</p>
      ${data.user.role==='founder'?'<button data-action="newClient" class="primary">+ Add client</button>':''}
    </div>`
}

export function shell({data,tab,shop,sync,editing,correcting,hasDraft,todayDraft,body}){
  const founder=data.user.role==='founder'
  const title={...navItems,team:'Team',close:'Day close'}[tab]
  const action=tab==='stock'&&editing?['add','Add entry']:
    founder&&tab==='clients'?['newClient','Add client']:founder&&tab==='team'?['addStaff','Add staff']:null
  const previous=data.day!==data.today
  return `<header class="phone-header"><div class="phone-brand">${logo}
    <span class="sync ${sync==='Live'?'live':''}" id="sync">${esc(sync)}</span>
    <button class="avatar" data-action="account" aria-label="Account and settings">${esc(data.user.name[0].toUpperCase())}</button></div>
    <nav aria-label="Main">
      ${Object.entries(navItems).map(([key,label])=>`<button data-tab="${key}" ${key===tab?'aria-current="page"':''}>${icon(key)}${label}
      ${key==='stock'&&hasDraft&&tab!=='stock'?'<span class="draft-dot" aria-label="Unsaved edits"></span>':''}</button>`).join('')}
      <button data-action="account" ${!navItems[tab]?'aria-current="page"':''}>${icon('dots')}More</button>
    </nav></header>
    <main class="phone-main" data-screen="${tab}">
    <div class="phone-heading"><h1>${title}</h1>
      ${action?`<button class="primary" data-action="${action[0]}">${icon('plus')}${action[1]}</button>`:''}
    </div>
    ${tab==='team'&&!previous?'':`<div class="phone-selectors">
      <label class="phone-date">${icon('calendar')}<span>${previous?dayLabel(data.day):'Today'}</span>
      <input type="date" id="day" aria-label="Business date in India" value="${data.day}" max="${data.today}"></label>
      ${tab==='stock'?`<button id="stock-client" data-action="pick-client" aria-haspopup="dialog">${icon('clients')}<span>${esc(shop||'Select client')}</span>${icon('more')}</button>`:''}
      ${previous&&tab!=='stock'?'<button data-action="today">Today</button>':''}
    </div>`}
    ${previous&&tab==='stock'?`<button class="plain go-today" data-action="today">Back to today${todayDraft?' · Unsaved edits':''}</button>`:''}
    ${['stock','close'].includes(tab)&&data.closed&&founder?`<button class="correct" data-action="${correcting?'endCorrection':'correctDay'}">${correcting?'Exit correction':'Correct closed day'}</button>`:''}
    ${body}</main>`
}

export function metrics({stock,sold,returned,revenue,shop}){
  const count=n=>Number.isFinite(n)?fmt(n):'—'
  return `<div class="summary-value"><span>${shop?'Client bill':'Day revenue'}</span><strong>${revenue}</strong></div>
    <div class="summary-stats"><span>Sold<b>${count(sold)}</b></span><span>Returns<b>${count(returned)}</b></span><span>In stock<b>${count(stock)}</b></span></div>`
}

export function inventory({variants,shop,summary,drafts,search,pack,filter,mode,editing,pending,bill,filtersOpen}){
  const sizes=[...new Set(variants.map(v=>v.pack))]
  return `<section class="phone-totals" id="summary" aria-label="Day totals">${summary}</section>
    ${drafts}
    <div class="phone-tools">
      <label class="search">${icon('search')}<input aria-label="Search products" placeholder="Search spices" type="search" value="${esc(search)}" id="search"></label>
      <button data-action="filters" aria-label="Filter inventory" aria-expanded="${filtersOpen}" class="${filter||pack?'filtered':''}">${icon('filters')}</button>
      <button data-action="export" aria-label="Download inventory CSV">${icon('export')}</button>
    </div>
    <div class="pack-filters" ${filtersOpen?'':'hidden'}>
      <select aria-label="Pack size" id="pack"><option value="">All sizes</option>${options(Object.fromEntries(sizes.map(p=>[p,p])))}</select>
      <select aria-label="Stock status" id="filter"><option value="">All statuses</option><option>In stock</option><option>Out of stock</option></select>
      <button data-action="reset-stock">Reset</button>
    </div>
    <div class="phone-section${shop&&editing?' pinned':''}"><h2>Products <small id="count"></small></h2>
      ${shop&&editing?`<div class="segments" role="group" aria-label="Edit day totals">
        <button data-mode="sold" aria-pressed="${mode==='sold'}">Sold</button>
        <button data-mode="returned" aria-pressed="${mode==='returned'}">Returns</button></div>`:''}</div>
    ${!shop&&editing?'<button class="select-hint" data-action="pick-client">Select a client to enter sales or returns '+icon('right')+'</button>':''}
    <div id="table" class="pack-groups"></div>
    <p class="hint">Prices apply to all clients for the day. Returns restore stock without reducing revenue.</p>
    ${editing?`<div id="savebar" class="phone-save" ${shop||pending?'':'hidden'}>
      <div><small>${shop?'Client bill':'Day revenue'}</small><strong id="phone-bill">${bill}</strong></div>
      <button class="primary" data-action="save" ${pending?'':'disabled'}><span>${shop?'Save for '+esc(shop):'Save changes'}</span>${icon('check')}</button></div>`:''}`
}

export function groups({list,preview,expanded,mode,shop,cell,editing,admin,fields,dirty,currentStock,revenue,openRows,money}){
  const products=new Map()
  for(const v of list){
    if(!products.has(v.product)) products.set(v.product,[])
    products.get(v.product).push(v)
  }
  function row(v){
    const p=preview(v), open=openRows.has(v.id)
    const label=esc(v.product+' '+v.pack)
    const selling=shop&&editing
    const step=n=>`<button type="button" data-step="${n}" aria-label="${n>0?'Increase':'Decrease'} ${label} ${fields[mode]}">${icon(n>0?'plus':'minus')}</button>`
    const extra=Object.keys(fields).filter(k=>!selling||k!==mode)
    return `<div class="phone-row${dirty(v.id)?' changed':''}" data-pack-id="${v.id}">
      <div class="pack-main">
        <button class="pack-info" data-action="pack-info" aria-expanded="${open}" aria-label="Edit ${label} details">
          <strong>${esc(v.pack)}</strong><small><span class="stock">${currentStock(p)}</span> in stock</small>
          <small class="phone-price">${Number.isFinite(p.price)?money(p.price):'Set price'}</small></button>
        ${selling?`<div class="stepper">${step(-1)}${cell(v,mode)}${step(1)}</div>`:
          `<div class="pack-sales"><strong>${fmt(p.sold)} sold</strong><small>${fmt(p.returned)} returned</small></div>`}
        <button class="expand-row" data-action="pack-info" aria-label="Pack details for ${label}" aria-expanded="${open}">${icon('more')}</button>
      </div>
      <div class="phone-details" ${open?'':'hidden'}>
        ${extra.map(k=>`<label>${fields[k]}<span>${cell(v,k)}</span></label>`).join('')}
        <div><small>Revenue</small><strong class="revenue">${revenue(p)}</strong></div>
        ${admin?`<button class="pack-settings" data-variant="${v.id}">${icon('edit')} Pack details</button>`:''}
      </div></div>`
  }
  return [...products].map(([product,items])=>{
    const first=items[0],open=expanded.has(product)||products.size===1
    const available=items.reduce((n,v)=>n+preview(v).stock,0)
    return `<section class="phone-product">
      <button class="product-heading" data-product="${esc(product)}" aria-expanded="${open}" ${products.size===1?'disabled':''}>
        ${image(first)}<span><strong>${esc(product)}</strong><small>${items.length} ${items.length===1?'size':'sizes'}${items.some(v=>dirty(v.id))?' · Unsaved':''}</small></span>
        <span class="product-qty">${Number.isFinite(available)?fmt(available):'—'}<small>packs</small></span>
        ${products.size===1?'':icon('more')}</button>
      <div class="pack-list" ${open?'':'hidden'}>${items.map(row).join('')}</div>
    </section>`
  }).join('')||'<p class="empty">No matching products.</p>'
}

// Older servers return linked movements in the client report and only support
// one kind of client transaction per request. Never send client totals as stock totals.
export function adaptReport(state,report){
  if(!Array.isArray(state.clientNames)||!Array.isArray(state.edits)) return false
  if(report&&(report.version!==state.version||report.day!==state.day||report.user.id!==state.user.id||
      !Array.isArray(report.clients))) return false
  const names=new Map(state.clientNames.map(name=>[name.toLowerCase(),name]))
  const totals=new Map()
  for(const row of report?.clients||[]){
    if(row.day!==state.day) continue
    const client=names.get(row.client.toLowerCase())||row.client
    const kind=row.kind.endsWith('sale')?'sale':'return'
    const key=JSON.stringify([client,row.variant,kind])
    const line=totals.get(key)||{client,variant:row.variant,kind,qty:0}
    line.qty+=row.kind.startsWith('correct_')?-row.qty:row.qty
    totals.set(key,line)
  }
  state.clientTotals=[...totals.values()]
  state.accounts=state.clientNames.map(name=>({name,active:true}))
  state.legacyClients=true
  return true
}

export function linkedEntry(rows,original,context,client){
  let kind
  const items=[]
  for(const row of rows){
    const old=original(row.id)
    if(['opening','added','adjusted'].some(k=>row[k]!==old[k]))
      throw Error('Save shared stock changes under All clients first.')
    const sale=row.sold-old.sold,returned=row.returned-old.returned
    if(row.price!==old.price&&!(sale>0&&old.price==null))
      throw Error('Save shared price changes under All clients first.')
    for(const [type,delta] of [['sale',sale],['return',returned]]){
      if(!delta) continue
      const next=(delta<0?'correct_':'')+type
      if(kind&&kind!==next) throw Error('This server needs separate saves for sales, returns and corrections.')
      kind=next
      items.push({id:row.id,qty:Math.abs(delta),price:row.price})
    }
  }
  if(!items.length) throw Error('No client quantities changed.')
  return {...context,kind,client,items,note:''}
}
