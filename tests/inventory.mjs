import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=process.argv[2]
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
function client(){
  let cookie=''
  return async (path,body,status=200)=>{
    const r=await fetch(base+'/api/'+path,{method:body?'POST':'GET',
      headers:{Origin:base,Cookie:cookie,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined})
    const raw=await r.text()
    assert.equal(r.status,status,path+' '+raw.slice(0,400))
    cookie=r.headers.get('set-cookie')?.split(';')[0]??cookie
    return JSON.parse(raw)
  }
}
const boss=client(), worker=client()
for(const [url,expected] of [['/',/Staff sign in/],['/dashboard/',/app.js/],['/dashboard/app.js',/function overview/],['/dashboard/styles.css',/media/]]){
  const page=await fetch(base+url)
  assert.equal(page.status,200)
  if(url.endsWith('.js')) assert.match(page.headers.get('content-type'),/javascript/)
  assert.match(await page.text(),expected)
}
assert.equal((await fetch(base+'/.inventory-data/setup-key')).status,404)
const password=randomUUID()
await worker('state',null,401)
await boss('setup',{key:process.env.SETUP_KEY,name:'Owner',username:'owner',password})
await boss('staff',{name:'Sales rep',role:'sales',username:'staff',password})
await worker('login',{username:'staff',password})
await worker('staff',{name:'Forbidden',role:'manager',username:'example',password},403)
let {day,variants,staff}=await boss('state')
assert.equal(variants.length,32)
const [a,b]=variants.map(v=>v.id)
const carrier=staff.find(x=>x.role==='sales').id
const move=(kind,qty,extra={})=>({day,request_id:randomUUID(),kind,items:[{id:a,qty}],note:'Test Store',...extra})
await worker('movement',move('receipt',1),403)
await boss('movement',move('opening',100,{items:variants.map((v,i)=>({id:v.id,qty:i===1?10:i===2?245:i===3?500:100}))}))
await boss('movement',move('opening',12),409)
await boss('movement',move('receipt',5))
await boss('movement',move('issue',40,{carrier}))
await boss('staff',{id:carrier},409)
let sale=move('sale',12,{carrier,amount:15000})
await worker('movement',sale)
assert.ok((await worker('movement',sale)).replayed)
await worker('movement',move('return',2,{carrier}))
await boss('movement',move('unload',30,{carrier}))
const before=await boss('state')
assert.equal(before.variants[0].held,0)
assert.equal(before.variants[0].stock,95)
assert.equal(before.variants[0].warehouse,95)
assert.equal(before.variants[0].opening,100)
assert.equal(before.variants[0].sold,12)
assert.equal(before.variants[0].returned,2)
assert.equal((await worker('state')).staff.length,1)
assert.ok((await boss('state?since='+before.tag)).unchanged)
await worker('movement',move('sale',1,{items:[{id:a,qty:1},{id:b,qty:11}]}),409)
assert.equal((await boss('state')).variants[0].stock,95)
const attempts=await Promise.all([worker,boss].map(async f=>{
  try{await f('movement',move('sale',8,{items:[{id:b,qty:8}]}));return 'ok'}
  catch(e){if(e.actual===409&&e.message.includes('Insufficient'))return 'denied';throw e}
}))
assert.deepEqual(attempts.sort(),['denied','ok'])
assert.equal((await boss('state')).variants[1].stock,2)
await Promise.all(Array.from({length:57},async()=>assert.equal((await boss('state')).variants.length,32)))
console.log('PASS inventory, 57 simultaneous reads, roles, rollback, competing sales, retries and transfers')
const {verify}=await import('./inventory-ui.mjs')
await verify(boss,worker)
await worker('close',{day,version:before.version},403)
await boss('close',{day,version:before.version},409)
await boss('close',{day,version:(await boss('state')).version})
await worker('movement',move('sale',1),409)
assert.ok((await boss('state')).closed)
await boss('staff',{id:carrier})
await worker('state',null,401)
console.log('PASS closing and account revocation')
