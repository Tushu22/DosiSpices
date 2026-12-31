import { readFileSync, writeFileSync, unlinkSync, cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, extname } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

import { categories, escape, productFile, route } from './src/site.mjs'
import { metadata, crawlFiles } from './src/seo.mjs'
import { analytics } from './src/analytics.mjs'

import { arrow, diagonal, dishPhoto, menu, spiceReel, spiceNames } from './src/home-cards.mjs'

const read = path => readFileSync(path, 'utf8').replaceAll('\r', '')
const version = path => createHash('sha256').update(read(path)).digest('hex').slice(0, 10)
const products = JSON.parse(read('src/products.json'))
const layout = read('src/layout.html')
const ids = new Set()
for (const product of products) {
  const { id, category, width, height } = product
  assert(/^[a-z0-9-]+$/.test(id) && !ids.has(id), 'Invalid or duplicate product ' + id)
  ids.add(id)
  assert(Object.hasOwn(categories, category), id)
  assert([width, height].every(n => Number.isInteger(n) && n > 0), id)
  for (const key of ['name', 'description', 'detail', 'alt']) assert(product[key]?.trim(), id + ' missing ' + key)
  if (product.photos) {
    const labels = new Set()
    for (const photo of [product, ...product.photos]) {
      assert(/^[a-z0-9-]+$/.test(photo.id) && photo.alt?.trim(), id + ' invalid photo')
      assert([photo.width, photo.height].every(n => Number.isInteger(n) && n > 0), photo.id)
      assert(photo.label?.trim() && !labels.has(photo.label), id + ' invalid photo label')
      labels.add(photo.label)
    }
  }
}

const recipes = JSON.parse(read('src/recipes.json'))
const template = read('src/recipe.html')
const dishes = new Map(products.map(p => [p.id, []]))
const recipeIds = new Set()
function recipeCard(recipe) {
  assert(!recipeIds.has(recipe.id), recipe.id)
  recipeIds.add(recipe.id)
  assert([recipe.width, recipe.height].every(n => Number.isInteger(n) && n > 0), recipe.id)
  assert(/^[a-z0-9-]+$/.test(recipe.id), recipe.id)
  assert(['veg', 'meat'].includes(recipe.diet), 'Invalid diet for ' + recipe.id)
  if (recipe.tile != null) {
    assert(Number.isInteger(recipe.tile) && recipe.tile >= 0 && recipe.tile < 6, 'Invalid dish tile for ' + recipe.id)
  }
  const links = Object.entries(recipe.spices).map(([id, label]) => {
    assert(ids.has(id), 'Unknown spice ' + id)
    dishes.get(id).push(recipe.title)
    return '<a class="pill" href="' + productFile(id) + '">' + escape(label) + diagonal + '</a>'
  })
  return template.replace(/{{(\w+)}}/g, (_, key) => {
    if (key === 'photo') return dishPhoto(recipe)
    if (key === 'spices') return links.join(' ')
    assert(recipe[key], recipe.id + ' missing ' + key)
    return escape(String(recipe[key]))
  })
}
const recipeHtml = recipes.map(recipeCard).join('\n')

// Lead the catalogue and detail gallery with the front of the pack.
function views(product) {
  const photos = product.photos || []
  return product.style ? [product, ...photos] : [...photos, product]
}

function picture(photo, priority = false) {
  const { id, width, height, alt, style } = photo
  const src = 'assets/products/' + id + '.jpg'
  const img = `<img src="${src}" alt="${escape(alt)}" width="${width}" height="${height}" ${priority ? 'fetchpriority="high"' : 'loading="lazy"'}>`
  if (style) return `<span class="studio ${escape(style)}" data-photo="${id}"><span>${img}</span></span>`
  return img
}

function gallery(product) {
  if (!product.photos) return `<div class="detail-photo">${picture(product, true)}</div>`
  const slides = views(product).map((photo, index) =>
    `<label class="view-choice"><input type="radio" name="view" value="${photo.id}"${index ? '' : ' checked'}>${escape(photo.label)}</label>
      <div class="view-panel">${picture(photo, !index)}</div>`)
  return `<div class="gallery" role="group" aria-label="Product photos">${slides.join('\n      ')}</div>`
}

