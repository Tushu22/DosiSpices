# Dosi Spices search and analytics

The production origin is https://dosispices.site/. The local build generates all content before JavaScript runs.

## Source map

| Change | Source |
| --- | --- |
| Domain, business details, category names and route rules | src/site.mjs |
| Page titles and descriptions | src/pages/*.html |
| Product text, optional cooking or trade tip, image descriptions | src/products.json |
| Product layout and related links | src/product.html and build.mjs |
| Canonical links, Open Graph, Twitter cards, JSON-LD, robots.txt and sitemap.xml | src/seo.mjs |
| Analytics controls and loader | src/analytics.mjs and js/analytics.js |
| Custom error page | src/pages/404.html |

Keep the company phone, email, location and business hours synchronized with the visible footer and contact page. Confirm these and the package claims with the client. No street address, prices for specific offers, inventory, ratings or reviews were invented. Product schema describes the catalogue. Google product snippets require qualifying offer or review data. The recipe cards are serving ideas, so they do not claim full recipe instructions.

## Build and verify

~~~powershell
node --check js/main.js
node --check js/analytics.js
node build.mjs
node tests/seo.mjs
node tests/browser.mjs
~~~

The root HTML files are local previews. Upload only dist for a manual release. For a connected repository Netlify uses netlify.toml. Production uses folder URLs like /products/haldi-powder/. Netlify reads dist/_redirects for old .html links. Keep query parameters and anchors intact when changing redirects. Each new product gets a detail page, catalogue link, canonical, social preview, schema and sitemap entry on the next build. Avoid changing published IDs without adding a permanent redirect.

The sitemap lists only canonical pages. Filter, search and product enquiry query strings share their parent canonical URL. The custom 404 uses root-relative resources at any path and is excluded from indexing. Check for a real HTTP 404 on the Netlify preview and make sure the project has no catch-all rewrite to the homepage.

## Optional Google Analytics 4

Use the client's GA4 web stream measurement ID. Set GA4_MEASUREMENT_ID in the Netlify production build environment and rebuild. For a manual deployment set the same environment variable in PowerShell before building. Use the public ID beginning with G-, never an API secret. Leaving it unset omits the consent banner and loader from HTML. The build reads process.env directly and does not load .env files.

The loader checks the production origin and waits for opt-in. The visitor can revoke consent using Analytics preferences in the footer. The loader uses the canonical page URL and strips query parameters and fragments from the initial referrer. It sends no custom form data. Review the client's privacy notice, retention settings and GA4 enhanced measurement options, especially site search and form interactions, before enabling. Confirm page views in GA4 Realtime only after approval and release.

## After an approved deployment

1. Verify the primary domain at https://dosispices.site/ and the www redirect. Check /products.html#haldi-powder, /products/haldi-powder/ and /contact/?product=haldi-powder#enquiry.
2. Open https://dosispices.site/robots.txt and https://dosispices.site/sitemap.xml. Confirm they return the generated files.
3. In the verified domain property in Google Search Console, open Sitemaps and submit https://dosispices.site/sitemap.xml. Retain the GoDaddy TXT verification record.
4. Inspect a sample product URL in Search Console and check the chosen canonical. Use Google's Rich Results Test for the homepage and a product. Review any missing business data with the client. Indexing and search placement remain Google's decision.

