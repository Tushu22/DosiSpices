// Component smoke test using the actual API responses. Layout still requires a browser.
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {weight} from '../inventory/web/ui.js'
export async function verify(boss,worker){
  const original=globalThis.fetch
  const elements=new Map()
  const handlers={}
  function element(selector){
    if(!elements.has(selector)) elements.set(selector,{
      id:selector.slice(1),value:'',querySelector:element,
      showModal(){this.open=true},close(){this.open=false}
    })
    return elements.get(selector)
  }
  const click=dataset=>handlers.click({target:{closest:()=>({dataset})}})
  const app=element('#app'),dialog=element('dialog')
  globalThis.location={hash:'',pathname:'/dashboard/',hostname:'127.0.0.1'}
  globalThis.history={replaceState(){}}
  globalThis.window={scrollTo(){}}
  globalThis.document={querySelector:element,activeElement:{id:''},addEventListener:(k,h)=>handlers[k]=h}
  const oldInterval=globalThis.setInterval
  globalThis.setInterval=()=>{}
  try{
    for(const client of [boss,worker]){
      globalThis.fetch=original
      const session=await client('session')
      const state=await client('state')
      Object.assign(state,await client('state?view=clients'),await client('state?view=analysis'))
      const requests=[]
      let current={...state,clientTotals:undefined,accounts:undefined}
      globalThis.fetch=async (path,opts)=>{
        requests.push({path,body:opts?.body})
        return {ok:true,json:async()=>path==='/api/session'?session:current}
      }
      await import('../inventory/web/app.js?role='+session.user.role)
      await setImmediate()
      assert.match(app.innerHTML,/Start-Inventory\.cmd/)
      assert.doesNotMatch(app.innerHTML,/data-action="newClient"/)
      current=state
      await click({action:'retryServer'})
      assert.doesNotMatch(app.innerHTML,/Record sale|Stock actions|My stock/)
      assert.equal(element('#table').innerHTML.match(/<tr>/g).length,33)
      assert.match(element('#table').innerHTML,/Haldi Powder/)
      assert.ok(weight(state.variants,'warehouse').includes('sachets'))
      element('#search').oninput({target:{value:'haldi'}})
      assert.equal(element('#table').innerHTML.match(/<tr>/g).length,5)
      assert.match(element('#table').innerHTML,/Revenue/)
      assert.doesNotMatch(element('#table').innerHTML,/<th>Status|class="status"/)
      assert.doesNotMatch(element('#table').innerHTML,/data-key="(sold|returned)"/)
      await app.onchange({target:{id:'stock-client',value:'Test Store'}})
      assert.match(app.innerHTML,/data-action="save" disabled>Save for Test Store/)
      assert.doesNotMatch(app.innerHTML,/data-action="discard"/)
      for(const key of ['opening','added','returned','adjusted','sold','price']){
        assert.equal(element('#table').innerHTML.includes('data-key="'+key+'"'),client===boss||['price','sold','returned'].includes(key))
      }
      const price={setAttribute(k,v){this[k]=v},scrollIntoView(){},focus(){this.focused=true}}
      const cells={'.stock':{},'.revenue':{},'[data-key="price"]':price}
      const row=String(state.variants[0].id)
      elements.set(`[data-row="${row}"][data-key="price"]`,price)
      for(const [key,value] of [['sold','3'],['price','25.50'],['returned','2']]){
        app.oninput({target:{dataset:{row,key},value,classList:{toggle(){}},closest:()=>({querySelector:k=>cells[k]})}})
        if(key==='sold'){
          await click({action:'save'})
          assert.equal(price.focused,true)
          assert.equal(price['aria-invalid'],'true')
          assert.match(element('#notice').textContent,/selling price per pack/)
        }
      }
      assert.equal(price['aria-invalid'],'false')
      assert.equal(cells['.revenue'].textContent,'₹76.50')
      assert.equal(cells['.stock'].innerHTML,'104')
      await click({tab:'clients'})
      assert.match(app.innerHTML,/Test Store/)
      assert.doesNotMatch(app.innerHTML,/data-action="add"|data-entry=/)
      assert.equal(app.innerHTML.includes('data-action="newClient"'),client===boss)
      assert.equal(app.innerHTML.includes('data-action="delete-client"'),client===boss)
      current={...state,accounts:undefined}
      await click({tab:'clients'})
      assert.match(app.innerHTML,/Inventory server update required/)
      current=state
      await click({action:'retryServer'})
      assert.equal(app.innerHTML.includes('data-action="newClient"'),client===boss)
      await click({pane:'settlements'})
      assert.match(app.innerHTML,/Outstanding/)
      assert.match(app.innerHTML,/Payment history/)
      await click({pane:'overview'})
      assert.match(app.innerHTML,/draft-dot/)
      await click({tab:'analysis'})
      assert.equal(app.innerHTML.match(/data-month=/g).length,12)
      await click({tab:'activity'})
      assert.match(app.innerHTML,/Daily activity/)
      if(client===boss){
        await click({tab:'close'})
        assert.match(app.innerHTML,/Review unsaved inventory/)
      }
      await click({tab:'stock'})
      assert.match(app.innerHTML,/id="savebar"\s*>/)
      assert.match(element('#table').innerHTML,/class="cell dirty" [^>]*value="25.50"/)
      const dateChange=value=>app.onchange({target:{dataset:{},id:'day',value}})
      current={...state,day:'2020-01-01'}
      await dateChange(current.day)
      assert.doesNotMatch(element('#table').innerHTML,/25\.50|cell dirty/)
      assert.match(app.innerHTML,/Today · Unsaved edits/)
      current={...state,version:state.version+1,variants:state.variants.map((v,i)=>i?v:{...v,sold:17}),
        clientTotals:state.clientTotals.map(t=>t.variant===Number(row)&&t.kind==='sale'?{...t,qty:17}:t)}
      await dateChange(state.today)
      assert.match(element('#table').innerHTML,/cell dirty/)
      let warning=''
      window.confirm=message=>{warning=message;return false}
      await click({action:'save'})
      assert.match(warning,/17 → 3/)
      assert.ok(requests.every(r=>!r.body))
      current=state
      await dateChange(state.today)
      await app.onchange({target:{id:'stock-client',value:''}})
      assert.doesNotMatch(element('#table').innerHTML,/cell dirty/)
      assert.match(app.innerHTML,/Unsaved · Test Store/)
      assert.match(app.innerHTML,/Add entry/)
      await click({action:'add'})
      assert.equal(dialog.innerHTML.includes('data-entry="receipt"'),client===boss)
      assert.match(dialog.innerHTML,/Link existing sale/)
      await click({entry:'sale'})
      assert.match(dialog.innerHTML,/Choose client/)
      dialog.close()
      await app.onchange({target:{id:'stock-client',value:'Dawat'}})
      assert.match(app.innerHTML,/Client bill/)
      assert.match(element('#table').innerHTML,/data-key="sold"[^>]*value="0"/)
      await click({entry:'sale'})
      assert.match(dialog.innerHTML,/<strong>Dawat<\/strong>/)
      assert.doesNotMatch(dialog.innerHTML,/name="client"/)
      dialog.close()
      for(const [key,value] of [['sold','2'],['price','25.50'],['returned','1']]){
        app.oninput({target:{dataset:{row,key},value,classList:{toggle(){}},closest:()=>({querySelector:k=>cells[k]})}})
      }
      assert.equal(cells['.stock'].innerHTML,'94')
      const second=String(state.variants[2].id)
      for(const [key,value] of [['sold','3'],['price','110']]){
        app.oninput({target:{dataset:{row:second,key},value,classList:{toggle(){}},closest:()=>({querySelector:k=>cells[k]})}})
      }
      assert.equal(element('#savebar button').disabled,false)
      await app.onchange({target:{id:'stock-client',value:'Central Stores'}})
      assert.doesNotMatch(element('#table').innerHTML,/cell dirty/)
      assert.match(app.innerHTML,/Unsaved · Dawat/)
      await click({action:'resume',client:'Dawat'})
      assert.match(app.innerHTML,/Save for Dawat/)
      await click({action:'save'})
      assert.equal(dialog.open,false)
      assert.equal(requests.filter(r=>r.path==='/api/sheet').length,1)
      const direct=JSON.parse(requests.filter(r=>r.path==='/api/sheet').at(-1).body)
      assert.equal(direct.client,'Dawat')
      assert.deepEqual(direct.rows.map(r=>[r.id,r.sold,r.returned]),[[Number(row),2,1],[Number(second),3,0]])
      assert.ok(direct.rows.every(r=>!r.clients))
      assert.match(app.innerHTML,/Unsaved · Test Store/)
      assert.doesNotMatch(app.innerHTML,/Unsaved · Dawat/)
      if(client===boss){
        await click({tab:'close'})
        assert.match(app.innerHTML,/Review unsaved inventory/)
        await click({tab:'stock'})
      }
      await click({action:'resume',client:'Test Store'})
      await click({action:'save'})
      const other=JSON.parse(requests.filter(r=>r.path==='/api/sheet').at(-1).body)
      assert.equal(other.client,'Test Store')
      assert.deepEqual(other.rows.map(r=>r.sold),[3])
      assert.doesNotMatch(app.innerHTML,/Unsaved ·/)
      await click({tab:'clients'})
      assert.match(app.innerHTML,/Test Store/)
      assert.match(app.innerHTML,/By product/)
      assert.match(app.innerHTML,/Transactions/)
      assert.doesNotMatch(app.innerHTML,/data-entry=/)
      current={...state,accounts:state.accounts.map(a=>a.name!=='Dawat'?a:{
        ...a,billed:3000,paid:450,balance:2550,payments:[{day:state.day,time:'11:10',amount:450,id:'receipt',author:session.user.id}]
      })}
      await click({tab:'clients'})
      await click({pane:'settlements'})
      assert.match(app.innerHTML,/Due ₹25.50/)
      assert.equal(app.innerHTML.includes('data-action="reverse"'),client===boss)
      await click({action:'payment',client:'Dawat'})
      assert.match(dialog.innerHTML,/max="25.50"/)
      element('[name="amount"]').value='9.01'
      element('[name="amount"]').oninput()
      assert.match(element('#remaining').textContent,/₹16.49/)
      element('[data-full]').onclick()
      assert.match(element('#remaining').textContent,/₹0.00/)
      dialog.close()
      current=state
      await click({tab:'analysis'})
      assert.equal(app.innerHTML.match(/data-month=/g).length,12)
      await click({metric:'sold'})
      assert.match(app.innerHTML,/Packs sold mix/)
      assert.doesNotMatch(app.innerHTML,/Low stock/i)
      await click({range:'7'})
      assert.equal(app.innerHTML.match(/data-month=/g).length,7)
      await click({month:state.day})
      assert.match(app.innerHTML,/Clear selection/)
      await app.onchange({target:{dataset:{filter:'group'},value:'client'}})
      assert.match(app.innerHTML,/Test Store/)
      await click({report:'reset'})
      await click({tab:'activity'})
      assert.match(app.innerHTML,/Test Store/)
      assert.doesNotMatch(app.innerHTML,/data-action="add"/)
      if(client===boss){
        await click({tab:'team'})
        assert.match(app.innerHTML,/Sales rep/)
        await click({remove:app.innerHTML.match(/data-remove="(\d+)"/)[1]})
        assert.match(dialog.innerHTML,/Delete permanently/)
        dialog.close()
        await click({tab:'close'})
        assert.match(app.innerHTML,/Close business day/)
      }else assert.doesNotMatch(app.innerHTML,/data-tab="team"/)
    }
  }finally{
    globalThis.fetch=original
    globalThis.setInterval=oldInterval
  }
  console.log('PASS both roles, draft navigation, date isolation, conflict review, search, revenue and reports')
}
