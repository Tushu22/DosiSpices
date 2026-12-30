// Drive the handheld controller against the disposable Flask/Postgres server.
// Stub only DOM primitives. Two separately authenticated sessions share the real ledger.
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'

export async function phoneTest(boss,worker){
  const originals={fetch,document,window,setInterval,FormData}
  const els=new Map(),events={},haptics=[]
  const el=selector=>{
    if(!els.has(selector)) els.set(selector,{
      id:'',classList:{toggle(){}},setAttribute(){},querySelector:el,querySelectorAll:()=>[],
      showModal(){this.open=true},close(){this.open=false}
    })
    return els.get(selector)
  }
  const app=el('#app'),dialog=el('dialog')
  globalThis.document={activeElement:{id:''},querySelector:el,addEventListener:(k,f)=>events[k]=f}
  globalThis.window={scrollTo(){},matchMedia:()=>({matches:true,addEventListener(){}})}
  globalThis.setInterval=()=>0
  globalThis.DosiFeedback={postMessage:e=>haptics.push(e)}
  globalThis.FormData=class {constructor(pairs){return pairs}}
  const click=(dataset,extra={})=>events.click({target:{closest:()=>({dataset,...extra})}})
  const submit=async fields=>{
    el('.primary').disabled=false
    await dialog.onsubmit({preventDefault(){},target:Object.entries(fields)})
    assert.equal(dialog.open,false,el('.error').textContent)
  }
  const requests=[]
  const connect=client=>{
    globalThis.fetch=async (path,opts)=>{
      const wrapped=globalThis.fetch
      globalThis.fetch=originals.fetch
      try{
        const body=opts?.body&&JSON.parse(opts.body)
        requests.push({path,body})
        const data=await client(path.slice('/api/'.length),body)
        return {ok:true,json:async()=>data}
      }finally{globalThis.fetch=wrapped}
    }
  }
  try{
    const state=await boss('state')
    const [a,,b]=state.variants
    const shop='Central Stores'
    const start=state.clientTotals.find(t=>t.client===shop&&t.variant===a.id&&t.kind==='sale').qty
    const baseBalance=(await boss('state?view=clients')).accounts.find(c=>c.name===shop).balance
    const rows=[a,b].map(v=>({dataset:{packId:String(v.id)}}))
    const group={querySelectorAll:()=>rows,querySelector:el}
    function input(v,key,value){
      const row={dataset:{packId:String(v.id)},querySelector:el,querySelectorAll:()=>[],classList:{toggle(){}},closest:()=>group}
      const target={dataset:{row:String(v.id),key},value:String(value),classList:{toggle(){}},closest:()=>row}
      target.dispatchEvent=()=>app.oninput({target})
      return target
    }
    const edit=(v,key,value)=>app.oninput({target:input(v,key,value)})
    for(const client of [worker,boss]){
      connect(client)
      await import('../inventory/web/app.js?phone='+String(client===boss))
      for(let i=0;i<250&&!app.innerHTML?.includes('phone-header');i++)
        await new Promise(resolve=>setTimeout(resolve,10))
      assert.match(app.innerHTML,/phone-header/)
      assert.match(app.innerHTML,/Select client/)
      assert.equal(el('#table').innerHTML.match(/data-product=/g).length,8)
      assert.doesNotMatch(el('#table').innerHTML,/data-step=/)
      await click({action:'account'})
      assert.equal(dialog.innerHTML.includes('Manage team'),client===boss)
      assert.equal(dialog.innerHTML.includes('Day close'),client===boss)
      await click({action:'cancel'})
      await click({action:'pick-client'})
      assert.match(dialog.innerHTML,/Central Stores/)
      assert.equal(dialog.innerHTML.includes('data-action="newClient"'),client===boss)
      await click({action:'select-shop',client:shop})
      assert.match(app.innerHTML,/Save for Central Stores/)
      assert.match(el('#table').innerHTML,/data-step="1"/)
      assert.equal(el('#table').innerHTML.includes('data-key="opening"'),client===boss)
      if(client===worker){
        const field=input(a,'sold',start)
        await click({step:'1'},{closest:()=>({querySelector:()=>field})})
        assert.equal(field.value,String(start+1))
        edit(b,'price','80')
        edit(b,'sold','2')
        await click({mode:'returned'})
        edit(b,'returned','1')
        await click({action:'select-shop',client:'Dawat'})
        assert.match(app.innerHTML,/Unsaved · Central Stores/)
        await click({action:'resume',client:shop})
        assert.match(el('#table').innerHTML,/cell dirty/)
        await click({action:'save'})
        const batch=requests.filter(r=>r.path==='/api/sheet')
        assert.equal(batch.length,1)
        assert.equal(batch[0].body.client,shop)
        assert.equal(batch[0].body.rows.length,2)
        globalThis.fetch=originals.fetch
        const result=await boss('state?view=clients')
        assert.equal(result.variants[0].stock,a.stock-1)
        assert.equal(result.variants[2].stock,b.stock-1)
        assert.equal(result.accounts.find(c=>c.name===shop).balance,baseBalance+a.price+16000)
        connect(worker)
        await click({tab:'clients'})
        await click({pane:'settlements'})
        await click({action:'payment',client:shop})
        await submit({amount:'10.25',note:'Mobile test receipt'})
        assert.doesNotMatch(app.innerHTML,/data-action="reverse"/)
      }else{
        await click({tab:'clients'})
        await click({pane:'settlements'})
        assert.match(app.innerHTML,/Mobile test receipt/)
        const id=app.innerHTML.match(/data-action="reverse" data-id="([^"]+)" data-client="Central Stores"/)[1]
        await click({action:'reverse',client:shop,id})
        await submit({note:'Fixture reset'})
        await click({pane:'overview'})
        await click({action:'open-inventory',client:shop})
        edit(a,'sold',start)
        edit(b,'sold',0)
        edit(b,'returned',0)
        await click({action:'save'})
      }
      await click({tab:'analysis'})
      assert.match(app.innerHTML,/report-filters/)
      await click({tab:'activity'})
      assert.match(app.innerHTML,/Central Stores/)
      assert.doesNotMatch(app.innerHTML,/data-action="add"/)
      app.innerHTML=''
      await setImmediate()
      globalThis.fetch=originals.fetch
    }
    const after=await boss('state?view=clients')
    assert.equal(after.accounts.find(c=>c.name===shop).balance,baseBalance)
    assert.equal(after.variants[0].stock,a.stock)
    assert.equal(after.variants[2].stock,b.stock)
    assert.ok(haptics.includes('step')&&haptics.includes('saved'))
    console.log('PASS phone controller, two sessions, single-client multi-pack save, shared stock, payment and reversal')
  }finally{
    delete globalThis.DosiFeedback
    Object.assign(globalThis,originals)
  }
}
