window.scenario='normal';
window.supabase={createClient:()=>({
  auth:{
    onAuthStateChange(cb){window.change=cb;cb('INITIAL_SESSION',{user:{id:'a'}})},
    getUser(){return {data:{user:{id:'a'}}}}
  },
  rpc(name){
    if(name==='my_nest')return {data:[{space_id:'n',slot:1}]};
    if(['daka_wallet_balance','daka_view_wallet_balance'].includes(name))return {data:'12345'};
    window.writes++;throw Error('RPC inesperada');
  },
  from(name){
    const filters={};
    return {
      select(){return this},eq(k,v){filters[k]=v;return this},neq(){return this},
      in(){return this},order(){return this},
      then(resolve){resolve({data:name==='members'?[{slot:2,user_id:'b'}]:[]})},
      async range(start,end){
        let rows=[];
        if(name==='daka_shared_expenses' && scenario!=='empty'){
          rows=Array.from({length:11},(_,i)=>({
            id:'e'+i,space_id:'n',day:'2026-12-20',title:i===9?'Cena en el malecón':i===8?'<img src=x>':'Mercado',
            payer_id:i===9?'a':'b',debtor_id:i===9?'b':'a',amount:'40000',payer_percentage:'50',debtor_percentage:'50',
            debtor_amount:scenario==='null'?null:'20000'}));
        }
        if(name==='daka_shared_expenses' && ['rounded','wrong'].includes(scenario)){
          Object.assign(rows[9],{amount:'40000.01',debtor_amount:scenario==='rounded'?'20000.01':'20000.00'});
        }
        if(name==='daka_transfers' && scenario!=='empty'){
          if(scenario==='wait')await new Promise(resolve=>window.release=resolve);
          if(scenario==='error')return {error:{message:'error'}};
          rows=[{id:'p',space_id:'n',sender_id:'b',receiver_id:'a',shared_expense_id:'e9',amount:'10000',transfer_type:'settlement'}];
        }
        return {count:rows.length,data:rows.slice(start,end+1)};
      }
    };
  }
})};
