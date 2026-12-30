// DOM mínimo en memoria. Comprueba el controlador, no medidas ni estilos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

class Element {
  children=[];
  text='';
  reset(){}
  setAttribute(){}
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
const store=new Map();
globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
globalThis.confirm=()=>true;
await import('./transfer-fixture.js');
await import('../wallet-preview.js');
const tx=id=>get('tx-'+id);
const submit=()=>tx('form').onsubmit({preventDefault(){}});
async function wait(fn){
  for(let i=0;i<120;i++){if(fn())return;await sleep(5);}
  assert.fail(tx('status').textContent+' '+get('shared-status').textContent);
}
const ready=()=>wait(()=>tx('box').hidden===false);
function fill(amount,kind='debt'){
  tx('kind').value=kind;tx('kind').onchange();
  if(kind==='debt'){tx('expense').value='bill';tx('expense').onchange();}
  tx('amount').value=amount;
}
function balances(a,b){
  assert.deepEqual(sim.balances,{a,b});
  assert.equal(sim.savings,5000000n);
  assert.equal(sim.wealth(),11000000n);
}
test('secuencia de aceptación de pareja',async t=>{
  await ready();
  await t.test('rechazo por servidor ante saldo o deuda desactualizados',async()=>{
    fill('10000');
    assert.equal(tx('expense').children[1].textContent,'Gasto 1');
    assert.match(tx('detail').textContent,/Mercado · 30.12.2026 · Total .*40.000 · ID bill/);
    for(const mode of ['low','over']){
      sim.mode=mode;fill('10000');await submit();
      assert.match(tx('status').textContent,/rechazada/);
      assert.equal(store.size,0);balances(3000000n,3000000n);
    }
    sim.mode='ok';
  });
  await t.test('doble clic, abono parcial y bloqueo de las demás escrituras',async()=>{
    sim.mode='hold';fill('10000');const first=submit();await wait(()=>sim.release);
    await submit();
    assert.ok(get('pair-fields').disabled && get('save').disabled && get('saving-create-button').disabled);
    sim.release();await first;sim.mode='ok';
    assert.equal(sim.calls.length,3);assert.equal(sim.rows.length,1);
    balances(4000000n,2000000n);
    assert.equal(get('balance').textContent,'$20.000');
    assert.equal(get('partner-balance').textContent,'$40.000');
    assert.match(get('shared-totals').textContent,/Debes\$10.000/);
    assert.match(get('savings-total').textContent,/50.000/);
  });
  await t.test('sobreabono local de un centavo sin petición',async()=>{
    fill('10000,01');await submit();assert.equal(sim.calls.length,3);
    assert.match(tx('status').textContent,/supera/);
  });
  await t.test('liquidación perdida, recarga y reintento tras quedar la deuda a cero',async()=>{
    fill('');tx('full').onclick();assert.equal(tx('amount').value,'10000,00');
    sim.mode='lost';await submit();assert.equal(store.size,1);
    assert.equal(tx('retry').hidden,false);assert.ok(get('pair-fields').disabled);
    sim.change(null);await wait(()=>get('login').hidden===false);
    assert.equal(tx('list').children.length,0);
    sim.change('b');await ready();
    assert.equal(tx('retry').hidden,false);
    assert.match(get('shared-list').textContent,/Sin deuda pendiente/);
    await tx('retry').onclick();
    assert.deepEqual(sim.calls[3],sim.calls[4]);assert.equal(sim.rows.length,2);
    balances(5000000n,1000000n);assert.equal(store.size,0);
  });
  await t.test('transferencia libre y conciliación de ambas billeteras',async()=>{
    sim.change('a');await ready();
    assert.equal(tx('debt-option').disabled,true);
    fill('5000','free');tx('note').value='<img src=x>';await submit();
    balances(4500000n,1500000n);
    assert.equal(sim.rows.at(-1).shared_expense_id,null);
    assert.match(tx('list').children[0].textContent,/Transferencia libre.*Enviaste a Karo.*5.000.*<img src=x>/);
    assert.match(tx('list').children[1].textContent,/Abono · Mercado.*Recibiste de Karo/);
    assert.match(get('shared-totals').textContent,/Te deben\$0/);
  });
  await t.test('enviar más del saldo no registra otra operación',async()=>{
    fill('45000.01','free');await submit();balances(4500000n,1500000n);
    assert.equal(sim.rows.length,3);
  });
  await t.test('historial en varias páginas y centavos sin compensación',async()=>{
    for(let i=0;i<8;i++){fill('0,01','free');await submit();}
    assert.equal(tx('list').children.length,10);
    tx('more').onclick();assert.equal(tx('list').children.length,11);
    assert.equal(tx('more').hidden,true);
    balances(4499992n,1500008n);
    assert.equal(get('balance').textContent,'$44.999,92');
    assert.equal(get('partner-balance').textContent,'$15.000,08');
  });
});

test('alcancías con centavos por encima de Number seguro, meta y etiquetas',async()=>{
  sim.savingRows=[
    {id:'x',name:'Reserva',balance:'90071992547409.91',goal_amount:null},
    {id:'y',name:'Meta',balance:'0.02',goal_amount:'0.04'}
  ];
  get('refresh').onclick();
  await wait(()=>!get('refresh').disabled);
  assert.equal(get('savings-total').textContent,'$90.071.992.547.409,93');
  const card=get('savings-list').children[1];
  assert.match(card.textContent,/50,0%/);
  const [label,value,noteLabel,note]=card.children[5].children;
  assert.equal(label.htmlFor,value.id);
  assert.equal(noteLabel.htmlFor,note.id);
  assert.ok(label.textContent && noteLabel.textContent && value.id && note.id);
});
