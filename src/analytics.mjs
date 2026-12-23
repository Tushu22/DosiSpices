import assert from 'node:assert/strict'

export function analytics(id, version) {
  if (!id) return ''
  assert(/^G-[A-Z0-9]{5,20}$/.test(id), 'Invalid GA4_MEASUREMENT_ID')
  return `<aside class="analytics" aria-label="Analytics preferences" hidden>
    <p>May we use Google Analytics cookies to see which pages visitors use? You can change this choice in the footer.</p>
    <button type="button" data-choice="yes">Allow analytics</button>
    <button type="button" data-choice="no">Decline</button>
  </aside>
  <script defer src="js/analytics.js?v=${version}" data-measurement="${id}"></script>`
}
