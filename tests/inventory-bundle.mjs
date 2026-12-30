import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {setImmediate} from 'node:timers/promises'
import {mobileDocument} from '../mobile/bundle.mjs'
import {linkedEntry} from '../inventory/web/handheld.js'

const html=mobileDocument()
if(process.argv[2]) assert.equal(readFileSync(process.argv[2],'utf8'),html)
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1])
assert.equal(scripts.length,2)
for(const js of scripts) assert.ok(html.includes("'sha256-"+createHash('sha256').update(js).digest('base64')+"'"))
assert.doesNotMatch(html,/<script src=|<link rel="stylesheet"|127\.0\.0\.1:4080/)
assert.match(html,/\.phone-totals\s*\{/)
const day='2026-12-30'
const user={id:4,role:'founder',name:'Test'}
const variant={id:1,product:'Haldi Powder',image:'haldi',pack:'100 g',price:2500,opening:14,added:0,sold:5,returned:0,adjusted:0,stock:9,held:0}
const placed={day,variant:1,client:'Dawat',kind:'sale',price:2500,qty:2}
for(const platform of ['android','ios']){
  for(const legacy of [true,false]){
    const events={},els=new Map(),requests=[]
    const el=s=>{
      if(!els.has(s)) els.set(s,{id:'',classList:{toggle(){}},setAttribute(){},querySelector:el,querySelectorAll:()=>[],
        showModal(){this.open=true},close(){this.open=false}})
      return els.get(s)
    }
    const app=el('#app')
    const context={setInterval(){},setTimeout(){},clearTimeout(){},URLSearchParams,location:new URL('https://inventory.dosispices.site/dashboard/'),
      navigator:{userAgent:platform==='android'?'Android DosiInventory/1':'iPhone'},
      document:{documentElement:{dataset:{bundled:'true'}},querySelector:el,activeElement:{id:''},addEventListener(k,fn){(events[k]??=[]).push(fn)}},
      window:{addEventListener(){},scrollTo(){},matchMedia:q=>({matches:q.includes('dark'),addEventListener(){}})},
      fetch:async (path,options)=>{
        requests.push({path,body:options.body&&JSON.parse(options.body)})
        const state={day,today:day,user,version:5,tag:'version5',closed:false,clientNames:['Dawat'],variants:[variant],edits:[],history:[],staff:[user],holdings:[]}
        if(path.includes('view=clients')) Object.assign(state,{clients:[placed],total:{sold:5,returned:0}})
        if(!legacy) Object.assign(state,{clientTotals:[placed],accounts:[{name:'Dawat',active:true,paid:0,billed:5000,balance:5000,payments:[],bills:{}}],settlementsFrom:'2026-12-29'})
        return {ok:true,json:async()=>path==='/api/session'?{user}:state}
      }}
    if(platform==='ios') context.webkit={messageHandlers:{DosiExport:{postMessage(){}}}}
    for(const js of scripts) runInNewContext(js,context)
    await setImmediate()
    assert.equal(context.document.documentElement.dataset.theme,'dark')
    for(const label of ['phone-header','Day revenue','Select client','Add entry','Search spices','Clients','Analysis','Activity','More']) assert.ok(app.innerHTML.includes(label),label)
    assert.match(el('#table').innerHTML,/Haldi Powder/)
    const click=async dataset=>{for(const fn of events.click) await fn({target:{closest:s=>s==='button'?{dataset}:null}})}
    await click({action:'select-shop',client:'Dawat'})
    assert.match(app.innerHTML,/Save for Dawat/)
    assert.match(app.innerHTML,/₹50\.00/)
    const group={querySelectorAll:()=>[{dataset:{packId:'1'}}],querySelector:el}
    const row={querySelector:el,querySelectorAll:()=>[],classList:{toggle(){}},closest:()=>group}
    app.oninput({target:{dataset:{row:'1',key:'sold'},value:'3',classList:{toggle(){}},closest:()=>row}})
    await click({action:'save'})
    const writes=requests.filter(r=>r.body)
    assert.equal(writes.length,1)
    assert.equal(writes[0].body.client,'Dawat')
    assert.equal(writes[0].path,legacy?'/api/entry':'/api/sheet')
    if(legacy) assert.equal(writes[0].body.items[0].qty,1)
    else assert.equal(writes[0].body.rows[0].sold,3)
    await click({tab:'clients'})
    await click({pane:'settlements'})
    assert.match(app.innerHTML,legacy?/server update/:/Record payment/)
    console.log('PASS bundled dashboard, client save and settlements',platform,legacy?'old API':'current API')
  }
}
assert.throws(()=>linkedEntry([{...variant,sold:6,returned:1}],()=>variant,{},'Dawat'),/separate saves/)
