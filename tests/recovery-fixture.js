// Identidades sintéticas. Ningún dato sale del proceso de prueba.
window.fake={
  userId:crypto.randomUUID(),spaceId:crypto.randomUUID(),other:crypto.randomUUID(),
  entryId:crypto.randomUUID(),target:crypto.randomUUID(),calls:[],mode:'ok',
  op() {return {userId:this.userId,spaceId:this.spaceId,id:crypto.randomUUID()};},
  key(group){return 'daka-'+group+'-pending-'+this.userId;},
  move(){return {...this.op(),rpc:'daka_savings_move_v2',
    args:{p_savings_id:this.target,p_type:'deposit',p_amount:1.01,p_note:'Prueba'}};},
  remove(){return {...this.op(),entryId:this.entryId,kind:'delete'};}
};
window.supabase={createClient:()=>({
  auth:{onAuthStateChange(cb){cb('INITIAL_SESSION',{user:{id:fake.userId}});},
    async getUser(){
      if(fake.holdAuth)await new Promise(r=>fake.release=r);
      return {data:{user:{id:fake.userId}}};
    }},
  async rpc(name,args) {
    if(name==='my_nest')return {data:[{space_id:fake.spaceId,slot:1}]};
    if(['daka_wallet_balance','daka_view_wallet_balance'].includes(name))return {data:'70000.00'};
    fake.calls.push({name,args});
    if(fake.mode==='lost')throw Error('Sin respuesta');
    if(fake.mode==='hold')await new Promise(r=>fake.release=r);
    if(fake.mode==='reject')return {error:{code:'P0001',message:'Saldo personal insuficiente'}};
    if(fake.mode==='conflict')return {error:{code:'P0001',message:'Identificador reutilizado con datos diferentes'}};
    if(fake.mode==='unknown')return {error:{code:'P0001',message:'Sin clasificar'}};
    return {data:args.p_entry_id||fake.target};
  },
  from(name){
    const sets={members:[{user_id:fake.other,slot:2}],
      daka_savings:[{id:fake.target,space_id:fake.spaceId,name:'Reserva',balance:'100.00',goal_amount:null}],
      entries:[{id:fake.entryId,title:'Prueba',kind:'expense',category:'Hogar',amount:'1.01',day:'2026-12-31'}]};
    let rows=sets[name]||[];
    return {select(){return this;},order(){return this;},in(){return this;},neq(){return this;},
      eq(k,v){if(name==='daka_savings' && k!=='archived')rows=rows.filter(r=>r[k]===v);return this;},
      then(ok){ok({data:rows});},range(){return {data:rows,count:rows.length};}};
  }
})};
