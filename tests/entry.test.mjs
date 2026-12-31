import test from 'node:test';
import assert from 'node:assert/strict';
import {payload,sendShared,recover} from '../shared-entry.mjs';
import {createEntry,mutateEntry,writeSaving,readSavingMoves,readSavings,readPersonalHistory} from '../finance.js';

const base={title:' Cena ',amount:'40000,01',percentage:'50',category:' Hogar ',day:'2026-12-30',note:' Mesa '};
const w={userId:'k',spaceId:'n'};
const id=crypto.randomUUID();
const op={userId:'k',args:{p_space_id:'n',p_request_id:id,...payload(base)}};
const auth={getUser:async()=>({data:{user:{id:'k'}}})};

test('contrato v2 exacto, sin pagador ni deuda en argumentos',async()=>{
  const db={auth,rpc(name,args){
    assert.equal(name,'daka_create_shared_expense_v2');
    assert.deepEqual(args,{p_space_id:'n',p_request_id:id,p_title:'Cena',p_amount:'40000.01',
      p_payer_percentage:'50.00',p_category:'Hogar',p_day:'2026-12-30',p_note:'Mesa'});
    return {data:id};
  }};
  assert.deepEqual(await sendShared(db,w,op,()=>true),{id});
});
test('escala exacta en ambos límites monetarios',()=>{
  for(const value of ['0.01','99999999999999.99'])assert.equal(payload({...base,amount:value}).p_amount,value);
});
test('repartos 0, 50, 66,67 y 100',()=>{
  for(const value of ['0.00','50.00','66.67','100.00'])
    assert.equal(payload({...base,percentage:value}).p_payer_percentage,value);
});
for(const [key,inputs] of Object.entries({
  amount:['','0','-1','1,234','2.345','1e3','10.000,00','100000000000000','Infinity'],
  percentage:['','-1','100.01','1.111','NaN'],title:['  ','a'.repeat(201)],
  day:['','2026-02-29','2026-13-01','0000-01-01']
}))test('rechaza valores inválidos de '+key,()=>{
  for(const input of inputs)assert.throws(()=>payload({...base,[key]:input}));
});
test('restauración aislada por cuenta y nido, sin aceptar RPC adicionales',()=>{
  const storage={getItem:()=>JSON.stringify(op)};
  assert.deepEqual(recover(storage,w),op);
  for(const patch of [{userId:'x'},{spaceId:'x'}])assert.throws(()=>recover(storage,{...w,...patch}));
  assert.throws(()=>recover({getItem:()=>JSON.stringify({...op,rpc:'otro'})},w));
});
test('sesión ajena o vista vencida no invoca la RPC',async()=>{
  let calls=0;
  for (const [a,current] of [[auth,false],[{getUser:()=>({data:{user:{id:'x'}}})},true]])
    await assert.rejects(sendShared({auth:a,rpc(){calls++;}},w,op,()=>current));
  assert.equal(calls,0);
});
test('respuesta sin UUID, error desconocido y tiempo agotado son inciertos',async()=>{
  for(const r of [{data:null},{data:'ok'},{error:{code:'P0001',message:'desconocido'}},new Promise(()=>{})])
    await assert.rejects(sendShared({auth,rpc:()=>r},w,op,()=>true,10));
});
test('regresión de alta, edición y eliminación personal y ahorro vía RPC',async()=>{
  const calls=[];
  const db={auth,rpc(name,args){calls.push(name);assert.equal(args.p_request_id,id);return {data:id};}};
  for(const kind of ['income','expense'])await createEntry(db,w,id,base,kind);
  const account={userId:crypto.randomUUID(),spaceId:crypto.randomUUID()};
  const common={...account,id};
  db.auth={getUser:()=>({data:{user:{id:account.userId}}})};
  db.from=()=>({select(){return this;},eq(){return this;},data:[{id,space_id:account.spaceId}]});
  const values={title:'Cena',amount:40000.01,day:base.day,category:'Hogar'};
  await mutateEntry(db,account,{...common,kind:'update',entryId:id,values},()=>true);
  await mutateEntry(db,account,{...common,kind:'delete',entryId:id},()=>true);
  await writeSaving(db,account,{...common,rpc:'daka_create_savings_v2',args:{
    p_space_id:account.spaceId,p_name:'Reserva',p_icon:'🐷',p_goal:null,p_description:''}},()=>true);
  await writeSaving(db,account,{...common,rpc:'daka_savings_move_v2',args:{
    p_savings_id:id,p_type:'deposit',p_amount:0.01,p_note:''}},()=>true);
  assert.deepEqual(calls,['daka_create_personal_entry_v2','daka_create_personal_entry_v2',
    'daka_update_personal_entry_v2','daka_delete_personal_entry_v2','daka_create_savings_v2','daka_savings_move_v2']);
});
test('regresión de historial personal y consultas de alcancías',async()=>{
  const seen=[];
  const db={auth,from(table){
    seen.push(table);
    return {select(){return this;},eq(k,v){seen.push([k,v]);return this;},order(){return this;},in(){return this;},
      range(){return {data:[{id}]};},then(resolve){resolve({data:[{id}]});}};
  }};
  assert.equal((await readPersonalHistory(db,w)).rows[0].id,id);
  assert.equal((await readSavings(db,w))[0].id,id);
  assert.equal((await readSavingMoves(db,id))[0].id,id);
  assert.deepEqual(seen,['entries',['space_id','n'],['owner_id','k'],['scope','personal'],['deleted',false],
    'daka_savings',['space_id','n'],['archived',false],'daka_savings_movements',['savings_id',id]]);
});
test('autenticación fuera de plazo nunca envía una petición tardía',async()=>{
  let release,calls=0;
  const db={auth:{getUser:()=>new Promise(r=>{release=r;})},rpc(){calls++;}};
  await assert.rejects(sendShared(db,w,op,()=>true,10));
  release(await auth.getUser());
  await Promise.resolve();
  assert.equal(calls,0);
});
