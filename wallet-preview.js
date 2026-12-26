import {readWallet} from './finance.js';
const $=id=>document.getElementById(id);
let db,version=0,session=null;
const clear=()=>{$('balance').textContent='—';$('hello').textContent='Nuestro nido';};
function controls(){ $('login').hidden=!!session;$('refresh').hidden=!session;$('logout').hidden=!session; }
async function refresh(){
 const ticket=++version;clear();controls();
 if(!session){$('status').textContent='Inicia sesión con tu cuenta habitual.';return;}
 $('status').textContent='Consultando saldo…';$('refresh').disabled=true;
 try{const result=await readWallet(db);if(ticket!==version||result.userId!==session?.user.id)return;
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
 $('refresh').onclick=refresh;
 db.auth.onAuthStateChange((event,s)=>{session=s;++version;clear();setTimeout(refresh,0);});
 window.addEventListener('focus',()=>{if(session)refresh();});
}
init().catch(()=>{$('status').textContent='No se pudo iniciar la aplicación.';});
