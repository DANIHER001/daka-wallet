"""Ejecutar desde la raíz a probar. Segundo argumento 14050 solo en el control histórico."""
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
old = len(sys.argv)>2 and sys.argv[2]=='14050'
assert ('7000000n' in mock) == (not old)
mock += '''
const frozen=sessionStorage.getItem("mockRows");
if(frozen){
 const state=JSON.parse(frozen);
 server.rows=state.rows;
 server.balance=typeof server.balance==="bigint"?BigInt(state.balance):Number(state.balance);
}
'''
with sync_playwright() as pw:
    exe = os.environ.get('CHROMIUM_PATH')
    if not exe and Path('/usr/lib/chromium/chromium').exists():
        exe = shutil.which('chromium')
    browser = pw.chromium.launch(executable_path=exe)
    for width,height in [(360,800),(1366,900)]:
        for case in ("cc","pp","cp","pc"):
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
            expect(loc('#balance')).to_have_text('$70.000')
            for i,sep in enumerate(case):
                field('title').fill('Cena '+str(i+1))
                field('amount').fill('10000'+(',' if sep=='c' else '.')+'01')
                field('day').fill('2026-12-30')
                field('save').click()
                expect(loc('#refresh')).to_be_enabled()
                page.wait_for_function('n=>server.rows.length===n',arg=i+1)
                if i==0:
                    expect(loc('#balance')).to_have_text('$59.999,99')
                    expect(loc('.debt-card')).to_have_count(1)
            expect(loc('#balance')).to_have_text('Saldo sin precisión verificable' if old else '$49.999,98')
            assert page.evaluate("server.calls.length===2 && server.calls.every(a=>a.p_amount==='10000.01' && a.p_day==='2026-12-30')")
            page.evaluate("sessionStorage.setItem('mockRows',JSON.stringify({rows:server.rows,balance:String(server.balance)}))")
            for phase in ['original','recarga']:
                if phase=='recarga':
                    page.reload()
                expect(loc('#balance')).to_have_text('Saldo sin precisión verificable' if old else '$49.999,98')
                expect(loc('#status')).to_have_text('Saldo actualizado correctamente.')
                expect(loc('.debt-card')).to_have_count(0 if old else 2)
                assert page.evaluate('String(server.balance)')==('49999.979999999996' if old else '4999998')
                assert page.evaluate('server.rows.length===2 && document.documentElement.scrollWidth<=innerWidth')
                if phase=='recarga':
                    assert page.evaluate('server.calls.length===0')
                if not old:
                    expect(loc('.debt-card').first).to_contain_text('30/12/2026')
                    assert loc('input[placeholder]').evaluate_all("""xs=>xs.every(e=>{
                      const s=getComputedStyle(e,'::placeholder');
                      return e.labels.length && s.opacity==='1' && s.color==='rgb(185, 204, 189)' &&
                      getComputedStyle(e).backgroundColor==='rgb(20, 39, 28)';
                    })""")
                if out:
                    page.screenshot(full_page=True,path=out/f'{case}-{phase}-{width}.png')
            if not old:
                page.evaluate("server.invalidBalance='49999.979999999996'")
                loc('#refresh').click()
                expect(loc('#status')).to_contain_text('No se pudo verificar')
                expect(field('form')).to_be_hidden()
                expect(loc('#tx-box')).to_be_hidden()
                if out:
                    page.screenshot(path=out/f'{case}-bloqueo-{width}.png')
            assert not errors,errors
            print('OK',browser.version,width,case,'14050 reproducido' if old else 'precisión verificada')
            page.close()
    browser.close()
