import assert from 'node:assert/strict'
import {analyze,csv,dashboard,drivers} from '../inventory/web/analysis.js'
import {status} from '../inventory/web/ui.js'

const variants=[
  {id:1,product:'Haldi',pack:'100 g',stock:1,minimum:20},
  {id:2,product:'Haldi',pack:'500 g',stock:0,minimum:20},
  {id:3,product:'Mirch',pack:'100 g',stock:10,minimum:20}
]
const data={day:'2024-03-01',variants,facts:[
  {day:'2024-02-17',client:'Former',variant:1,sold:7,returned:0,price:2000},
  {day:'2024-02-24',client:'Shop',variant:1,sold:4,returned:0,price:2000},
  {day:'2024-02-29',client:'Shop',variant:1,sold:3,returned:1,price:3000},
  {day:'2024-03-01',client:'=Formula',variant:2,sold:7,returned:0,price:3000},
  {day:'2024-03-01',client:'',variant:3,sold:2,returned:0,price:null}
]}
assert.deepEqual(variants.map(status),['In stock','Out of stock','In stock'])
const m=analyze(data,{range:'7',product:'Haldi',horizon:'7'})
assert.deepEqual([m.start,m.prior,m.buckets.length],['2024-02-24','2024-02-17',7])
assert.equal(m.repeat,1)
assert.deepEqual(m.inactive,['Former'])
assert.equal(m.cover[0].v.id,2)
assert.equal(m.cover[0].need,7)
assert.equal(m.cover[1].need,6)
assert.deepEqual(drivers(m.total,m.previous),{change:24000,volume:14000,mix:10000})
assert.equal(m.week[3].returned,1)
assert.equal(analyze(data,{range:'7',stock:'Out of stock'}).total.sold,7)
assert.equal(analyze(data,{range:'7',stock:'In stock'}).total.sold,9)
assert.equal(analyze(data,{range:'7',pricing:'missing'}).total.unpriced,2)
assert.equal(analyze(data,{range:'custom',from:'2024-02-29',size:'100 g'}).total.sold,5)
assert.equal(analyze(data,{range:'mtd',client:'shop:=Formula'}).total.sold,7)
assert.equal(analyze(data,{range:'7',interval:'month',selected:'2024-02-01'}).selected.sold,7)
assert.equal(analyze(data,{range:'30',interval:'week'}).buckets.length,5)
assert.equal(analyze(data,{range:'12m'}).buckets.length,12)
assert.match(csv(m),/"'=Formula"/)
assert.doesNotMatch(csv(m),/Mirch/)
assert.doesNotMatch(dashboard(data),/Low stock|NaN|Infinity/i)
assert.doesNotMatch(dashboard({...data,facts:[]}),/NaN|Infinity/)
console.log('PASS stock states, leap day, comparisons, client retention, revenue drivers, stock cover and CSV')
