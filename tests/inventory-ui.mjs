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
  globalThis.location={hash:'',pathname:'/dashboard/'}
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
      let current=state
      globalThis.fetch=async (path,opts)=>{
        requests.push({path,body:opts?.body})
        return {ok:true,json:async()=>path==='/api/session'?session:current}
      }
      await import('../inventory/web/app.js?role='+session.user.role)
      await setImmediate()
      assert.doesNotMatch(app.innerHTML,/Record sale|Stock actions|My stock/)
      assert.equal(element('#table').innerHTML.match(/<tr>/g).length,33)
      assert.match(element('#table').innerHTML,/Haldi Powder/)
      assert.ok(weight(state.variants,'warehouse').includes('sachets'))
      element('#search').oninput({target:{value:'haldi'}})
      assert.equal(element('#table').innerHTML.match(/<tr>/g).length,5)
      assert.match(element('#table').innerHTML,/Revenue/)
      for(const key of ['opening','added','returned','adjusted','sold','price']){
        assert.ok(element('#table').innerHTML.includes('data-key="'+key+'"'))
      }
      const cells={'.stock':{},'.status':{},'.revenue':{}}
      const row=String(state.variants[0].id)
      for(const [key,value] of [['sold','3'],['price','25.50'],['returned','2']]){
        app.oninput({target:{dataset:{row,key},value,classList:{toggle(){}},closest:()=>({querySelector:k=>cells[k]})}})
      }
      assert.equal(cells['.revenue'].textContent,'₹76.50')
      assert.equal(cells['.stock'].textContent,'104')
      await click({tab:'clients'})
      assert.match(app.innerHTML,/Test Store/)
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
      current={...state,version:state.version+1,variants:state.variants.map((v,i)=>i?v:{...v,sold:17})}
      await dateChange(state.today)
      assert.match(element('#table').innerHTML,/cell dirty/)
      let warning=''
      window.confirm=message=>{warning=message;return false}
      await click({action:'save'})
      assert.match(warning,/17 → 3/)
      assert.ok(requests.every(r=>!r.body))
      current=state
      await click({action:'discard'})
      assert.doesNotMatch(element('#table').innerHTML,/cell dirty/)
      assert.match(app.innerHTML,/Add entry/)
      await click({action:'add'})
      assert.match(dialog.innerHTML,/Link existing sale/)
      await click({entry:'sale'})
      assert.match(dialog.innerHTML,/Shop name|shop name/)
      dialog.close()
      await click({tab:'clients'})
      assert.match(app.innerHTML,/Test Store/)
      assert.match(app.innerHTML,/By product/)
      assert.match(app.innerHTML,/Transactions/)
      await click({entry:'correct_return',client:'Test Store'})
      assert.match(dialog.innerHTML,/value="Test Store"/)
      dialog.close()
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
