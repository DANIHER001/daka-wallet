"""Solicitudes recuperadas. Solo datos simulados."""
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
mock = Path('tests/recovery-fixture.js').read_text()
mock += '''
const saved = sessionStorage.getItem("test-identity");
if (saved) Object.assign(fake, JSON.parse(saved));
else sessionStorage.setItem("test-identity",JSON.stringify({
  userId:fake.userId,spaceId:fake.spaceId,entryId:fake.entryId,target:fake.target,other:fake.other
}));
'''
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
        expect(loc('#balance')).to_have_text('$70.000')
        for group,scope in [('mutation','mutation'),('saving','savings')]:
            for valid in [False,True]:
                raw=page.evaluate('''([group,valid])=>{
                  const op=group==='mutation'?fake.remove():fake.move();
                  if (!valid) op[group==='mutation'?'kind':'rpc']='desconocida';
                  localStorage.setItem(fake.key(group),JSON.stringify(op));
                  return JSON.stringify(op);
                }''',[group,valid])
                page.reload()
                expect(loc('#balance')).to_have_text('$70.000')
                expect(loc('#refresh')).to_be_enabled()
                assert page.evaluate('fake.calls.length')==0
                retry=loc('#'+scope+'-retry')
                if not valid:
                    expect(loc('#status')).to_contain_text('No se pudo verificar')
                    for selector in ['#save','#expense-save','#pair-save','#saving-create-button','#tx-save']:
                        expect(loc(selector)).to_be_disabled()
                    expect(retry).to_be_disabled()
                    assert page.evaluate("g=>localStorage.getItem(fake.key(g))",group)==raw
                    if out:
                        page.screenshot(path=out/f'bloqueo-{group}-{width}.png')
                    # Solo se sustituye el dato sintético en el siguiente caso.
                else:
                    expect(retry).to_be_visible()
                    page.evaluate("fake.mode='lost'")
                    retry.click()
                    expect(loc('#'+scope+'-status')).to_contain_text('No se confirmó')
                    assert page.evaluate("g=>localStorage.getItem(fake.key(g))",group)==raw
                    if out:
                        loc('#'+scope).screenshot(path=out/f'incierta-{group}-{width}.png')
                    page.evaluate("fake.mode='ok'")
                    retry.click()
                    expect(retry).to_be_hidden()
                    assert page.evaluate('fake.calls.length===2 && JSON.stringify(fake.calls[0])===JSON.stringify(fake.calls[1])')
                    assert page.evaluate("g=>localStorage.getItem(fake.key(g))",group) is None
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors
        print('OK',width,height,'bloqueo, conservación y reintento idéntico de B1 y B2')
        page.close()
    browser.close()