function cardPhoto(cover) {
  const backdrop = cover.style || cover.width * 4 === cover.height * 3 ? '' :
    `<img class="pack-backdrop" loading="lazy" src="assets/products/${cover.id}.jpg" alt="">`
  return backdrop + picture(cover)
}

const cardTemplate = read('src/product-card.html')
function card(product) {
  const { id, category } = product
  const cover = views(product)[0]
  const values = Object.fromEntries(Object.entries(product).map(([key, value]) => [key, escape(value)]))
  return render(cardTemplate, {
    ...values, diagonal, page: productFile(id), label: escape(product.badge || categories[category]),
    photo: cardPhoto(cover),
    bulk: cover.style === 'bag' ? ' data-bulk' : '',
    dishes: escape(dishes.get(id).join(' ')),
    link: 'contact.html?product=' + id + '#enquiry',
    action: 'Enquire'
  })
}

const featuredTemplate = read('src/featured-card.html')
const featured = products.filter(p => p.featured)
  .sort((a, b) => a.featured - b.featured)
  .map(product => render(featuredTemplate, {
    id: product.id, name: escape(product.shortName || product.name), page: productFile(product.id),
    photo: cardPhoto(product.featuredOriginal ? product : views(product)[0]), diagonal
  }))

const parts = {
  teja: views(products.find(p => p.id === 'teja-gold')).map(photo => picture(photo, true)).join(''),
  whatsappUrl: 'https://wa.me/918827051510?text=Hi%20Dosi%20Spices%2C%20I%27d%20like%20to%20enquire%20about%20your%20spices.',
  arrow, diagonal, spiceReel, spiceNames, menu: menu(recipes),
  trade: render(read('src/trade.html'), { diagonal }),
  recipes: recipeHtml,
  js: version('js/main.js'), css: version('css/styles.css'),
  products: products.map(card).join('\n          '),
  featured: featured.join('\n          '),
  preview: featured.slice(0, 3).join('\n          '),
  options: products.map(p => `<option value="${p.id}">${escape(p.name)}</option>`).join('\n                    '),
  count: products.length
}
const pages = new Map()
const tracking = analytics(process.env.GA4_MEASUREMENT_ID, version('js/analytics.js'))

function render(template, values) {
  return template.replace(/{{(\w+)}}/g, (_, key) => {
    assert(Object.hasOwn(values, key), 'Unknown template field ' + key)
    return values[key]
  })
}

function addPage(file, main, title, description, product) {
  const current = product ? 'products.html' : file
  const active = layout.replace(/<nav class="main-nav"[\s\S]*?<\/nav>/,
    nav => nav.replace(`href="${current}"`, `href="${current}" class="is-active" aria-current="${product ? 'true' : 'page'}"`))
  const mail = file === 'contact.html' ? '<script async src="https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js"></script>' : ''
  const shell = product || file === 'contact.html'
    ? active.replace('class="site-header"', 'class="site-header is-solid"') : active
  const html = render(shell, {
    ...parts, main, meta: metadata(file, title, description, products, product),
    scripts: mail + (file === '404.html' ? '' : tracking)
  })
  assert(!pages.has(file), file)
  pages.set(file, html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n<!-- Generated by build.mjs. Edit the templates and data in src. -->'))
}

// Page templates store escaped HTML metadata. Convert to text for shared SEO rendering.
const decode = text => text.replaceAll('&quot;', '"').replaceAll('&amp;', '&')

for (const file of readdirSync('src/pages').filter(f => f.endsWith('.html'))) {
  const source = read('src/pages/' + file)
  const start = source.indexOf('<main')
  assert(start > 0, file)
  const head = source.slice(0, start)
  const title = head.match(/<title>(.+)<\/title>/)?.[1]
  const description = head.match(/<meta name="description" content="([^"]+)"/)?.[1]
  assert(title && description, 'Missing metadata in ' + file)
  addPage(file, render(source.slice(start).trim(), parts), decode(title), decode(description))
}

