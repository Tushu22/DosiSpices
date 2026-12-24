export const origin = 'https://dosispices.site'
export const business = {
  '@type': 'LocalBusiness',
  '@id': origin + '/#business',
  name: 'Dosi Spices',
  url: origin + '/',
  logo: origin + '/assets/logo-red.png',
  image: origin + '/assets/editorial/wooden-spice-scoops.jpg',
  telephone: '+918827051510',
  email: 'dosipalash@gmail.com',
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Mandsaur',
    addressRegion: 'Madhya Pradesh',
    postalCode: '458001',
    addressCountry: 'IN'
  },
  openingHoursSpecification: {
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
    opens: '09:30',
    closes: '18:30'
  }
}

export const categories = {
  ground: 'Ground Spices',
  blends: 'Masala Blends',
  sachets: '₹10 Sachets'
}

export const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export const productFile = id => 'products/' + id + '/index.html'
export function route(file) {
  if (file === '404.html') return '/404.html'
  return '/' + file.replace(/\bindex\.html$/, '').replace(/\.html$/, '/')
}
