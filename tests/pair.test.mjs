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
const store=new Map();
globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
globalThis.confirm=()=>true;
await import('./pair-fixture.js');
await import('../wallet-preview.js');
const f=n=>get('pair-'+n);
const submit=()=>f('form').onsubmit({preventDefault(){}});
async function wait(fn){
  for(let i=0;i<100;i++){if(fn())return;await sleep(5);}
  assert.fail(f('status').textContent+' '+get('status').textContent);
}
function fill(amount,percent){
  f('title').value='Cena';
  f('amount').value=amount;
  f('mode').value=percent?'custom':'equal';
  if(percent)f('percent').value=percent;
  f('mode').onchange();
}
test('flujo de alta con servidor simulado',async t=>{
  await wait(()=>get('shared-status').textContent.includes('Todavía'));
  await t.test('cancelar, validación y fallo de almacenamiento impiden envío',async()=>{
    fill('0');await submit();
    fill('5','101');await submit();
    fill('100');globalThis.confirm=()=>false;await submit();globalThis.confirm=()=>true;
    const put=localStorage.setItem;
    localStorage.setItem=()=>{throw Error();};await submit();localStorage.setItem=put;
    assert.equal(server.calls.length,0);
    assert.equal(store.size,0);
  });
  await t.test('pestaña ocupada evita un envío paralelo',async()=>{
    Object.defineProperty(navigator,'locks',{configurable:true,value:{
      request:async (name,opts,callback)=>{assert.ok(opts.ifAvailable);return callback(null);}
    }});
    fill('1000');await submit();
    assert.match(f('status').textContent,/otra pestaña/);
    assert.equal(server.calls.length,0);
    delete navigator.locks;
  });
  await t.test('50/50, doble clic y actualización de ambas billeteras e historial',async()=>{
    fill('40000');
    server.mode='hold';
    const first=submit();
    await wait(()=>globalThis.releasePair);
    await submit();
    assert.ok(get('save').disabled && get('saving-create-button').disabled);
    releasePair();await first;
    assert.equal(server.calls.length,1);
    assert.equal(server.balance,3000000n);
    assert.equal(server.calls[0].p_payer_percentage,'50.00');
    assert.match(get('balance').textContent,/30.000/);
    assert.match(get('partner-balance').textContent,/30.000/);
    assert.match(get('shared-totals').textContent,/Te deben\$20.000/);
    assert.equal(store.size,0);
    for(const name of ['entries','members','daka_savings','daka_shared_expenses','daka_transfers'])
      assert.ok(server.reads.filter(x=>x===name).length>=2);
  });
  await t.test('rechazo de saldo por el servidor incluso con porcentaje propio cero',async()=>{
    server.mode='ok';fill('30000,01','0');await submit();
    assert.match(f('status').textContent,/Saldo insuficiente/);
    assert.equal(server.calls.length,2);
    assert.equal(server.rows.length,1);
    assert.equal(store.size,0);
    assert.equal(f('save').disabled,false);
  });
  await t.test('pérdida de respuesta, restauración, mismo UUID y un único descuento',async()=>{
    server.mode='lost';fill('10000','66,67');await submit();
    assert.equal(store.size,1);
    assert.equal(f('retry').hidden,false);
    assert.ok(get('save').disabled && get('saving-create-button').disabled);
    await submit();
    assert.equal(server.calls.length,3);
    change('SIGNED_OUT',null);
    await wait(()=>get('login').hidden===false);
    assert.equal(f('title').value,'');
    change('SIGNED_IN',{user:{id:'a'}});
    await wait(()=>!f('form').hidden && !f('retry').hidden);
    assert.equal(f('percent').value,'66,67');
    await f('retry').onclick();
    assert.deepEqual(server.calls[3],server.calls[2]);
    assert.equal(server.rows.length,2);
    assert.equal(server.balance,2000000n);
    assert.equal(store.size,0);
    assert.match(get('shared-totals').textContent,/Te deben\$23.333/);
    assert.equal(get('save').disabled,false);
  });
  await t.test('Karo como pagadora, 100 % y categorías opcionales',async()=>{
    server.mode='ok';server.user='b';
    change('SIGNED_IN',{user:{id:'b'}});
    await wait(()=>f('payer').textContent.includes('Karo'));
    fill('100','100');await submit();
    assert.equal(server.rows.at(-1).payer_id,'b');
    assert.equal(server.rows.at(-1).debtor_amount,'0.00');
    assert.equal(server.calls.at(-1).p_category,'');
  });

  await t.test('referencia dañada bloquea la escritura sin eliminarla',async()=>{
    const k='daka-shared-v2:b:n';
    store.set(k,'{incorrecto');
    get('refresh').onclick();
    await wait(()=>f('status').textContent.includes('verificar la referencia'));
    assert.equal(f('save').hidden,true);
    assert.equal(store.get(k),'{incorrecto');
    assert.equal(get('save').disabled,true);
  });
});

