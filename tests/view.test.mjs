// DOM mínimo en memoria. Comprueba el controlador, no medidas ni estilos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

class Element {
  children=[];
  text='';
  reset(){}
  replaceChildren(){this.children=[];}
  append(...items){this.children.push(...items);}
  set textContent(value){this.text=value;this.replaceChildren();}
  get textContent(){return this.text+this.children.map(c=>c.textContent).join('');}
}
const html=readFileSync(new URL('../billetera-prueba.html',import.meta.url),'utf8');
const nodes=new Map(Array.from(html.matchAll(/ id="([^"]+)"/g),m=>[m[1],new Element()]));
const get=id=>nodes.get(id);
Object.assign(globalThis,{
  window:globalThis,addEventListener(){},NIDO_CONFIG:{url:'https://mock.invalid',key:'mock'},writes:0,
  document:{getElementById:get,createElement:()=>new Element(),querySelectorAll:()=>[]},
  localStorage:{getItem:()=>null}
});
await import('./fixture.js');
await import('../wallet-preview.js');
const list=get('shared-list'),totals=get('shared-totals'),more=get('shared-more');
async function wait(fn){
  for(let i=0;i<100;i++){if(fn())return;await sleep(5);}
  assert.fail('No se alcanzó el estado esperado '+get('status').textContent);
}
test('integración de la vista simulada',async t=>{
  await t.test('totales incluyen segunda página y contenido literal',async()=>{
    await wait(()=>list.children.length===10);
    assert.equal(totals.textContent,'Debes$200.000Te deben$10.000');
    assert.match(list.children[0].textContent,/Te deben \$10.000/);
    assert.match(list.children[1].textContent,/<img src=x>/);
    for(const id of ['income','partner-wallet','savings'])assert.equal(get(id).hidden,false);
    more.onclick();
    assert.equal(list.children.length,11);
    assert.equal(more.hidden,true);
  });
  await t.test('muestra el centavo oficial antes y después del abono',async()=>{
    globalThis.scenario='rounded';
    get('refresh').onclick();
    await wait(()=>list.children.length===10);
    assert.ok(list.children[0].textContent.includes('Deuda inicial $20.000,01'));
    assert.ok(totals.textContent.includes('Te deben$10.000,01'));
  });
  for(const key of ['wrong','null','empty','error','wait'])await t.test(key,async()=>{
    globalThis.scenario=key;
    get('refresh').onclick();
    if(key==='wait'){
      await wait(()=>globalThis.release);
      globalThis.change('SIGNED_OUT',null);
      globalThis.release();
      await sleep(15);
      assert.equal(get('shared').hidden,true);
    }else await wait(()=>get('shared-status').textContent.startsWith(key==='empty'?'Todavía':'No se pudo'));
    assert.equal(list.children.length,0);
    assert.equal(totals.textContent,'');
    assert.equal(globalThis.writes,0);
  });
});
