import test from 'node:test';
import assert from 'node:assert/strict';
import {readSharedDebts,reconcile,decimal} from '../shared-debts.mjs';

const w={spaceId:'n', userId:'a'};
const e={id:'e',space_id:'n',day:'2026-12-30',payer_id:'a',debtor_id:'b',amount:'40000',
  debtor_amount:'20000',payer_percentage:'50',debtor_percentage:'50'};
const t={id:'t',space_id:'n',shared_expense_id:'e',sender_id:'b',receiver_id:'a',
  transfer_type:'settlement',amount:'10000'};
const calc=(changes={},payments=[])=>reconcile([{...e,...changes}],payments,w,'b');
test('sin gastos',()=>assert.equal(reconcile([],[],w,'b').rows.length,0));
test('deuda inicial y abono parcial',()=>{
  assert.equal(calc().receivable,2000000n);
  assert.equal(calc({},[t]).receivable,1000000n);
});
test('liquidación y transferencia libre',()=>{
  assert.equal(calc({},[t,{...t,id:'f'}]).receivable,0n);
  assert.equal(calc({},[{...t,transfer_type:'internal',shared_expense_id:null}]).receivable,2000000n);
});
test('deudas opuestas sin compensar, perspectiva del deudor',()=>{
  const r=reconcile([e,{...e,id:'z',payer_id:'b',debtor_id:'a'}],[t],{...w,userId:'b'},'a');
  assert.deepEqual([r.payable,r.receivable],[1000000n,2000000n]);
});
test('porcentajes extremos y personalizados',()=>{
  for (const [p,d,amt] of [['0','100','40000'],['100','0','0'],['66.67','33.33','13332']])
    assert.equal(calc({payer_percentage:p,debtor_percentage:d,debtor_amount:amt}).receivable,BigInt(amt)*100n);
});
test('medio centavo redondea hacia arriba y rechaza cero',()=>{
  const base={amount:'0.01',debtor_amount:'0.01'};
  assert.equal(calc(base).receivable,1n);
  assert.throws(()=>calc({...base,debtor_amount:'0.00'}));
});
for (const [pct,other,official,invalid] of [
  ['49.99','50.01','0.00','0.01'],['50.01','49.99','0.01','0.00']
]) test('umbral de medio centavo al '+pct+' %',()=>{
  const input={amount:'0.01',debtor_percentage:pct,payer_percentage:other};
  assert.equal(calc({...input,debtor_amount:official}).receivable,official==='0.00'?0n:1n);
  assert.throws(()=>calc({...input,debtor_amount:invalid}));
});
test('límite numeric(16,2)',()=>assert.throws(()=>calc({
  amount:'100000000000000.00',debtor_amount:'50000000000000.00'
})));
test('precisión intermedia de la división numeric para importes grandes',()=>{
  const input={amount:'3000000000000.01',payer_percentage:'50.01',debtor_percentage:'49.99'};
  assert.equal(calc({...input,debtor_amount:'1499700000000.01'}).receivable,149970000000001n);
  assert.equal(calc({...input,amount:'1000000000000.01',debtor_amount:'499900000000.00'}).receivable,49990000000000n);
});
for(const field of ['amount','payer_percentage','debtor_percentage'])
  test('rechaza nulo en '+field,()=>assert.throws(()=>calc({[field]:null})));
test('porcentaje con tres cifras significativas tras la coma',()=>{
  assert.throws(()=>calc({payer_percentage:'50.001',debtor_percentage:'49.999'}));
});
test('centavos exactos y monto superior a MAX_SAFE_INTEGER en centavos',()=>{
  assert.equal(calc({amount:'0.60',debtor_amount:'0.300'},[{...t,amount:'0.1'},{...t,id:'2',amount:'0.2'}]).receivable,0n);
  const high=calc({amount:'99999999999999.99',debtor_amount:'99999999999999.99',payer_percentage:'0',debtor_percentage:'100'});
  assert.equal(decimal(high.receivable),'99.999.999.999.999,99');
});
for (const [key,patch] of Object.entries({
  nulo:{debtor_amount:null},impreciso:{debtor_amount:'20000.001'},numero:{amount:40000},
  negativo:{debtor_amount:'-1'},incoherente:{debtor_amount:'15000'},porcentaje:{payer_percentage:'50.01'},
  tercero:{payer_id:'c'},nido:{space_id:'s'}
})) test('bloquea gasto '+key,()=>assert.throws(()=>calc(patch)));
for (const [key,patch] of Object.entries({
  sobreabono:{amount:'20000.01'},cero:{amount:'0'},destino:{receiver_id:'b'},origen:{sender_id:'a'},
  ajeno:{space_id:'x'},huerfano:{shared_expense_id:'y'}
})) test('bloquea abono '+key,()=>assert.throws(()=>calc({},[{...t,...patch}])));
test('rechaza duplicados',()=>{
  assert.throws(()=>calc({},[t,t]));
  assert.throws(()=>reconcile([e,e],[],w,'b'));
});

function mock({change=false,alter=()=>{}}={}) {
  let auth=0;
  const logs=[];
  const data={daka_shared_expenses:[e],daka_transfers:Array.from({length:1001},(_,i)=>({...t,id:'t'+i,amount:'0.01'}))};
  return {logs,auth:{async getUser(){return {data:{user:{id:++auth===2 && change?'b':'a'}}};}},
    from(name){
      const filters={};
      return {
        select(s,opt){assert.ok(s.includes('amount::text'));assert.equal(opt.count,'exact');return this;},
        eq(k,v){filters[k]=v;return this;},
        order(k){assert.equal(k,'id');return this;},
        async range(start,end){
          assert.equal(filters.space_id,'n');
          if(name==='daka_transfers')assert.equal(filters.transfer_type,'settlement');
          logs.push([name,start]);
          const result={count:data[name].length,data:data[name].slice(start,Math.min(start+37,end+1))};
          if(start===37)alter(result);
          return result;
        }
      };
    }};
}
test('1001 abonos y límite real de 37',async()=>{
  const db=mock();
  assert.equal((await readSharedDebts(db,w,'b')).receivable,1998999n);
  assert.equal(db.logs.length,29);
});
for(const [k,alter] of Object.entries({
  faltante:r=>r.data=[],repetida:r=>r.data[0]=r.data[1],conteo:r=>r.count++,sinConteo:r=>r.count=null,
  red:r=>r.error=new Error('sin conexión')
})) test('página inválida '+k,async()=>assert.rejects(readSharedDebts(mock({alter}),w,'b')));
test('cambio de sesión',async()=>assert.rejects(readSharedDebts(mock({change:true}),w,'b')));
