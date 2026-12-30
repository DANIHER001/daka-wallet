import {readWallet,createEntry,readPersonalHistory} from './finance.js?v=1364';
const $=id=>document.getElementById(id);
let db,version=0,session=null,wallet=null,busy=false,pending=null;
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const ids=(kind)=>kind==='income'?{form:'income',fields:'fields',save:'save',title:'description',amount:'amount',category:'category',day:'day',status:'income-status',label:'ingreso'}:{form:'expense',fields:'expense-fields',save:'expense-save',title:'expense-description',amount:'expense-amount',category:'expense-category',day:'expense-day',status:'expense-status',label:'gasto'};
const kinds=['income','expense'];
const key=(kind,user)=>'daka-'+kind+'-pending-'+user;
function formControls(){for(const kind of kinds){const i=ids(kind);const own=pending?.kind===kind;$(i.form).hidden=!wallet||wallet.userId!==session?.user.id;$(i.fields).disabled=busy||!!pending;$(i.save).disabled=busy|| (!!pending&&!own);$(i.save).textContent=own?'Reintentar mismo '+i.label:'Guardar '+i.label;} $('logout').disabled=busy||!!pending; $('refresh').disabled=busy;}
function resetForm(kind){const i=ids(kind);$(i.form).reset();$(i.day).value=today();}
function restorePending(result){for(const kind of kinds){const raw=localStorage.getItem(key(kind,result.userId));if(!raw)continue;const item=JSON.parse(raw);if(item.userId!==result.userId||item.spaceId!==result.spaceId)continue;pending={...item,kind};const i=ids(kind);$(i.title).value=item.values.title;$(i.amount).value=item.values.amount;$(i.category).value=item.values.category;$(i.day).value=item.values.day;$(i.status).textContent='Hay un movimiento sin confirmar. Reintenta la misma operación.';break;}}
let historyOffset=0, historyBusy=false;
const money=n=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2}).format(n);
function clearHistory(){historyOffset=0;historyBusy=false;$('history').hidden=true;$('history-list').replaceChildren();$('history-status').textContent='';$('history-more').hidden=true;}
async function loadHistory(ticket=version){
 if(historyBusy||!wallet)return;
 const current=wallet;historyBusy=true;$('history').hidden=false;$('history-more').disabled=true;
 $('history-status').textContent='Consultando movimientos…';
 try{
  const result=await readPersonalHistory(db,current,historyOffset);
  if(ticket!==version||wallet!==current||session?.user.id!==current.userId)return;
  for(const entry of result.rows){
   const li=document.createElement('li');li.className='movement';
   const info=document.createElement('div');const title=document.createElement('strong');title.textContent=entry.title;
   const meta=document.createElement('small');meta.textContent=[entry.day,entry.category].filter(Boolean).join(' · ');
   info.append(title,meta);const amount=document.createElement('span');amount.className=entry.kind==='income'?'positive':'negative';
   amount.textContent=(entry.kind==='income'?'+ ':'− ')+money(Number(entry.amount));li.append(info,amount);$('history-list').append(li);
  }
  historyOffset+=result.rows.length;$('history-more').hidden=!result.more;$('history-more').textContent='Ver más movimientos';
  $('history-status').textContent=historyOffset?'':'Aún no tienes movimientos personales.';
 }catch{if(ticket===version){$('history-status').textContent='No pudimos consultar el historial. Intenta nuevamente.';$('history-more').hidden=false;$('history-more').textContent='Reintentar historial';}}
 finally{if(ticket===version){historyBusy=false;$('history-more').disabled=false;}}
}
const clear=()=>{clearHistory();wallet=null;formControls();$('balance').textContent='—';$('hello').textContent='Nuestro nido';};
function controls(){ $('login').hidden=!!session;$('refresh').hidden=!session;$('logout').hidden=!session; }
async function refresh(){
 const ticket=++version;clear();controls();
 if(!session){$('status').textContent='Inicia sesión con tu cuenta habitual.';return;}
 $('status').textContent='Consultando saldo…';$('refresh').disabled=true;
 try{const result=await readWallet(db);if(ticket!==version||result.userId!==session?.user.id)return;
 wallet=result;
 if(!busy&&!pending)restorePending(result);
 formControls();
 $('hello').textContent=result.slot===1?'Hola, Dani 🐼':'Hola, Karo 🐻';
 $('balance').textContent=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2}).format(result.balance);
 $('status').textContent='Saldo actualizado correctamente.';
 await loadHistory(ticket);
 }catch{if(ticket===version)$('status').textContent='No pudimos consultar tu saldo. Intenta actualizar.';}
 finally{if(ticket===version)$('refresh').disabled=false;}
}
async function init(){
 if(!window.supabase||!window.NIDO_CONFIG?.url||!window.NIDO_CONFIG?.key){$('status').textContent='Configuración o conexión no disponible.';return;}
 db=window.supabase.createClient(window.NIDO_CONFIG.url,window.NIDO_CONFIG.key);
 $('login').onclick=async()=>{try{const {error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});if(error)throw error;}catch{$('status').textContent='No se pudo iniciar sesión.';}};
 $('logout').onclick=async()=>{++version;clear();try{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;session=null;await refresh();}catch{$('status').textContent='No se pudo cerrar sesión. Intenta nuevamente.';}};
 $('history-more').onclick=()=>loadHistory();
 $('refresh').onclick=()=>{if(!busy)refresh();};
 for(const kind of kinds){const i=ids(kind);resetForm(kind);$(i.form).onsubmit=async e=>{
 e.preventDefault();if(busy||!wallet||wallet.userId!==session?.user.id)return;
 const current=wallet;
 if(!pending){
 const values={title:$(i.title).value.trim(),amount:Number($(i.amount).value),category:$(i.category).value,day:$(i.day).value};
 if(!values.title||!Number.isFinite(values.amount)||values.amount<=0||!values.day){$(i.status).textContent='Revisa los datos del '+i.label+'.';return;}
 if(kind==='expense'&&values.amount>current.balance){$(i.status).textContent='Saldo personal insuficiente. Actualiza el saldo si es necesario.';return;}
 if(!confirm('¿Registrar este '+i.label+' REAL por $ '+values.amount.toLocaleString('es-CO')+' COP?'))return;
 pending={id:crypto.randomUUID(),kind,values,userId:current.userId,spaceId:current.spaceId};
 try{localStorage.setItem(key(kind,current.userId),JSON.stringify(pending));}catch{pending=null;$(i.status).textContent='No se pudo guardar la referencia de seguridad. No se envió el movimiento.';return;}
 }
 if(pending.kind!==kind||pending.userId!==current.userId||pending.spaceId!==current.spaceId)return;
 const operation=pending;busy=true;formControls();$(i.status).textContent='Guardando '+i.label+'…';
 try{await createEntry(db,current,operation.id,operation.values,kind);localStorage.removeItem(key(kind,current.userId));if(pending===operation)pending=null;if(session?.user.id===current.userId){resetForm(kind);$(i.status).textContent=kind==='income'?'Ingreso guardado correctamente.':'Gasto guardado correctamente.';await refresh();}}
 catch(err){if(session?.user.id===current.userId){if(err?.code==='P0001'&&/saldo personal insuficiente/i.test(err.message||'')){try{localStorage.removeItem(key(kind,current.userId));if(pending===operation)pending=null;$(i.status).textContent='Operación rechazada: saldo personal insuficiente.';await refresh();}catch{$(i.status).textContent='Reintenta la misma operación.';}}else $(i.status).textContent='No se pudo confirmar el movimiento. Reintenta la misma operación; no crees otra.';}}
 finally{busy=false;formControls();}
 };}
 db.auth.onAuthStateChange((event,s)=>{if(session?.user.id!==s?.user.id){pending=null;for(const kind of kinds){resetForm(kind);$(ids(kind).status).textContent='';}}session=s;++version;clear();setTimeout(refresh,0);});
 window.addEventListener('focus',()=>{if(session&&!busy)refresh();});
}
init().catch(()=>{$('status').textContent='No se pudo iniciar la aplicación.';});
