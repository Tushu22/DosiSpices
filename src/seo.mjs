import { origin, business, categories, escape, route, productFile } from './site.mjs'

export function metadata(file, title, description, products, product) {
  const base = [
    '<title>' + escape(title) + '</title>',
    '<meta name="description" content="' + escape(description) + '">'
  ]
  if (file === '404.html') return [...base, '<meta name="robots" content="noindex">'].join('\n  ')

  const url = origin + route(file)
  const image = product ? origin + '/assets/products/' + product.id + '.jpg' : business.image
  const alt = product?.alt || 'Eight wooden scoops of whole and ground spices with dried red chillies on a dark surface'
  const tags = {
    'og:type': 'website', 'og:site_name': business.name, 'og:locale': 'en_IN',
    'og:title': title, 'og:description': description, 'og:url': url, 'og:image': image,
    'og:image:alt': alt, 'twitter:card': 'summary_large_image', 'twitter:title': title,
    'twitter:description': description, 'twitter:image': image, 'twitter:image:alt': alt
  }
  const graph = []
  const ref = { '@id': business['@id'] }
  if (file === 'index.html') {
    graph.push(business, { '@type': 'WebSite', '@id': url + '#website', url, name: business.name, publisher: ref })
  } else {
    const crumbs = [['Home', '/']]
    if (product) crumbs.push(['Products', '/products/'])
    crumbs.push([product?.name || ({about:'About Us', products:'Products', recipes:'Recipes', contact:'Contact Us'})[file.split('.')[0]] || title, route(file)])
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([name, path], i) => ({
        '@type': 'ListItem', position: i + 1, name, item: origin + path
      }))
    })
  }
  if (file === 'products.html') graph.push({
    '@type': 'ItemList', name: 'Dosi Spices range',
    itemListElement: products.map((p, i) => ({
      '@type': 'ListItem', position: i + 1, name: p.name, url: origin + route(productFile(p.id))
    }))
  })
  if (product) graph.push({
    '@type': 'Product', '@id': url + '#product', name: product.name, url, description: product.description,
    image, category: categories[product.category], brand: { '@type': 'Brand', name: business.name },
    manufacturer: { ...ref, '@type': 'Organization', name: business.name }
  })
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')
  return [
    ...base, '<link rel="canonical" href="' + url + '">',
    ...Object.entries(tags).map(([key, value]) =>
      `<meta ${key.startsWith('og:') ? 'property' : 'name'}="${key}" content="${escape(value)}">`),
    '<script type="application/ld+json">' + json + '</script>'
  ].join('\n  ')
}

export function crawlFiles(files) {
  const paths = files.filter(f => f !== '404.html').map(route)
  return {
    'robots.txt': 'User-agent: *\nAllow: /\n\nSitemap: ' + origin + '/sitemap.xml\n',
    'sitemap.xml': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...paths.sort().map(path => '  <url><loc>' + escape(origin + path) + '</loc></url>'),
      '</urlset>', ''
    ].join('\n')
  }
}
