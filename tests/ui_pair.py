"""Playwright con sesión, saldo, rechazos y pérdida de respuesta simulados."""
from pathlib import Path
import os
import sys
import shutil
from playwright.sync_api import sync_playwright, expect

out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if out:
    out.mkdir(parents=True, exist_ok=True)
allowed = {'billetera-prueba.html','wallet-preview.css','wallet-preview.js','finance.js',
           'shared-debts.mjs','shared-entry.mjs','transfer.mjs'}
mock = Path('tests/pair-fixture.js').read_text()
with sync_playwright() as pw:
    exe = os.environ.get('CHROMIUM_PATH')
    if not exe and Path('/usr/lib/chromium/chromium').exists():
        exe = shutil.which('chromium')
    browser = pw.chromium.launch(executable_path=exe)
    for width,height in [(360,800),(1366,900)]:
        errors = []
        page = browser.new_page(viewport={'width':width,'height':height},service_workers='block')
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.on('dialog',lambda d:d.accept())
        def handle(route):
            url = route.request.url.split('?')[0]
            name = url.split('/')[-1]
            if url == 'http://localhost/config.js':
                return route.fulfill(content_type='text/javascript',body="window.NIDO_CONFIG={url:'https://mock.invalid',key:'mock'}")
            if url == 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2':
                return route.fulfill(content_type='text/javascript',body=mock)
            if url == 'http://localhost/'+name and name in allowed:
                return route.fulfill(path=name,content_type='text/javascript' if name.endswith('.mjs') else None)
            errors.append(url)
            route.abort()
        page.route('**/*',handle)
        page.goto('http://localhost/billetera-prueba.html')
        loc = page.locator
        def field(s):
            return loc('#pair-'+s)
        def evidence(label,selector='#pair-form'):
            target = loc(selector)
            expect(target).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert target.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
            if out:
                target.screenshot(path=out/f'{label}-{width}.png')
        def fill(amount,pc=None):
            field('title').fill('Cena en el malecón')
            field('amount').fill(amount)
            field('mode').select_option('custom' if pc else 'equal')
            if pc:
                field('percent').fill(pc)
        expect(field('payer')).to_contain_text('Dani')
        expect(loc('#shared-status')).to_contain_text('Todavía')
        fill('40000')
        evidence('mitades')
        field('save').click()
        expect(loc('#shared-totals strong')).to_have_text(['$0','$20.000'])
        expect(loc('#balance')).to_contain_text('30.000')
        expect(loc('#partner-balance')).to_contain_text('30.000')
        evidence('confirmado','#shared')
        fill('30000,01','0')
        field('save').click()
        expect(field('status')).to_contain_text('Saldo insuficiente')
        evidence('rechazo')
        fill('10000','100,01')
        field('save').click()
        expect(field('status')).to_contain_text('entre 0 y 100')
        assert page.evaluate('server.calls.length')==2
        fill('10000','66,67')
        expect(field('summary')).to_contain_text('Karo 33,33 %')
        evidence('personalizado')
        page.evaluate("server.mode='lost'")
        field('save').click()
        expect(field('retry')).to_be_visible()
        expect(loc('#save')).to_be_disabled()
        expect(loc('#saving-create-button')).to_be_disabled()
        expect(field('amount')).to_have_value('10000,00')
        expect(field('percent')).to_have_value('66,67')
        evidence('incierto')
        field('retry').click()
        expect(loc('#shared-totals strong')).to_have_text(['$0','$23.333'])
        expect(loc('#balance')).to_contain_text('20.000')
        expect(loc('#save')).to_be_enabled()
        expect(loc('#saving-create-button')).to_be_enabled()
        assert page.evaluate('server.rows.length===2 && server.calls.length===4 && JSON.stringify(server.calls[2])===JSON.stringify(server.calls[3])')
        evidence('recuperado','#shared')
        assert not errors,errors
        print('OK',browser.version,width,height,'50/50, saldo, rechazo, porcentaje, reintento, dos gastos y cuatro peticiones simuladas')
        page.close()
    browser.close()
