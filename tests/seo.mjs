import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { analytics } from '../src/analytics.mjs'
import { origin } from '../src/site.mjs'

const read = path => readFileSync('dist/' + path, 'utf8')
const urls = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
const items = JSON.parse(readFileSync('src/products.json','utf8'))
assert.equal(urls.length, items.length + 5)
assert.equal(new Set(urls).size, urls.length)
assert.equal(readdirSync('dist',{recursive:true}).filter(f=>f.endsWith('.html')).length, urls.length + 1)
assert(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'))
assert(read('404.html').includes('content="noindex"'))
assert(!read('404.html').includes('rel="canonical"'))
for (const line of read('_redirects').trim().split('\n')) {
  const [from, to, status] = line.split(' ')
  assert(from.endsWith('.html') && urls.includes(origin + to) && status === '301', line)
  assert(!existsSync('dist' + from) || from === '/index.html', from)
}
const titles = new Set()
for (const url of urls) {
  assert(url.startsWith(origin + '/') && url.endsWith('/') && !/[?#]/.test(url))
  const html = read(new URL(url).pathname.slice(1) + 'index.html')
  assert(html.includes(`rel="canonical" href="${url}"`))
  assert(html.includes(`property="og:url" content="${url}"`))
  assert(html.includes('name="twitter:card"'))
  assert(!html.includes('noindex') && !html.includes('{{'))
  const image = html.match(/property="og:image" content="([^"]+)"/)[1]
  assert(image.startsWith(origin + '/') && existsSync('dist' + new URL(image).pathname))
  const title = html.match(/<title>(.*?)<\/title>/)[1]
  assert(!titles.has(title), title)
  titles.add(title)
  const graph = JSON.parse(html.match(/application\/ld\+json">(.+?)<\/script>/)[1])['@graph']
  if (url === origin + '/') assert(graph.some(n => n['@type'] === 'LocalBusiness'))
  if (url.startsWith(origin + '/products/') && url !== origin + '/products/') {
    const product = graph.find(n => n['@type'] === 'Product')
    assert.equal(product.url, url)
    assert(items.some(p => p.name === product.name && url.endsWith('/' + p.id + '/')))
  }
  for (const [,link] of html.matchAll(/(?:src|href)="(\/[^"]*)"/g)) {
    const path = new URL(link, origin).pathname
    assert(existsSync('dist' + path + (path.endsWith('/') ? 'index.html' : '')), link)
  }
}
assert.equal(analytics('', 'test'), '')
assert.throws(() => analytics('bad-id','test'))
assert(analytics('G-TEST123456','test').includes('data-measurement'))
// Simulate a production visit without ever fetching the remote tag.
function simulate(host, stored) {
  const tags = []
  const panel = { addEventListener(_, fn) { this.click = fn } }
  const env = {
    window: {}, location: { origin: host, reload() {} },
    localStorage: { getItem: () => stored, setItem() {} },
    document: {
      currentScript: { dataset: { measurement:'G-TEST123456' } },
      querySelector: key => key === '.analytics' ? panel : key.startsWith('link') ? {href:origin + '/'} : {},
      referrer:'', createElement: () => ({}), head: { append: tag => tags.push(tag) }
    }, URL, Date
  }
  runInNewContext(read('js/analytics.js'), env)
  return {tags, panel, win:env.window}
}
assert.equal(simulate('https://preview.example','yes').tags.length, 0)
assert.equal(simulate(origin,'yes').tags.length, 1)
const {tags,panel,win} = simulate(origin)
assert.equal(tags.length, 0)
const choose = choice => panel.click({target:{dataset:{choice}}})
choose('no')
assert.equal(tags.length, 0)
choose('yes')
assert.equal(tags.length, 1)
choose('no')
assert(win['ga-disable-G-TEST123456'])
console.log('Verified sitemap, metadata, structured data, internal paths and simulated GA4 consent.')
