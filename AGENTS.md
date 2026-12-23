# Dosi Spices

## Business and scope

Dosi Spices is a Mandsaur, Madhya Pradesh spice business. This is a public showcase and enquiry site for households, shops, distributors, namkeen manufacturers and bulk buyers. There is no cart, payment processing, inventory service, CMS or customer database. Keep calls to action focused on finding a spice, contacting the business or requesting a quote.

The production site is https://dosispices.site/ on Netlify, using GoDaddy DNS. The owner verified Search Console and requested homepage indexing. Keep the DNS verification record. Never change DNS, publish or send a real enquiry without explicit direction. Preserve existing URLs and catalogue anchors.

## Working locally

Use Node.js 22 or later. No npm install is required. From the project root run

~~~powershell
node --check js/main.js
node --check js/analytics.js
node build.mjs
node tests/seo.mjs
node tests/browser.mjs
node tests/browser.mjs --reduced-motion
~~~

The build validates local HTML references, anchors, unique IDs, product categories and recipe associations. It writes local previews at the root and under products/<id>/ and creates dist for hosting. The SEO tests check production paths, schema, sitemap and simulated consent. Open index.html for a quick preview. Use HTTP for shareable search URLs. The browser test starts its own loopback server and uses Edge on Windows by default. Set CHROME to another Chromium executable if needed. It blocks the real mail SDK and tests missing, rejected and successful simulated sends, duplicate prevention, navigation, search and layout widths. Update expected counts and sample queries in tests/check.html when the range changes.

## Editing

- Edit src/layout.html for shared head, desktop and mobile navigation, footer, phone, WhatsApp and shared scripts. Keep phone and email consistent with src/pages/contact.html and the trade CTA on src/pages/products.html.
- Edit src/pages/*.html for titles, descriptions and page-specific content. Keep the metadata above the main element. Never hand-edit the generated HTML. Rebuild after changing CSS or JS to refresh asset versions.
- Edit src/products.json for catalogue content. Each stable lowercase hyphenated ID maps to assets/products/<id>.jpg. Supply true image dimensions, alt text, description, detail, and one category from ground, blends or sachets. A featured flag adds a home card. Keep products.html#<id> and contact.html?product=<id>#enquiry working alongside the detail pages generated from src/product.html. src/product-card.html controls cards.
- Edit src/recipes.json for dish ideas. Set diet to veg or meat and use featureOrder to prioritise a dish on the homepage. Tile numbers 0 through 5 run left to right across the two rows of assets/editorial/kitchen.jpg. Omit tile to use assets/recipes/<id>.jpg. The spices object maps product IDs to short display labels and indexes dish titles for product search. src/recipe.html controls the card. These are serving ideas without full cooking instructions.
- src/home-cards.mjs pairs each featured spice with its photo, particle colours and desktop and mobile starting points. The circular reel uses the eight tiles in assets/editorial/pantry.jpg. Keep it inside the hero with a transparent background and continuous movement on hover. Respect the pause control and system reduced-motion preference.
- The generated images in assets/editorial illustrate ingredients, dishes and sourcing. Use the original client files in assets/products for packaging. Confirm any claims about facilities or production methods with the client.
- build.mjs renders HTML and escapes JSON content. Keep public content available before JavaScript runs. js/main.js handles filters, navigation, the spice animation, scroll controls and the form.
- css/styles.css defines the working palette and typography. Preserve the client logo and photography, charcoal, cream, chilli red, turmeric gold, Fraunces headings and Plus Jakarta Sans body copy. The older design-system/dosispices/master.md is a generic marketing agency preset. Treat it and .claude materials as reference only. Test narrow screens, keyboard navigation and reduced motion.

## Contact and release

The contact page uses the existing EmailJS browser configuration. Only public client identifiers belong in HTML. The template receives from_name, from_email, phone, interest and message. A selected product is included in message. Preserve direct phone, email and WhatsApp fallbacks. Success requires an SDK response. Verify delivery to the intended inbox with an approved live test before relying on it.

netlify.toml specifies node build.mjs and dist. For manual deployment upload only the generated dist directory. Start from a clean output directory for release because copying assets does not prune deleted files. Never upload the project root, local settings or test files. Check the Netlify preview, clean URLs and deep links, domain configuration, HTTPS, primary hostname redirects and EmailJS allowed origins before launch. See SEO.md for production routes, GA4 configuration, tests and sitemap submission.

Confirm packaging, prices, FSSAI and natural-ingredient claims, business hours, contact details, response times and rights to the photos with the client. Keep placeholder social links out until confirmed profiles are supplied.
