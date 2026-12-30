"""Run with python tests/ui.py from repository root. No external traffic."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os
import shutil
import sys
out = Path(sys.argv[1]) if len(sys.argv)>1 else None
mock = Path('tests/fixture.js').read_text()
with sync_playwright() as pw:
    executable = os.environ.get('CHROMIUM_PATH')
    if not executable and Path('/usr/lib/chromium/chromium').exists():
        executable = shutil.which('chromium')
    browser=pw.chromium.launch(executable_path=executable)
    for width,height in [(360,800),(1366,900)]:
        page=browser.new_page(viewport=dict(width=width,height=height),service_workers='block')
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def route(r):
            url=r.request.url
            name=url.split('?')[0].split('/')[-1]
            if name=='config.js':
                return r.fulfill(content_type='text/javascript',body="window.writes=0;window.NIDO_CONFIG={url:'https://mock.invalid',key:'mock'}")
            if name=='supabase-js@2':
                return r.fulfill(content_type='text/javascript',body=mock)
            if url.startswith('http://localhost/') and name in ['billetera-prueba.html','wallet-preview.css','wallet-preview.js','finance.js','shared-debts.mjs','shared-entry.mjs','transfer.mjs']:
                return r.fulfill(path=name,content_type='text/javascript' if name.endswith('.mjs') else None)
            errors.append(url)
            r.abort()
        page.route('**/*',route)
        page.goto('http://localhost/billetera-prueba.html')
        loc=page.locator
        expect(loc('.debt-card')).to_have_count(10)
        expect(loc('#shared-totals strong')).to_have_text(['$200.000','$10.000'])
        expect(loc('.debt-card').first).to_contain_text('Te deben $10.000')
        expect(loc('#shared img')).to_have_count(0)
        expect(loc('#savings')).to_be_visible()
        expect(loc('#partner-wallet')).to_be_visible()
        expect(loc('#income')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if out:
            page.evaluate("document.querySelector('#shared').scrollIntoView()")
            page.screenshot(path=out/f'vista-{width}.png')
        loc('#shared-more').click()
        expect(loc('.debt-card')).to_have_count(11)
        expect(loc('#shared-more')).to_be_hidden()
        page.evaluate("window.scenario='rounded'")
        loc('#refresh').click()
        expect(loc('.debt-card').first).to_contain_text('Deuda inicial $20.000,01')
        expect(loc('#shared-totals strong')).to_have_text(['$200.000','$10.000,01'])
        for case in ['wrong','null','empty','error','wait']:
            page.evaluate("v=>window.scenario=v",case)
            loc('#refresh').click()
            if case=='wait':
                page.wait_for_function("!!window.release")
                page.evaluate("change('SIGNED_OUT',null);release()")
                expect(loc('#login')).to_be_visible()
                expect(loc('#shared')).to_be_hidden()
            else:
                expect(loc('#shared-status')).to_contain_text('Todavía' if case=='empty' else 'No se pudo')
            expect(loc('.debt-card')).to_have_count(0)
            expect(loc('#shared-totals strong')).to_have_count(0)
        assert not errors,errors
        assert page.evaluate('writes')==0
        print('OK',browser.version,width,height,'totales, tarjetas, paginación visual, texto seguro, B1/B2 visibles, ancho, nulo, vacío, error, cierre durante lectura, sin RPC de escritura')
        page.close()
    browser.close()
