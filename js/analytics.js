// First-party opt-in. No Google Analytics script is requested before consent.
(() => {
  const id = document.currentScript.dataset.measurement
  const canonical = document.querySelector('link[rel="canonical"]')
  if (!canonical || location.origin !== new URL(canonical.href).origin) return

  const panel = document.querySelector('.analytics')
  const settings = document.querySelector('#analytics-settings')
  const key = 'dosi.analytics.v1'
  let enabled = false

  function start() {
    if (enabled) return
    enabled = true
    window['ga-disable-' + id] = false
    window.dataLayer = window.dataLayer || []
    function gtag() { window.dataLayer.push(arguments) }
    gtag('consent', 'default', {
      analytics_storage: 'granted', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied'
    })
    gtag('js', new Date())
    gtag('config', id, {
      page_location: canonical.href,
      page_referrer: document.referrer.split(/[?#]/)[0],
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    })
    const tag = document.createElement('script')
    tag.async = true
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id
    document.head.append(tag)
  }

  let choice
  try { choice = localStorage.getItem(key) } catch { /* Storage may be blocked. */ }
  if (choice === 'yes') start()
  panel.hidden = choice === 'yes' || choice === 'no'
  settings.hidden = false
  settings.onclick = () => {
    panel.hidden = false
    panel.querySelector('button').focus()
  }
  panel.addEventListener('click', event => {
    const value = event.target.dataset.choice
    if (!value) return
    try { localStorage.setItem(key, value) } catch { /* Apply for this page only. */ }
    panel.hidden = true
    if (value === 'yes') start()
    else if (enabled) {
      window['ga-disable-' + id] = true
      location.reload()
    }
  })
})()
