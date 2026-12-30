"""Mobile browser acceptance tests. Use only with a disposable loopback Postgres service."""
import os
from pathlib import Path
import secrets
import sys
import threading

if '--test' not in sys.argv or os.environ.get('PGHOST') != '127.0.0.1' or os.getenv('DOSI_DATABASE_URL'):
    raise SystemExit('Pass --test and use the disposable loopback database.')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from inventory import server
from playwright.sync_api import sync_playwright, expect
from psycopg import sql

os.environ['SETUP_KEY'] = secrets.token_hex(32)
password = secrets.token_hex(18)
output = Path('mobile/build/screens')
output.mkdir(parents=True, exist_ok=True)


def exercise(browser, engine):
    errors = []
    context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
                                  color_scheme='light', locale='en-IN')
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(10000)
    url = server.BASE + '/dashboard/'
    headers = {'Origin': server.BASE}

    def api(route, payload=None):
        endpoint = server.BASE + '/api/' + route
        result = context.request.get(endpoint) if payload is None else context.request.post(
            endpoint, data=payload, headers=headers)
        assert result.ok, (route, result.status)
        return result.json()

    def screen(name):
        for width in (320, 390, 430, 768):
            page.set_viewport_size({'width': width, 'height': 844})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), (name, width)
        page.set_viewport_size({'width': 390, 'height': 844})
        page.screenshot(path=str(output / f'{engine}-{name}.png'))

    def click(selector):
        page.locator(selector).click()

    def submit():
        click('dialog[open] .primary')
        expect(page.locator('dialog')).not_to_be_visible()

    if engine == 'chromium':
        api('setup', {'name':'Demo owner','username':'owner','password':password,'key':os.environ['SETUP_KEY']})
        initial = api('state')
        api('sheet', {'day':initial['day'],'version':initial['version'],
                      'rows':[dict(v,opening=100,price=5000) for v in initial['variants']]})
        api('logout', {})
    page.goto(url)
    page.locator('[name=username]').fill('owner')
    page.locator('[name=password]').fill(password)
    click('form .primary')
    expect(page.locator('.phone-header')).to_be_visible()
    if engine == 'webkit':
        # The second browser picks up the first session's closed day.
        expect(page.locator('#sync')).to_have_text('Closed')
        click('[data-action=correctDay]')
        page.locator('[name=reason]').fill('Check returned pack')
        submit()
        expect(page.locator('#sync')).to_have_text('Founder correction')
    shop = 'Dawat ' + engine
    click('#stock-client')
    click('dialog [data-action=newClient]')
    page.locator('[name=client]').fill(shop)
    submit()
    expect(page.locator('#stock-client')).to_have_text(shop)
    screen('inventory')
    first = page.locator('.phone-product').first
    if first.locator('.product-heading').get_attribute('aria-expanded') != 'true':
        first.locator('.product-heading').click()
    first.locator('[data-step="1"]').first.click()
    first.locator('[data-step="1"]').nth(2).click()
    click('[data-mode=returned]')
    first.locator('[data-step="1"]').first.click()
    expect(page.locator('#phone-bill')).to_have_text('₹100.00')
    click('[data-action=save]')
    expect(page.locator('#notice')).to_have_text('Saved for '+shop)
    click('[data-tab=clients]')
    click('[data-pane=settlements]')
    account = page.locator(f'details[data-shop="{shop}"]')
    account.locator('summary').click()
    account.locator('[data-action=payment]').click()
    page.locator('[name=amount]').fill('40.25')
    expect(page.locator('#remaining')).to_contain_text('₹59.75')
    submit()
    expect(account.locator('.due')).to_contain_text('₹59.75')
    screen('settlements')
    click('[data-tab=analysis]')
    click('[data-range="7"]')
    expect(page.locator('.plot [data-month]')).to_have_count(7)
    screen('analysis')
    click('[data-tab=activity]')
    expect(page.locator('.phone-main')).to_contain_text(shop)
    click('nav [data-action=account]')
    click('dialog [data-tab=team]')
    expect(page.locator('.phone-main')).to_contain_text('Demo owner')
    click('nav [data-action=account]')
    click('dialog [data-tab=close]')
    if engine == 'chromium':
        click('[data-action=close]')
        submit()
    expect(page.locator('#sync')).to_have_text('Closed')
    assert not errors, errors
    context.close()


assert server.TEST and server.dbname.startswith('test_')
server.initialize()
http = server.make_server('127.0.0.1', server.PORT, server.app, threaded=True)
threading.Thread(target=http.serve_forever,daemon=True).start()
try:
    with server.db() as db:
        server.SETTLEMENTS_FROM = str(db.execute('SELECT current_date AS day').fetchone()['day'])
    with sync_playwright() as pw:
        for engine in ('chromium', 'webkit'):
            browser = getattr(pw,engine).launch()
            try:
                exercise(browser,engine)
                print('PASS',engine)
            finally:
                browser.close()
finally:
    http.shutdown()
    with server.psycopg.connect(dbname='postgres',autocommit=True) as db:
        db.execute(sql.SQL('DROP DATABASE {} WITH (FORCE)').format(sql.Identifier(server.dbname)))
