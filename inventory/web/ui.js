const paths = {
  right:'M9 5l7 7-7 7', check:'M5 12l4 4L19 6', minus:'M5 12h14',
  dots:'M5 12h.2M12 12h.2M19 12h.2M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2',
  filters:'M3 7h3m4 0h11M3 17h11m4 0h3M6 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  clients:'M3 11h18l-2-7H5zM5 11v10h14V11M9 21v-6h6v6',
  analysis:'M3 3v18h18M7 17v-5m5 5V6m5 11V9',
  stock:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  activity:'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2',
  team:'M3 21v-2a6 6 0 0 1 12 0v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 4a4 4 0 0 1 0 7m2 3q4 1 4 7',
  close:'M4 4h16v17H4z M8 2v4m8-4v4M8 13l3 3 5-6',
  plus:'M4 12h16M12 4v16', x:'M6 6l12 12M18 6L6 18',
  export:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  search:'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14m5-2 6 6',
  sale:'M4 20 20 4M8 4h12v12',
  receipt:'M20 4 4 20M4 8v12h12',
  warning:'M12 3 2 21h20zM12 10v4m0 3v.5',
  signout:'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  warehouse:'M2 21V9l10-6 10 6v12zM7 21V11h10v10M7 15h10m-10 3h10',
  more:'M6 10l6 6 6-6', edit:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4'
}
export const icon = key => '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>'
export const esc = str => String(str??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const fmt = n => n.toLocaleString('en-IN',{maximumFractionDigits:3})
export const kinds = {sale:'Record sale',opening:'Opening count',receipt:'Stock in',issue:'Issue to employee',unload:'Receive from employee',return:'Retailer return',damage:'Damaged stock',gain:'Correction (+)',loss:'Correction (−)'}
export const roles = {founder:'Founder',manager:'Employee',sales:'Employee'}
export const logo = '<img class="logo" src="/assets/logo-red.png" alt="Dosi Spices">'
export const image = v => '<img class="pack" src="/assets/products/'+esc(v.image)+'.jpg" alt="">'
export const options = obj => Object.entries(obj).map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('')
export const status = v => v.stock>0?'In stock':'Out of stock'
export function weight(list,key){
  let grams=0, unknown=0
  for(const v of list){
    if(v.grams) grams+=v.grams*v[key]
    else unknown+=v[key]
  }
  return fmt(grams/1000)+' kg'+(unknown?' + '+fmt(unknown)+' sachets':'')
}
export function exportCsv(name,contents){
  const text='\uFEFF'+contents
  const native=globalThis.DosiExport??globalThis.webkit?.messageHandlers?.DosiExport
  if(native?.postMessage){
    native.postMessage(name+'\n'+text)
    return
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
export async function api(path,body){
  const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  const data=await r.json()
  if(!r.ok) throw Object.assign(Error(data.error||'Unable to save. Please retry.'),{status:r.status})
  return data
}