const detailTemplate = read('src/product.html')
for (const product of products) {
  const { id, name, category } = product
  const pairings = recipes.filter(recipe => Object.hasOwn(recipe.spices, id))
  const alternatives = products.filter(p => p.category === category && p.id !== id).slice(0, 3)
  const links = pairings.length
    ? pairings.map(r => `<a href="recipes.html#${r.id}">${escape(r.title)}</a>`)
    : alternatives.map(p => `<a href="${productFile(p.id)}">${escape(p.name)}</a>`)
  const values = Object.fromEntries(Object.entries(product).map(([key, value]) => [key, escape(value)]))
  const main = render(detailTemplate, {
    gallery: gallery(product),
    ...values, category: escape(categories[category]),
    tip: product.tip ? `<p class="detail-tip">${escape(product.tip)}</p>` : "",
    pairings: links.length ? `<div class="pairings"><h2>${pairings.length ? 'Cook with this spice' : 'More in this range'}</h2>${links.join(' ')}</div>` : ''
  })
  addPage(productFile(id), main, name + ' | Dosi Spices, Mandsaur',
    product.description + ' Enquire about pack sizes and supply from Mandsaur.', product)
}

// Validate the entire site before updating any public HTML.
for (const [, url] of read('css/styles.css').matchAll(/url\(['"]?\.\.\/(assets\/[\w./-]+)['"]?\)/g)) {
  assert(existsSync(url), 'Missing CSS image ' + url)
}
for (const [file, html] of pages) {
  const anchors = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(anchors).size, anchors.length, 'Duplicate IDs in ' + file)
  assert.equal(html.match(/<h1\b/g)?.length, 1, file)
  assert(!html.includes('href="#"') && !html.includes('�'), file)
  for (const [, url] of html.matchAll(/(?:href|src|srcset)="([^"]+)"/g)) {
    if (/^(https:|tel:|mailto:)/.test(url)) continue
    const [path, hash] = url.split('#')
    const target = path.split('?')[0] || file
    if (target.endsWith('.html')) {
      assert(pages.has(target), url)
      if (hash) assert(pages.get(target).includes(`id="${hash}"`), url)
    } else assert(existsSync(target), url)
  }
}
// Remove only previously generated obsolete HTML, never arbitrary project files.
mkdirSync('dist', { recursive: true })
const outputs = new Set([...pages.keys()].map(file => {
  const path = route(file).slice(1)
  return file === '404.html' ? file : path + 'index.html'
}))
for (const entry of readdirSync('dist', { recursive: true })) {
  const file = entry.replaceAll('\\', '/')
  if (!file.endsWith('.html') || outputs.has(file)) continue
  const path = 'dist/' + file
  assert(read(path).startsWith('<!DOCTYPE html>\n<!-- Generated by build.mjs.'), 'Unexpected HTML in ' + path)
  unlinkSync(path)
}
for (const path of ['assets', 'css', 'js']) cpSync(path, 'dist/' + path, {
  recursive: true,
  filter: file => ['', '.png', '.jpg', '.webp', '.css', '.js'].includes(extname(file))
})
// Templates use root-relative file names. Keep local file previews usable and
// generate absolute site paths for nested production pages and 404 responses.
function resolveLinks(html, prefix, production) {
  return html.replace(/(href|src|srcset)="(?!https?:|tel:|mailto:|#)([^"]+)"/g, (_, attr, value) => {
    const path = value.split(/[?#]/)[0]
    const url = production && pages.has(path) ? route(path) + value.slice(path.length) : prefix + value
    return attr + '="' + url + '"'
  })
}

const redirects = []
for (const [file, html] of pages) {
  const prefix = '../'.repeat(file.split('/').length - 1)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, resolveLinks(html, prefix, false))
  const path = 'dist' + route(file)
  const output = path.endsWith('/') ? path + 'index.html' : path
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, resolveLinks(html, '/', true))
  if (file !== '404.html' && !file.includes('/')) redirects.push('/' + file + ' ' + route(file) + ' 301')
}
writeFileSync('dist/_redirects', redirects.join('\n') + '\n')
for (const [file, contents] of Object.entries(crawlFiles([...pages.keys()]))) {
  writeFileSync('dist/' + file, contents)
}
console.log(`Built ${pages.size} pages including ${products.length} product details and a 404 page.`)
