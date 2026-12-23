import { readFileSync, writeFileSync, cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const read = path => readFileSync(path, 'utf8').replaceAll('\r', '')
const version = path => createHash('sha256').update(read(path)).digest('hex').slice(0, 10)
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const products = JSON.parse(read('src/products.json'))
const layout = read('src/layout.html')
const ids = new Set()
for (const product of products) {
  const { id, category, width, height } = product
  assert(/^[a-z0-9-]+$/.test(id) && !ids.has(id), 'Invalid or duplicate product ' + id)
  ids.add(id)
  assert(['ground', 'blends', 'sachets'].includes(category), id)
  assert([width, height].every(n => Number.isInteger(n) && n > 0), id)
  for (const key of ['name', 'description', 'detail', 'alt']) assert(product[key]?.trim(), id + ' missing ' + key)
}

function card(product, featured) {
  const { id, width, height, category } = product
  const name = escape(product.name)
  const badge = product.badge ? ` <span class="pill">${escape(product.badge)}</span>` : ''
  const link = featured ? 'products.html#' + id : 'contact.html?product=' + id + '#contact-form'
  const action = featured ? 'Details' : 'Enquire'
  return `<article class="product-card" id="${id}" data-category="${category}">
            <div class="product-card__media product-card__media--photo">
              <img src="assets/products/${id}.jpg" alt="${escape(product.alt)}" loading="lazy" width="${width}" height="${height}">
            </div>
            <div class="product-card__body">
              <h3>${name}${badge}</h3>
              <p>${escape(product.description)}</p>
              <div class="product-card__meta">
                <span class="product-card__weights">${escape(product.detail)}</span>
                <a class="product-card__cta" href="${link}" aria-label="${action} · ${name}">${action} <span aria-hidden="true">→</span></a>
              </div>
            </div>
          </article>`
}

const parts = {
  js: version('js/main.js'), css: version('css/styles.css'),
  products: products.map(p => card(p, false)).join('\n          '),
  featured: products.filter(p => p.featured).map(p => card(p, true)).join('\n          '),
  options: products.map(p => `<option value="${p.id}">${escape(p.name)}</option>`).join('\n                    '),
  count: products.length
}
const pages = new Map()
for (const file of readdirSync('src/pages').filter(f => f.endsWith('.html'))) {
  const source = read('src/pages/' + file)
  const start = source.indexOf('<main')
  assert(start > 0, file)
  const scripts = file === 'contact.html' ? '<script async src="https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js"></script>' : ''
  const values = { ...parts, scripts, meta: source.slice(0, start).trim() }
  const render = template => template.replace(/{{(\w+)}}/g, (_, key) => {
    assert(Object.hasOwn(values, key), 'Unknown template field ' + key)
    return values[key]
  })
  values.main = render(source.slice(start).trim())
  const active = layout.replace(/<nav class="(?:main-nav|mobile-nav)"[\s\S]*?<\/nav>/g,
    nav => nav.replace(`href="${file}"`, `href="${file}" class="is-active" aria-current="page"`))
  pages.set(file, render(active))
}

// Validate the entire site before updating any public HTML.
for (const [file, html] of pages) {
  const anchors = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(anchors).size, anchors.length, 'Duplicate IDs in ' + file)
  assert.equal(html.match(/<h1\b/g)?.length, 1, file)
  assert(!html.includes('href="#"') && !html.includes('�'), file)
  for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^(https:|tel:|mailto:)/.test(url)) continue
    const [path, hash] = url.split('#')
    const target = path.split('?')[0] || file
    if (target.endsWith('.html')) {
      assert(pages.has(target), url)
      if (hash) assert(pages.get(target).includes(`id="${hash}"`), url)
    } else assert(existsSync(target), url)
  }
}
mkdirSync('dist', { recursive: true })
for (const path of ['assets', 'css', 'js']) cpSync(path, 'dist/' + path, { recursive: true })
for (const [file, html] of pages) {
  writeFileSync(file, html)
  writeFileSync('dist/' + file, html)
}
console.log(`Built ${pages.size} pages and ${products.length} products.`)
