// Estado de un servidor simulado exclusivamente para las pruebas aisladas.
const fixed=n=>String(n/100n)+'.'+String(n%100n).padStart(2,'0');
const units=value=>{
  if(typeof value!=='string' || !/^\d{1,14}\.\d{2}$/.test(value))throw Error('Se esperaba un decimal canónico');
  return BigInt(value.replace('.',''));
};
window.server = {calls:[],balance:7000000n,rows:[],mode:'ok',reads:[],user:'a'};
window.supabase={createClient:()=>({
  auth:{
    onAuthStateChange(cb){window.change=cb;cb('INITIAL_SESSION',{user:{id:server.user}});},
    getUser(){return {data:{user:{id:server.user}}};}
  },
  async rpc(name,a){
    if(name==='my_nest')return {data:[{space_id:'n',slot:server.user==='a'?1:2}]};
    if(name==='daka_wallet_balance')return {data:server.invalidBalance ?? fixed(server.balance)};
    if(name==='daka_view_wallet_balance')return {data:'30000'};
    if(name!=='daka_create_shared_expense_v2')throw Error('RPC inesperada');
    server.calls.push({...a});
    if(server.mode==='hold')await new Promise(r=>window.releasePair=r);
    const previous=server.rows.find(x=>x.id===a.p_request_id);
    if(previous)return {data:previous.id};
    const cents=units(a.p_amount), pct=10000n-units(a.p_payer_percentage);
    if(cents<=0n || pct<0n)throw Error('Solicitud inválida');
    if(cents>server.balance)return {error:{code:'P0001',message:'Saldo personal insuficiente'}};
    // numeric(16,2) × numeric(5,2) / 100, después round(...,2).
    // La división de PostgreSQL conserva cuatro decimales en el rango superior.
    const product=cents*pct;
    const debt=product>=101n*10n**16n
      ? ((product+50n)/100n+50n)/100n
      : (product+5000n)/10000n;
    server.balance-=cents;
    server.rows.push({id:a.p_request_id,space_id:'n',day:a.p_day,title:a.p_title,
      payer_id:server.user,debtor_id:server.user==='a'?'b':'a',amount:a.p_amount,
      payer_percentage:a.p_payer_percentage,debtor_percentage:fixed(pct),
      debtor_amount:fixed(debt)});
    if(server.mode==='lost')throw Error('Interrupción después de registrar');
    return {data:a.p_request_id};
  },
  from(table){
    server.reads.push(table);
    return {select(){return this;},eq(){return this;},neq(){return this;},in(){return this;},order(){return this;},
      then(resolve){resolve({data:table==='members'?[{user_id:server.user==='a'?'b':'a',slot:server.user==='a'?2:1}]:[]});},
      range(start,end){
        const rows=table==='daka_shared_expenses'?server.rows:[];
        return {data:rows.slice(start,end+1),count:rows.length};
      }};
  }
})};
