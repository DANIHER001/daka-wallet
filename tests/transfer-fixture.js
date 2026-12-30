// Nido aislado después de un gasto común de 40.000 al 50 % y ahorro de 50.000.
window.sim={
  user:'b', balances:{a:3000000n,b:3000000n}, savings:5000000n, calls:[], rows:[],
  mode:'ok', receipts:new Map(), day:'2026-12-30',
  change(id){this.user=id;this.notify(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null);},
  money(n){return String(n/100n)+'.'+String(n%100n).padStart(2,'0');},
  wealth(){return this.balances.a+this.balances.b+this.savings;},
  async rpc(name,args) {
    const me=this.user;
    if (name==='my_nest') return {data:[{space_id:'nest',slot:me==='a'?1:2}]};
    if (name==='daka_wallet_balance' || name==='daka_view_wallet_balance')
      return {data:this.money(this.balances[args.p_user_id])};
    if (name!=='daka_transfer_v2') throw Error('Operación fuera de alcance');
    this.calls.push({...args});
    if (this.mode==='hold') await new Promise(r=>this.release=r);
    const {p_space_id:space,p_receiver_id:other,p_request_id:id,p_amount:amount,p_shared_expense_id:expense,p_note:note}=args;
    const rejected=message=>({error:{code:'P0001',message}});
    const key=me+id;
    if (this.receipts.has(key)) {
      if (this.receipts.get(key)!==JSON.stringify(args)) throw Error('Solicitud modificada');
      return {data:id};
    }
    if (other!==(me==='a'?'b':'a') || space!=='nest')return rejected('Destinatario no valido');
    const n=BigInt(amount.replace('.',''));
    if (expense!==null) {
      if (expense!=='bill' || me!=='b')return rejected('Deuda no disponible');
      const paid=this.rows.filter(t=>t.transfer_type==='settlement').reduce((s,t)=>s+BigInt(t.amount.replace('.','')),0n);
      if (n>2000000n-paid || this.mode==='over') return rejected('El abono supera la deuda pendiente');
    }
    if (n>this.balances[me] || this.mode==='low') return rejected('Saldo personal insuficiente');
    this.balances[me]-=n;
    this.balances[other]+=n;
    this.receipts.set(key,JSON.stringify(args));
    this.rows.push({id,amount,note,sender_id:me,receiver_id:other,space_id:space,day:this.day,
      created_at:new Date(Date.UTC(2026,11,30,12,0,this.rows.length)).toISOString(),
      transfer_type:expense===null?'internal':'settlement',shared_expense_id:expense});
    if (this.mode==='lost') {this.mode='ok';throw Error('Sin respuesta después del registro');}
    return {data:id};
  }
};
window.supabase={createClient:()=>({
  auth:{getUser:()=>({data:{user:{id:sim.user}}}),onAuthStateChange(fn){sim.notify=fn;sim.change(sim.user);}},
  rpc:(...args)=>sim.rpc(...args),
  from(table){
    const other=sim.user==='a'?'b':'a';
    const sets={
      members:[{user_id:other,slot:other==='a'?1:2}],entries:[],
      daka_savings:sim.savingRows??[{id:'saving',name:'Ahorro de prueba',balance:sim.money(sim.savings),goal_amount:null}],
      daka_transfers:sim.rows,
      daka_shared_expenses:[{id:'bill',title:'Mercado',payer_id:'a',debtor_id:'b',amount:'40000.00',
        payer_percentage:'50.00',debtor_percentage:'50.00',debtor_amount:'20000.00',space_id:'nest',day:sim.day}]
    };
    let rows=sets[table];
    return {select(){return this;},neq(){return this;},order(){return this;},in(){return this;},
      eq(k,v){if (table==='daka_transfers')rows=rows.filter(r=>r[k]===v);return this;},
      then(resolve){resolve({data:rows});},
      range(start,end){return {count:rows.length,data:rows.slice(start,Math.min(end+1,start+3))};}
    };
  }
})};