for(const [first,second] of [[',',','],['.','.'],[',','.'],['.',',']]){
  test('centavos exactos y dos tarjetas después de actualizar '+first+' / '+second,async()=>{
    Object.assign(server,{user:'a',balance:7000000n,rows:[],calls:[],mode:'ok'});
    change('SIGNED_IN',{user:{id:'a'}});
    await wait(()=>get('balance').textContent==='$70.000' && !get('refresh').disabled);
    for(const mark of [first,second]){
      fill('10000'+mark+'01');
      await submit();
    }
    assert.equal(server.balance,4999998n);
    assert.deepEqual(server.calls.map(a=>a.p_amount),['10000.01','10000.01']);
    assert.equal(new Set(server.calls.map(a=>a.p_request_id)).size,2);
    assert.deepEqual(server.rows.map(r=>r.debtor_amount),['5000.01','5000.01']);
    function verify(){
      assert.equal(get('balance').textContent,'$49.999,98');
      const cards=get('shared-list').children;
      assert.equal(cards.length,2);
      for(const card of cards)assert.ok(card.textContent.includes('$10.000,01'));
      assert.equal(server.calls.length,2);
    }
    verify();
    get('refresh').onclick();
    await wait(()=>!get('refresh').disabled);
    verify();
  });
}
test('saldo con residuos bloquea operaciones y no anuncia éxito',async()=>{
  server.invalidBalance='49999.979999999996';
  get('refresh').onclick();
  await wait(()=>!get('refresh').disabled);
  assert.match(get('status').textContent,/No se pudo verificar/);
  assert.doesNotMatch(get('status').textContent,/correctamente/);
  assert.equal(get('income').hidden,true);
  assert.equal(f('form').hidden,true);
  assert.equal(get('tx-box').hidden,true);
  assert.equal(get('shared-list').children.length,0);
});

test('reinicio del controlador con las filas persistidas y sin reenvíos',async()=>{
  delete server.invalidBalance;
  for(const id of nodes.keys())nodes.set(id,new Element());
  await import('../wallet-preview.js?reinicio');
  await wait(()=>get('shared-list').children.length===2 && !get('refresh').disabled);
  assert.equal(get('balance').textContent,'$49.999,98');
  assert.equal(server.calls.length,2);
});
test('gasto personal compara centavos antes de confirmar',async()=>{
  const seen=[];
  const confirmBefore=globalThis.confirm;
  globalThis.confirm=msg=>{seen.push(msg);return false;};
  try{
    get('expense-description').value='Control';
    for(const value of ['49999.99','49999,981','49.999,98','49999,98','49999.98']){
      get('expense-amount').value=value;
      await get('expense').onsubmit({preventDefault(){}});
    }
    assert.equal(seen.length,2);
    assert.ok(seen.every(s=>s.includes('$49.999,98')));
  }finally{globalThis.confirm=confirmBefore;}
});
