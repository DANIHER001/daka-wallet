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
await import('./recovery-fixture.js');
const key=g=>fake.key(g);
const retry=g=>get(g==='saving'?'savings-retry':'mutation-retry').onclick();
async function wait(fn){
  for(let i=0;i<200;i++){if(fn())return;await sleep(3);}
  assert.fail(get('status').textContent);
}
let sequence=0;
async function boot(group,op){
  store.clear();
  fake.mode='ok';fake.calls=[];fake.holdAuth=false;fake.release=null;
  if(op)store.set(key(group),typeof op==='string'?op:JSON.stringify(op));
  for(const id of nodes.keys())nodes.set(id,new Element());
  await import('../wallet-preview.js?recovery='+ ++sequence);
  await wait(()=>get('balance').textContent==='$70.000' && !get('refresh').disabled);
}
for(const [group,op] of [['mutation',{...fake.remove(),kind:'other'}],['saving',{...fake.move(),rpc:'otra'}],['saving','{']]){
  test('vista bloquea y conserva '+group+' '+typeof op,async()=>{
    await boot(group,op);
    const raw=store.get(key(group));
    assert.match(get('status').textContent,/No se pudo verificar/);
    for(const id of ['save','expense-save','saving-create-button','mutation-retry','savings-retry','pair-save','tx-save'])
      assert.equal(get(id).disabled,true,id);
    await retry(group);
    assert.equal(fake.calls.length,0);
    assert.equal(store.get(key(group)),raw);
  });
}
for(const [group,op] of [['mutation',fake.remove()],['saving',fake.move()]]){
  test(group+' se restaura sin envío automático y se reintenta tras pérdida',async()=>{
    await boot(group,op);
    assert.equal(fake.calls.length,0);
    fake.mode='lost';
    await retry(group);
    assert.equal(store.get(key(group)),JSON.stringify(op));
    assert.match(get(group==='mutation'?'mutation-status':'savings-status').textContent,/No se confirmó/);
    fake.mode='ok';
    await Promise.all([retry(group),retry(group)]);
    assert.equal(fake.calls.length,2);
    assert.deepEqual(fake.calls[0],fake.calls[1]);
    assert.equal(fake.calls[1].args.p_request_id,op.id);
    assert.equal(store.size,0);
  });
  test(group+' cambio durante autenticación no envía ni borra',async()=>{
    await boot(group,op);
    fake.holdAuth=true;
    const attempt=retry(group);
    await wait(()=>fake.release);
    store.set(key(group),'otra referencia');
    fake.release();await attempt;
    assert.equal(fake.calls.length,0);
    assert.equal(store.get(key(group)),'otra referencia');
    assert.equal(get('save').disabled,true);
  });
  test(group+' respuesta tardía no borra una referencia distinta',async()=>{
    await boot(group,op);
    fake.mode='hold';
    const attempt=retry(group);
    await wait(()=>fake.release);
    store.set(key(group),'otra referencia');
    fake.release();await attempt;
    assert.equal(fake.calls.length,1);
    assert.equal(store.get(key(group)),'otra referencia');
    assert.match(get('status').textContent,/No se pudo verificar/);
  });
}
test('creación de ahorro nueva con coma y confirmación',async()=>{
  await boot();
  get('saving-name').value='Reserva';get('saving-description').value='';get('saving-goal').value='10,01';
  get('savings-create').onsubmit({preventDefault(){}});
  await wait(()=>fake.calls.length===1 && !get('refresh').disabled);
  assert.equal(fake.calls[0].args.p_goal,10.01);
  assert.equal(store.size,0);
});
test('rechazo explícito de la RPC liquida solo la referencia rechazada',async()=>{
  await boot('saving',fake.move());
  fake.mode='reject';
  await retry('saving');
  assert.equal(store.size,0);
  assert.match(get('savings-status').textContent,/rechazada/);
});
test('no se sobrescribe una referencia recién llegada de otra pestaña',async()=>{
  await boot();
  const raw=JSON.stringify(fake.move());
  store.set(key('saving'),raw);
  get('saving-name').value='Reserva';get('saving-description').value='';get('saving-goal').value='';
  get('savings-create').onsubmit({preventDefault(){}});
  assert.equal(store.get(key('saving')),raw);
  assert.equal(fake.calls.length,0);
  assert.equal(get('saving-create-button').disabled,true);
});
for(const mode of ['conflict','unknown'])test('respuesta P0001 '+mode+' conserva referencia',async()=>{
  const op=fake.move();
  await boot('saving',op);
  fake.mode=mode;
  await retry('saving');
  assert.equal(store.get(key('saving')),JSON.stringify(op));
  assert.equal(fake.calls.length,1);
  if(mode==='conflict')assert.equal(get('savings-retry').disabled,true);
});
