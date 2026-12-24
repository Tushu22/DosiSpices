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
      globalThis.fetch=async path=>({ok:true,json:async()=>path==='/api/session'?session:state})
      await import('../inventory/web/app.js?role='+session.user.role)
      await setImmediate()
      assert.match(app.innerHTML,/Record sale/)
      assert.equal(element('#table').innerHTML.match(/<tr>/g).length,33)
      assert.match(element('#table').innerHTML,/Haldi Powder/)
      assert.ok(weight(state.variants,'warehouse').includes('sachets'))
      element('#search').oninput({target:{value:'haldi'}})
      assert.equal(element('#table').innerHTML.match(/<tr>/g).length,5)
      await click({action:'sale'})
      assert.match(dialog.innerHTML,/Shop name/)
      assert.equal(dialog.innerHTML.match(/inputmode="numeric"/g).length,32)
      dialog.close()
      await click({tab:'activity'})
      assert.match(app.innerHTML,/Test Store/)
      if(client===boss){
        await click({tab:'team'})
        assert.match(app.innerHTML,/Sales rep/)
        await click({tab:'close'})
        assert.match(app.innerHTML,/Close business day/)
      }else assert.doesNotMatch(app.innerHTML,/data-tab="team"/)
    }
  }finally{
    globalThis.fetch=original
    globalThis.setInterval=oldInterval
  }
  console.log('PASS founder and employee templates, search, sale form, activity, closing and team')
}
