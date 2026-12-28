import {readWallet,createIncome} from './finance.js?v=1343';
const $=id=>document.getElementById(id);
let db,version=0,session=null,wallet=null,busy=false,pending=null;
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
function formControls(){ $('income').hidden=!wallet||wallet.userId!==session?.user.id; $('fields').disabled=busy||!!pending; $('save').disabled=busy; $('save').textContent=pending?'Reintentar mismo ingreso':'Guardar ingreso'; $('logout').disabled=busy||!!pending; }
const clear=()=>{wallet=null;formControls();$('balance').textContent='—';$('hello').textContent='Nuestro nido';};
function controls(){ $('login').hidden=!!session;$('refresh').hidden=!session;$('logout').hidden=!session; }
async function refresh(){
 const ticket=++version;clear();controls();
 if(!session){$('status').textContent='Inicia sesión con tu cuenta habitual.';return;}
 $('status').textContent='Consultando saldo…';$('refresh').disabled=true;
 try{const result=await readWallet(db);if(ticket!==version||result.userId!==session?.user.id)return;
 wallet=result;
 if(!busy&&!pending){try{const saved=localStorage.getItem('daka-income-pending-'+result.userId);if(saved){const item=JSON.parse(saved);if(item.userId===result.userId&&item.spaceId===result.spaceId){pending=item;$('description').value=item.values.title;$('amount').value=item.values.amount;$('category').value=item.values.category;$('day').value=item.values.day;$('income-status').textContent='Hay un ingreso sin confirmar. Reintenta la misma operación.';}}}catch{}}
 formControls();
 $('hello').textContent=result.slot===1?'Hola, Dani 🐼':'Hola, Karo 🐻';
 $('balance').textContent=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2}).format(result.balance);
 $('status').textContent='Saldo actualizado correctamente.';
 }catch{if(ticket===version)$('status').textContent='No pudimos consultar tu saldo. Intenta actualizar.';}
 finally{if(ticket===version)$('refresh').disabled=false;}
}
async function init(){
 if(!window.supabase||!window.NIDO_CONFIG?.url||!window.NIDO_CONFIG?.key){$('status').textContent='Configuración o conexión no disponible.';return;}
 db=window.supabase.createClient(window.NIDO_CONFIG.url,window.NIDO_CONFIG.key);
 $('login').onclick=async()=>{try{const {error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});if(error)throw error;}catch{$('status').textContent='No se pudo iniciar sesión.';}};
 $('logout').onclick=async()=>{++version;clear();try{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;session=null;await refresh();}catch{$('status').textContent='No se pudo cerrar sesión. Intenta nuevamente.';}};
 $('refresh').onclick=()=>{if(!busy)refresh();};
 $('day').value=today();
 $('income').onsubmit=async e=>{
 e.preventDefault(); if(busy||!wallet||wallet.userId!==session?.user.id)return;
 const current=wallet;
 if(!pending){
 const values={title:$('description').value.trim(),amount:Number($('amount').value),category:$('category').value,day:$('day').value};
 if(!values.title||!Number.isFinite(values.amount)||values.amount<=0||!values.day){$('income-status').textContent='Revisa los datos del ingreso.';return;}
 if(!confirm('¿Registrar este ingreso REAL por $ '+values.amount.toLocaleString('es-CO')+' COP?'))return;
 pending={id:crypto.randomUUID(),values,userId:current.userId,spaceId:current.spaceId};
 try{localStorage.setItem('daka-income-pending-'+current.userId,JSON.stringify(pending));}catch{pending=null;$('income-status').textContent='No se pudo guardar la referencia de seguridad. No se envió el ingreso.';return;}
 }
 if(pending.userId!==current.userId||pending.spaceId!==current.spaceId)return;
 busy=true;formControls();$('income-status').textContent='Guardando ingreso…';
 try{await createIncome(db,current,pending.id,pending.values);localStorage.removeItem('daka-income-pending-'+current.userId);pending=null;if(session?.user.id===current.userId){$('income').reset();$('day').value=today();$('income-status').textContent='Ingreso guardado correctamente.';await refresh();}}
 catch{if(session?.user.id===current.userId)$('income-status').textContent='No se pudo confirmar el ingreso. Reintenta la misma operación; no crees otra.';}
 finally{busy=false;formControls();}
 };
 db.auth.onAuthStateChange((event,s)=>{if(session?.user.id!==s?.user.id){pending=null;$('income').reset();$('day').value=today();$('income-status').textContent='';}session=s;++version;clear();setTimeout(refresh,0);});
 window.addEventListener('focus',()=>{if(session&&!busy)refresh();});
}
init().catch(()=>{$('status').textContent='No se pudo iniciar la aplicación.';});
