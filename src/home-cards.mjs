import { escape } from './site.mjs'

export const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>'
export const diagonal = arrow.replace('aria-hidden', 'class="diagonal" aria-hidden')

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
const names = ['Haldi', 'Lal Mirch', 'Dhaniya', 'Green Chilli', 'Garam Masala', 'Poha Masala', 'Chicken Masala', 'Meat Masala']
const repeatGroup = items => `<div class="spice-reel__group">${items.join('')}</div>`.repeat(3)
export const spiceReel = repeatGroup(tiles.map(tile => `<i style="--x:${tile % 4};--y:${Math.floor(tile / 4)}"></i>`))
export const spiceNames = repeatGroup(names.map(name => `<span>${escape(name)}</span>`))

