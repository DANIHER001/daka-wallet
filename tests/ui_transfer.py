"""Laboratorio de transferencias. Solo datos simulados."""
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
mock = Path('tests/transfer-fixture.js').read_text()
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
            return loc('#tx-'+s)
        def evidence(label):
            block=field('box')
            expect(block).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert block.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            if out:
                block.screenshot(path=out/f'{label}-{width}.png')
        def debt():
            field('kind').select_option('debt')
            field('expense').select_option('bill')
        expect(field('receiver')).to_contain_text('Para Dani')
        expect(loc('#shared-totals strong')).to_have_text(['$20.000','$0'])
        debt()
        expect(field('detail')).to_contain_text('Mercado')
        expect(field('detail')).to_contain_text('ID bill')
        assert field('detail').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        assert field('expense').evaluate('''e=>{
          const c=document.createElement('canvas').getContext('2d'),s=getComputedStyle(e);
          c.font=s.fontSize+' '+s.fontFamily;
          return c.measureText(e.selectedOptions[0].text).width+parseFloat(s.paddingLeft)+40<=e.clientWidth;
        }''')
        expect(loc('.saving-card label')).to_have_count(2)
        assert loc('.saving-card input').evaluate_all("xs=>xs.length===2 && xs.every(e=>e.labels[0].offsetWidth>0)")
        if out:
            loc('.saving-card').screenshot(path=out/f'alcancia-{width}.png')
        field('amount').fill('10000')
        evidence('parcial')
        field('save').click()
        expect(loc('#balance')).to_have_text('$20.000')
        expect(loc('#partner-balance')).to_have_text('$40.000')
        expect(loc('#shared-totals strong')).to_have_text(['$10.000','$0'])
        debt()
        field('amount').fill('10000,01')
        field('save').click()
        expect(field('status')).to_contain_text('supera')
        assert page.evaluate('sim.calls.length')==1
        evidence('sobreabono')
        field('full').click()
        expect(field('amount')).to_have_value('10000,00')
        page.evaluate("sim.mode='lost'")
        field('save').click()
        expect(field('retry')).to_be_visible()
        expect(loc('#pair-save')).to_be_disabled()
        expect(loc('#saving-create-button')).to_be_disabled()
        expect(loc('#save')).to_be_disabled()
        evidence('incierta')
        loc('#refresh').click()
        expect(loc('#shared-totals strong')).to_have_text(['$0','$0'])
        field('retry').click()
        expect(field('status')).to_contain_text('confirmada')
        expect(loc('#tx-list li')).to_have_count(2)
        assert page.evaluate("JSON.stringify(sim.calls[1])===JSON.stringify(sim.calls[2]) && sim.rows.length===2")
        expect(loc('#balance')).to_have_text('$10.000')
        expect(loc('#partner-balance')).to_have_text('$50.000')
        evidence('liquidada')
        page.evaluate("sim.change('a')")
        expect(field('receiver')).to_contain_text('Para Karo')
        expect(field('debt-option')).to_be_disabled()
        field('kind').select_option('free')
        field('amount').fill('5000')
        field('note').fill('Para tu billetera')
        evidence('libre')
        field('save').click()
        expect(loc('#balance')).to_have_text('$45.000')
        expect(loc('#partner-balance')).to_have_text('$15.000')
        expect(loc('#shared-totals strong')).to_have_text(['$0','$0'])
        expect(loc('#tx-list li')).to_have_count(3)
        expect(loc('#tx-list li').first).to_contain_text('Transferencia libre')
        expect(loc('#savings-total')).to_contain_text('50.000')
        assert page.evaluate('sim.wealth()===11000000n && sim.calls[3].p_shared_expense_id===null')
        evidence('conciliada')
        field('kind').select_option('free')
        field('amount').fill('45000,01')
        field('save').click()
        expect(field('status')).to_contain_text('Saldo insuficiente')
        assert page.evaluate('sim.calls.length===4 && sim.rows.length===3')
        # Lectura independiente tras la conciliación, sin cambiar saldos ni emitir RPC de escritura.
        page.evaluate('''sim.savingRows=[
          {id:'x',name:'Reserva',balance:'90071992547409.91',goal_amount:null},
          {id:'y',name:'Meta',balance:'0.02',goal_amount:'0.04'}
        ]''')
        loc('#refresh').click()
        expect(loc('#savings-total')).to_have_text('$90.071.992.547.409,93')
        value=loc('.saving-card strong').first
        expect(value).to_have_text('$90.071.992.547.409,91')
        for size in ([360,320,390] if width==360 else [1366]):
            page.set_viewport_size({'width':size,'height':height})
            for zoom in ['100%','150%']:
                page.evaluate('z=>document.documentElement.style.fontSize=z',zoom)
                value.scroll_into_view_if_needed()
                metrics=value.evaluate('''async e=>{
                  await document.fonts.ready;
                  const box=e.getBoundingClientRect(), range=document.createRange();
                  range.selectNodeContents(e);
                  const lines=Array.from(range.getClientRects());
                  const card=e.closest('.saving-card').getBoundingClientRect();
                  return {width:box.width,lines:lines.length,font:getComputedStyle(e).fontSize,
                    rightMargin:card.right-Math.max(...lines.map(r=>r.right)),
                    fits:lines.length>0 && box.left>=card.left && box.right<=card.right &&
                      lines.every(r=>r.left>=box.left-0.5 && r.right<=box.right+0.5 &&
                        r.top>=card.top && r.bottom<=card.bottom) && e.scrollWidth<=e.clientWidth+1};
                }''')
                print('Reserva',size,zoom,metrics,flush=True)
                if out:
                    loc('.saving-card').first.screenshot(path=out/f'reserva-{size}-{zoom[:-1]}.png')
                assert metrics['fits'] and metrics['rightMargin']>0,metrics
                if zoom=='100%':
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                    if size in (360,1366):
                        assert metrics['lines']==1,metrics
            page.evaluate("document.documentElement.style.fontSize=''")
        assert page.evaluate('sim.calls.length===4 && sim.rows.length===3')
        assert not errors,errors
        print('OK',browser.version,width,height,'abono, sobreabono, liquidación, reintento, libre, saldo y conciliación')
        page.close()
    browser.close()
