import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare,sendTransfer,recoverTransfer,available} from '../transfer.mjs';
import {reconcile} from '../shared-debts.mjs';

const w={spaceId:'nest',userId:'b',rawBalance:'30000.00'};
const row={space_id:'nest',payer_id:'a',debtor_id:'b',id:'bill',remaining:1000001n};
const fields={kind:'debt',expense:'bill',amount:'10000,01',note:' Cena '};
const op=prepare(w,'a',[row],fields);
test('firma exacta de abono sin emisor ni tipo elegidos por el cliente',()=>{
  assert.deepEqual(op.args,{p_space_id:'nest',p_request_id:op.args.p_request_id,
    p_receiver_id:'a',p_amount:'10000.01',p_shared_expense_id:'bill',p_note:'Cena'});
});
test('importe libre hasta el saldo exacto, sin gasto',()=>{
  const a=prepare(w,'a',[],{...fields,amount:'30000',kind:'free',expense:null}).args;
  assert.equal(a.p_shared_expense_id,null);
  assert.equal(a.p_amount,'30000.00');
});
for(const [name,patch] of Object.entries({
  sobreabono:{amount:'10000.02'},cero:{amount:'0'},negativo:{amount:'-0.01'},
  milésimas:{amount:'0.001'},exponente:{amount:'1e2'},desconocido:{kind:'other'},
  mezclado:{kind:'free'},sinGasto:{expense:null},faltante:{expense:'x'},
  saldo:{kind:'free',expense:null,amount:'30000,01'}
}))test('bloqueo '+name,()=>assert.throws(()=>prepare(w,'a',[row],{...fields,...patch})));
for (const [name,patch] of Object.entries({otroDeudor:{debtor_id:'x'},otroPagador:{payer_id:'x'},
  otroNido:{space_id:'x'},liquidada:{remaining:0n}}))
  test('deuda inválida '+name,()=>assert.throws(()=>prepare(w,'a',[{...row,...patch}],fields)));
test('no hay autoenvíos ni saldos ambiguos',()=>{
  assert.throws(()=>prepare(w,'b',[row],fields));
  for(const val of [null,'1.234',NaN,99999999999999.99])assert.throws(()=>available(val));
  assert.equal(available('99999999999999.99'),9999999999999999n);
});
test('recuperación estricta y aislada por nido y emisor',()=>{
  const store={getItem:()=>JSON.stringify(op)};
  assert.deepEqual(recoverTransfer(store,w),op);
  for(const patch of [{spaceId:'otra'},{userId:'otra'}])assert.throws(()=>recoverTransfer(store,{...w,...patch}));
  assert.throws(()=>recoverTransfer({getItem:()=>JSON.stringify({...op,extra:true})},w));
});
test('receptor cambiado, sesión ajena o vencida impiden la RPC',async()=>{
  let calls=0;
  for (const [id,receiver,active] of [['b','x',true],['x','a',true],['b','a',false]]) {
    const db={auth:{getUser:()=>({data:{user:{id}}})},rpc(){calls++;}};
    await assert.rejects(sendTransfer(db,w,receiver,op,()=>active));
  }
  assert.equal(calls,0);
});
test('tiempo agotado, UUID inválido y error no reconocido preservan incertidumbre',async()=>{
  for(const r of [new Promise(()=>{}),{data:'ok'},{error:{code:'P0001',message:'otro'}}])
    await assert.rejects(sendTransfer({auth:{getUser:()=>({data:{user:{id:'b'}}})},
      rpc:()=>r},w,'a',op,()=>true,10));
});
test('historial rechaza una transferencia libre de otro nido, duplicada o vinculada',()=>{
  const t={space_id:'nest',id:'id',sender_id:'a',receiver_id:'b',amount:'1.00',transfer_type:'internal',shared_expense_id:null};
  for (const patch of [{space_id:'z'},{sender_id:'z'},{receiver_id:'a'},{shared_expense_id:'bill'}])
    assert.throws(()=>reconcile([],[{...t,...patch}],w,'a'));
  assert.throws(()=>reconcile([],[t,t],w,'a'));
});

test('transferencia libre con deuda abierta en ambas perspectivas, sin compensación',()=>{
  const e={...row,day:'2026-12-30',id:'bill',amount:'40000.00',payer_percentage:'50.00',
    debtor_percentage:'50.00',debtor_amount:'20000.00'};
  const t={space_id:'nest',id:'t',sender_id:'b',receiver_id:'a',amount:'20000.00',transfer_type:'internal',shared_expense_id:null};
  const b=reconcile([e],[t],w,'a'),a=reconcile([e],[t],{...w,userId:'a'},'b');
  assert.equal(b.payable,2000000n);assert.equal(a.receivable,b.payable);
  assert.equal(b.history[0].sent,true);assert.equal(a.history[0].sent,false);
  assert.equal(b.rows[0].paid,0n);
});
test('no presenta un receptor cuyo slot no coincide con el otro integrante',async()=>{
  const {readPartner}=await import('../finance.js');
  const db={from(){return {select(){return this;},eq(){return this;},neq(){return {data:[{slot:1,user_id:'other'}]};}};}};
  await assert.rejects(readPartner(db,{...w,slot:1}),/Identidad/);
});
