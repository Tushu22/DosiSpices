import { escape, productFile } from './site.mjs'

export const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>'
export const diagonal = arrow.replace('aria-hidden', 'class="diagonal" aria-hidden')

// Each scene owns its link and the position of the spice plume in the two crops.
const scenes = [
  { id: 'lal-mirch-powder', image: 'mirch', x: .63, mobileX: .47, y: .51, drift: .105, color: '#ff8847', shades: '#ff5120 #ffab52 #d33711' },
  { id: 'haldi-powder', image: 'haldi', x: .56, mobileX: .41, y: .51, drift: .085, color: '#ffca4c', shades: '#ffb91c #ffdf6b #f08a0b' },
  { id: 'garam-masala', image: 'masala', x: .6, mobileX: .46, y: .55, drift: -.06, color: '#ffb673', shades: '#d57833 #ffbf69 #ae4a19' }
]
export const scenePhotos = scenes.map((s, i) =>
  `<img src="assets/editorial/${s.image}.jpg" ${i ? 'fetchpriority="low"' : 'class="current" fetchpriority="high"'}
          data-x="${s.x}" data-mobile-x="${s.mobileX}" data-y="${s.y}" data-drift="${s.drift}"
          data-color="${s.color}" data-shades="${s.shades}" width="1881" height="836" alt="">`
).join('\n        ')

export function spotlight(products) {
  const number = n => String(n).padStart(2, '0')
  return scenes.map(({ id }, i) => {
    const product = products.find(p => p.id === id)
    if (!product) throw Error('Missing spotlight product ' + id)
    return `<a href="${productFile(id)}" ${i ? 'hidden' : ''}>
      <span>${number(i + 1)} / ${number(scenes.length)}</span>${escape(product.name)} ${diagonal}</a>`
  }).join('\n')
}

export function dishPhoto(recipe) {
  if (!Number.isInteger(recipe.tile)) {
    return `<div class="dish-photo"><img loading="lazy" src="assets/recipes/${recipe.id}.jpg" alt="${escape(recipe.alt)}"></div>`
  }
  const x = recipe.tile % 3
  const y = Math.floor(recipe.tile / 3)
  return `<div class="dish-photo" role="img" aria-label="${escape(recipe.alt)}"><span style="--x:${x};--y:${y}"></span></div>`
}

export function menu(recipes) {
  return [...recipes].sort((a,b) => (a.featureOrder || 99) - (b.featureOrder || 99))
    .slice(0,3).map(r => `<a href="recipes.html#${r.id}">
      ${dishPhoto(r)}<span class="caption">${escape(r.time)} · ${escape(r.level)}</span>
      <h3>${escape(r.title)} ${diagonal}</h3></a>`).join('\n')
}

const tiles = [1, 0, 2, 3, 4, 5, 6, 7]
const group = tiles.map(tile => `<i style="--x:${tile % 4};--y:${Math.floor(tile / 4)}"></i>`).join('')
export const spiceReel = `<div class="spice-reel__group">${group}</div>`.repeat(3)

