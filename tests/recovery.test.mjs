import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverLocal,mutateEntry,writeSaving} from '../finance.js';

const uid=()=>crypto.randomUUID();
const w={userId:uid(),spaceId:uid()}, entryId=uid(),target=uid();
const meta={...w,id:uid()};
const values={title:'Mercado',category:'Hogar',day:'2026-12-30',amount:10000.01};
const edit={...meta,entryId,kind:'update',values};
const remove={...meta,entryId,kind:'delete'};
const create={...meta,rpc:'daka_create_savings_v2',args:{
  p_name:'Reserva',p_space_id:w.spaceId,p_description:'',p_goal:null,p_icon:'🐷'}};
const move={...meta,rpc:'daka_savings_move_v2',args:{
  p_type:'deposit',p_savings_id:target,p_amount:0.01,p_note:'Prueba'}};
const args=(operation,patch)=>({...operation,args:{...operation.args,...patch}});
const change=patch=>({...edit,values:{...values,...patch}});
const sender=g=>g==='mutation'?mutateEntry:writeSaving;
function client(){
  const calls=[];
  return {calls,auth:{getUser:()=>({data:{user:{id:w.userId}}})},
    from(table){
      assert.equal(table,'daka_savings');
      return {select(){return this;},eq(){return this;},data:[{id:target,space_id:w.spaceId}]};
    },
    rpc(name,body){calls.push({name,body});return {data:body.p_entry_id??target};}};
}
for(const [group,op,rpc,body] of [
  ['mutation',edit,'daka_update_personal_entry_v2',{p_space_id:w.spaceId,p_entry_id:entryId,
    p_title:values.title,p_category:'Hogar',p_amount:10000.01,p_day:values.day}],
  ['mutation',remove,'daka_delete_personal_entry_v2',{p_space_id:w.spaceId,p_entry_id:entryId}],
  ['saving',create,create.rpc,create.args],['saving',move,move.rpc,move.args],
  ['saving',args(move,{p_type:'withdrawal'}),move.rpc,{...move.args,p_type:'withdrawal'}]
]){
  test('14052 conserva UUID y argumentos al reintentar '+rpc+' '+(body.p_type||''),async()=>{
    const db=client(),raw=JSON.stringify(op);
    for(let i=0;i<2;i++)await sender(group)(db,w,recoverLocal(group,w,raw),()=>true);
    assert.deepEqual(db.calls,Array(2).fill({name:rpc,body:{...body,p_request_id:op.id}}));
  });
}
for(const [group,fixtures] of [
  ['mutation',{tipo:{...remove,kind:'other'},ausente:{...remove,kind:undefined},
    campo:{...remove,values},entrada:{...edit,entryId:'x'},fecha:change({day:'2026-02-29'}),
    titulo:change({title:''}),categoria:change({category:123}),subcentavos:change({amount:0.001}),
    importe:change({amount:'0.01'}),nido:{...edit,spaceId:uid()},usuario:{...remove,userId:uid()},
    identificador:{...edit,id:null},extra:change({extra:true})}],
  ['saving',{rpc:{...move,rpc:'desconocida'},anterior:{...move,rpc:'daka_savings_move'},
    argumentos:{...create,args:move.args},tipo:args(move,{p_type:'other'}),
    nido:args(create,{p_space_id:uid()}),propietario:{...move,userId:uid()},
    referencia:{...move,id:'x'},alcancia:args(move,{p_savings_id:'x'}),nota:args(move,{p_note:'x'.repeat(201)}),
    suplanta:args(move,{p_request_id:uid()}),meta:args(create,{p_goal:0}),icono:args(create,{p_icon:5}),
    nombre:args(create,{p_name:' '}),negativo:args(move,{p_amount:-1}),precision:args(move,{p_amount:1.001}),
    limite:args(move,{p_amount:1e12}),estructura:{...move,args:null}}]
]){
  for(const [label,op] of Object.entries(fixtures))test(group+' descarta '+label+' sin RPC',async()=>{
    const db=client();
    assert.throws(()=>recoverLocal(group,w,JSON.stringify(op)));
    await assert.rejects(sender(group)(db,w,op,()=>true));
    assert.equal(db.calls.length,0);
  });
}
test('no reinterpretar JSON ilegible, duplicado o con pérdida de precisión',()=>{
  for(const raw of ['','null','{','[]',JSON.stringify(edit).replace('"amount":10000.01','"amount":1,"amount":2'),
    JSON.stringify(edit).replace('10000.01','10000.01000000000001')])
    assert.throws(()=>recoverLocal('mutation',w,raw));
  assert.equal(recoverLocal('mutation',w,null),null);
});
test('alcancía de otro nido o no verificable sin escritura',async()=>{
  const db=client();
  for(const data of [[],null,[{id:target,space_id:uid()}],[{id:uid(),space_id:w.spaceId}]]){
    db.from=()=>({select(){return this;},eq(){return this;},data});
    await assert.rejects(writeSaving(db,w,move,()=>true));
  }
  assert.equal(db.calls.length,0);
});
test('sesión cambiada o referencia sustituida impide escritura',async()=>{
  const db=client();
  for(const [group,op] of [['mutation',remove],['saving',create]]){
    db.auth.getUser=()=>({data:{user:{id:w.userId}}});
    await assert.rejects(sender(group)(db,w,op,()=>false));
    db.auth.getUser=()=>({data:{user:{id:uid()}}});
    await assert.rejects(sender(group)(db,w,op,()=>true));
  }
  assert.equal(db.calls.length,0);
});
test('no aceptar confirmaciones inválidas',async()=>{
  const db=client();
  db.rpc=()=>({data:'ok'});
  await assert.rejects(writeSaving(db,w,move,()=>true));
  db.rpc=()=>({data:uid()});
  await assert.rejects(mutateEntry(db,w,remove,()=>true));
});
