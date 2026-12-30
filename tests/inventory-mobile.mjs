import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {exportCsv} from '../inventory/web/ui.js'

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const manifest=JSON.parse(read('inventory/web/inventory.webmanifest'))
assert.equal(manifest.scope,manifest.start_url)
assert.equal(manifest.id,'/dashboard/')
assert.equal(manifest.display,'standalone')
const publish=read('inventory/publish.mjs')
assert.ok(publish.includes('inventory/web/inventory.webmanifest'))
for(const file of ['handheld.js','handheld.css']){
  assert.ok(publish.includes('inventory/web/'+file))
  assert.ok(read('inventory/web/'+file).length>100)
}
function icon(file,size){
  const bytes=readFileSync(new URL('../'+file,import.meta.url))
  assert.equal(bytes.toString('ascii',1,4),'PNG')
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[size,size])
  assert.equal(bytes[25],2,'Expected an opaque RGB icon')
}
for(const item of [...manifest.icons,{src:'icons/dosi-180.png',sizes:'180x180'}]){
  assert.ok(publish.includes('inventory/web/'+item.src))
  icon('inventory/web/'+item.src,parseInt(item.sizes))
}
const res='mobile/android/app/src/main/'
const ios='mobile/ios/DosiInventory/'
icon(res+'res/drawable-xxxhdpi/brand.png',432)
icon(ios+'Assets.xcassets/AppIcon.appiconset/AppIcon.png',1024)
const android=read(res+'java/site/dosispices/inventory/InventoryActivity.java')
const swift=read(ios+'Inventory.swift')
for(const code of [android,swift]){
  assert.ok(code.includes('https://inventory.dosispices.site'))
  assert.ok(code.includes('/dashboard/'))
  assert.ok(code.includes('"DosiExport"'))
  assert.ok(code.includes('"DosiFeedback"'))
  assert.doesNotMatch(code,/http:\/\//)
}
const project=read('mobile/ios/DosiInventory.xcodeproj/project.pbxproj')
const refs=project.match(/\b[A-F0-9]{24}\b/g)
assert.ok(refs.length>25)
for(const id of new Set(refs)){
  assert.equal(project.split(id+' = {').length,2,'Unresolved or duplicate object '+id)
}
for(const [,file] of project.matchAll(/path = (\w+\.(?:swift|xcassets|xcconfig));/g)){
  assert.ok(existsSync(new URL('../'+ios+file,import.meta.url)))
}
const files=[]
const handler={postMessage:value=>files.push(value)}
globalThis.DosiExport=handler
exportCsv('dosi-inventory-2026-12-29.csv','Client,Revenue\r\nDawat,₹40')
delete globalThis.DosiExport
globalThis.webkit={messageHandlers:{DosiExport:handler}}
exportCsv('sales-2026-12-01-2026-12-29.csv','Sales,₹40')
delete globalThis.webkit
assert.deepEqual(files,[
  'dosi-inventory-2026-12-29.csv\n\uFEFFClient,Revenue\r\nDawat,₹40',
  'sales-2026-12-01-2026-12-29.csv\n\uFEFFSales,₹40'
])
let clicked=false
const anchor={click(){clicked=true}}
globalThis.document={createElement:()=>anchor}
const originalTimer=globalThis.setTimeout
globalThis.setTimeout=callback=>callback()
try{
  exportCsv('browser.csv','a,b')
  assert.equal(anchor.download,'browser.csv')
  assert.match(anchor.href,/^blob:/)
  assert.ok(clicked)
}finally{
  delete globalThis.document
  globalThis.setTimeout=originalTimer
}
// Android hands the main frame its ports after the dashboard module loads.
const elements=new Map()
const element=s=>{
  if(!elements.has(s)) elements.set(s,{})
  return elements.get(s)
}
let receive
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userAgent:'Android DosiInventory/1'}})
globalThis.location={hash:'',pathname:'/dashboard/',hostname:'inventory.dosispices.site'}
globalThis.history={replaceState(){}}
globalThis.window={addEventListener(type,fn){if(type==='message') receive=fn}}
globalThis.document={querySelector:element,addEventListener(){}}
globalThis.setInterval=()=>{}
globalThis.fetch=async()=>({ok:true,json:async()=>({user:null,setup:false})})
await import('../inventory/web/app.js')
await new Promise(resolve=>setImmediate(resolve))
assert.equal(element('#handheld-style').media,'all')
assert.match(element('#app').innerHTML,/Welcome back/)
assert.doesNotMatch(element('#app').innerHTML,/data-theme-toggle/)
const delivery={data:'DosiExport',isTrusted:true,source:null,ports:[handler]}
receive({...delivery,source:{}})
receive({...delivery,isTrusted:false})
assert.equal(globalThis.DosiExport,undefined)
receive(delivery)
receive({...delivery,data:'DosiFeedback'})
assert.equal(globalThis.DosiFeedback,handler)
exportCsv('android.csv','a,b')
assert.equal(files.at(-1),'android.csv\n\uFEFFa,b')
console.log('PASS home screen assets, Android sign-in and message ports, CSV exports and Xcode project references')
