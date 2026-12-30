// Estado de un servidor simulado exclusivamente para las pruebas aisladas.
window.server = {calls:[],balance:70000,rows:[],mode:'ok',reads:[],user:'a'};
window.supabase={createClient:()=>({
  auth:{
    onAuthStateChange(cb){window.change=cb;cb('INITIAL_SESSION',{user:{id:server.user}});},
    getUser(){return {data:{user:{id:server.user}}};}
  },
  async rpc(name,a){
    if(name==='my_nest')return {data:[{space_id:'n',slot:server.user==='a'?1:2}]};
    if(name==='daka_wallet_balance')return {data:String(server.balance)};
    if(name==='daka_view_wallet_balance')return {data:'30000'};
    if(name!=='daka_create_shared_expense_v2')throw Error('RPC inesperada');
    server.calls.push({...a});
    if(server.mode==='hold')await new Promise(r=>window.releasePair=r);
    const previous=server.rows.find(x=>x.id===a.p_request_id);
    if(previous)return {data:previous.id};
    if(Number(a.p_amount)>server.balance)return {error:{code:'P0001',message:'Saldo personal insuficiente'}};
    const pct=100-Number(a.p_payer_percentage);
    const cents=BigInt(a.p_amount.replace('.',''));
    const debt=(cents*BigInt(Math.round(pct*100))+5000n)/10000n;
    server.balance-=Number(a.p_amount);
    server.rows.push({id:a.p_request_id,space_id:'n',day:a.p_day,title:a.p_title,
      payer_id:server.user,debtor_id:server.user==='a'?'b':'a',amount:a.p_amount,
      payer_percentage:a.p_payer_percentage,debtor_percentage:pct.toFixed(2),
      debtor_amount:String(debt/100n)+'.'+String(debt%100n).padStart(2,'0')});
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
