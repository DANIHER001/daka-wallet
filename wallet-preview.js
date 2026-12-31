import {transferForm,available} from './transfer.mjs?v=14051';
import {sharedForm,scaled,numeric,bogotaDay} from './shared-entry.mjs?v=14051';
import {readSharedDebts, decimal} from './shared-debts.mjs?v=14051';
import {ReferenceConflict,LocalRejection,recoverLocal,readWallet,createEntry,readPersonalHistory,readPartner,mutateEntry,readSavings,readSavingMoves,writeSaving} from './finance.js?v=14053';
const $=id=>document.getElementById(id);
let db,version=0,session=null,wallet=null,busy=false,pending=null;
const today=bogotaDay;
// Mantener el tipo JSON anterior de B1/B2 solo si sobrevive la ida y vuelta.
function legacyAmount(input){
 try{
  const cents=scaled(input.value);
  const number=Number(numeric(cents));
  if(cents>99999999999900n || available(number)!==cents)throw Error();
  return number;
 }catch{
  input.setCustomValidity?.('Usa un valor positivo hasta 999999999999 sin miles y con máximo dos decimales.');
  input.reportValidity?.();
  input.setCustomValidity?.('');
  return NaN;
 }
}
function dates(){
 for(const id of ['day','expense-day','pair-day','edit-day']){
  const input=$(id);
  input.oninput=input.onchange=()=>{$(id+'-local').textContent=formatDay(input.value||'');};
  input.oninput();
 }
}
const ids=(kind)=>kind==='income'?{form:'income',fields:'fields',save:'save',title:'description',amount:'amount',category:'category',day:'day',status:'income-status',label:'ingreso'}:{form:'expense',fields:'expense-fields',save:'expense-save',title:'expense-description',amount:'expense-amount',category:'expense-category',day:'expense-day',status:'expense-status',label:'gasto'};
const kinds=['income','expense'];
const key=(kind,user)=>'daka-'+kind+'-pending-'+user;
let recoveryBlocked=false;
function financialLock(){return recoveryBlocked||pair.locked()||tx.locked();}
function formControls(){dates();tx.controls();pair.controls();syncMutation();syncSavings();for(const kind of kinds){const i=ids(kind);const own=pending?.kind===kind;$(i.form).hidden=!wallet||wallet.userId!==session?.user.id;$(i.fields).disabled=financialLock()||busy||!!pending||!!mutationPending||!!savingPending;$(i.save).disabled=financialLock()||busy||!!mutationPending||!!savingPending|| (!!pending&&!own);$(i.save).textContent=own?'Reintentar mismo '+i.label:'Guardar '+i.label;} $('logout').disabled=busy||!!pending||!!mutationPending||!!savingPending; $('refresh').disabled=busy;}
function resetForm(kind){const i=ids(kind);$(i.form).reset();$(i.day).value=today();dates();}
function restorePending(result){for(const kind of kinds){const raw=localStorage.getItem(key(kind,result.userId));if(!raw)continue;const item=JSON.parse(raw);if(item.userId!==result.userId||item.spaceId!==result.spaceId)continue;pending={...item,kind};const i=ids(kind);$(i.title).value=item.values.title;$(i.amount).value=String(item.values.amount).replace('.',',');$(i.category).value=item.values.category;$(i.day).value=item.values.day;$(i.status).textContent='Hay un movimiento sin confirmar. Reintenta la misma operación.';break;}}
let historyOffset=0, historyBusy=false;
function balanceLabel(raw){
 try {return '$'+decimal(available(raw));} catch {return 'Saldo sin precisión verificable';}
}
const money=n=>'$'+decimal(typeof n==='bigint'?n:available(n));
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
   const meta=document.createElement('small');meta.textContent=[formatDay(entry.day),entry.category].filter(Boolean).join(' · ');
   info.append(title,meta);const amount=document.createElement('span');amount.className=entry.kind==='income'?'positive':'negative';
   amount.textContent=(entry.kind==='income'?'+ ':'− ')+money(entry.amount);li.append(info,amount);const actions=document.createElement('div');actions.className='actions';for(const [label,fn] of [['Editar',()=>openEdit(entry)],['Eliminar',()=>removeEntry(entry)]]){const b=document.createElement('button');b.textContent=label;b.className='entry-action';b.disabled=financialLock()||busy||!!pending||!!mutationPending||!!savingPending||!!mutationPending||!!savingPending;b.onclick=fn;actions.append(b);}li.append(actions);$('history-list').append(li);
  }
  historyOffset+=result.rows.length;$('history-more').hidden=!result.more;$('history-more').textContent='Ver más movimientos';
  $('history-status').textContent=historyOffset?'':'Aún no tienes movimientos personales.';
 }catch{if(ticket===version){$('history-status').textContent='No pudimos consultar el historial. Intenta nuevamente.';$('history-more').hidden=false;$('history-more').textContent='Reintentar historial';}}
 finally{if(ticket===version){historyBusy=false;$('history-more').disabled=false;}}
}
const clear=()=>{clearShared();clearSavings();clearPartner();editing=null;$('edit-form').hidden=true;clearHistory();wallet=null;formControls();$('balance').textContent='—';$('hello').textContent='Nuestro nido';};
function controls(){ $('login').hidden=!!session;$('refresh').hidden=!session;$('logout').hidden=!session; }
async function refresh(){
 const ticket=++version;clear();controls();
 if(!session){$('status').textContent='Inicia sesión con tu cuenta habitual.';return;}
 $('status').textContent='Consultando saldo…';$('refresh').disabled=true;
 try{const result=await readWallet(db);if(ticket!==version||result.userId!==session?.user.id)return;
 try{available(result.rawBalance);}catch{
  $('balance').textContent='Saldo sin precisión verificable';
  $('status').textContent='No se pudo verificar tu saldo. Actualiza antes de operar.';
  return;
 }
 wallet=result;
 tx.restore(result);
 pair.restore(result);
 if(!busy){
   restoreLocal(result);
   if(!pending && !recoveryBlocked)restorePending(result);
 }
 formControls();
 $('hello').textContent=result.slot===1?'Hola, Dani 🐼':'Hola, Karo 🐻';
 $('balance').textContent=balanceLabel(result.rawBalance);

 await Promise.all([loadHistory(ticket),loadPartner(ticket),loadSavings(ticket)]);
 if(ticket===version)$('status').textContent=recoveryBlocked?warning:partner?'Saldo actualizado correctamente.':'Tu saldo se verificó. No se pudo verificar la billetera de tu pareja.';
 }catch{if(ticket===version)$('status').textContent='No pudimos consultar tu saldo. Intenta actualizar.';}
 finally{if(ticket===version)$('refresh').disabled=false;}
}
async function init(){
 if(!window.supabase||!window.NIDO_CONFIG?.url||!window.NIDO_CONFIG?.key){$('status').textContent='Configuración o conexión no disponible.';return;}
 db=window.supabase.createClient(window.NIDO_CONFIG.url,window.NIDO_CONFIG.key);
 $('login').onclick=async()=>{try{const {error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});if(error)throw error;}catch{$('status').textContent='No se pudo iniciar sesión.';}};
 $('logout').onclick=async()=>{++version;clear();try{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;session=null;await refresh();}catch{$('status').textContent='No se pudo cerrar sesión. Intenta nuevamente.';}};
 $('history-more').onclick=()=>loadHistory();$('partner-more').onclick=()=>loadPartnerHistory(version);$('edit-cancel').onclick=()=>{editing=null;formControls();};$('edit-form').onsubmit=submitEdit;$('mutation-retry').onclick=runMutation;
 $('refresh').onclick=()=>{if(!busy)refresh();};
 for(const kind of kinds){const i=ids(kind);resetForm(kind);$(i.form).onsubmit=async e=>{
 e.preventDefault();if(financialLock()||busy||mutationPending||savingPending||!wallet||wallet.userId!==session?.user.id)return;
 const current=wallet;
 if(!pending){
 const values={title:$(i.title).value.trim(),amount:legacyAmount($(i.amount)),category:$(i.category).value,day:$(i.day).value};
 if(!values.title||!Number.isFinite(values.amount)||values.amount<=0||!values.day){$(i.status).textContent='Revisa los datos del '+i.label+'.';return;}
 if(kind==='expense'&&available(values.amount)>available(current.rawBalance)){$(i.status).textContent='Saldo personal insuficiente. Actualiza el saldo si es necesario.';return;}
 if(!confirm('¿Registrar este '+i.label+' REAL por '+money(values.amount)+' COP?'))return;
 pending={id:crypto.randomUUID(),kind,values,userId:current.userId,spaceId:current.spaceId};
 try{localStorage.setItem(key(kind,current.userId),JSON.stringify(pending));}catch{pending=null;$(i.status).textContent='No se pudo guardar la referencia de seguridad. No se envió el movimiento.';return;}
 }
 if(pending.kind!==kind||pending.userId!==current.userId||pending.spaceId!==current.spaceId)return;
 const operation=pending;busy=true;formControls();$(i.status).textContent='Guardando '+i.label+'…';
 try{await createEntry(db,current,operation.id,operation.values,kind);localStorage.removeItem(key(kind,current.userId));if(pending===operation)pending=null;if(session?.user.id===current.userId){resetForm(kind);$(i.status).textContent=kind==='income'?'Ingreso guardado correctamente.':'Gasto guardado correctamente.';await refresh();}}
 catch(err){if(session?.user.id===current.userId){if(err?.code==='P0001'&&/saldo personal insuficiente/i.test(err.message||'')){try{localStorage.removeItem(key(kind,current.userId));if(pending===operation)pending=null;$(i.status).textContent='Operación rechazada: saldo personal insuficiente.';await refresh();}catch{$(i.status).textContent='Reintenta la misma operación.';}}else $(i.status).textContent='No se pudo confirmar el movimiento. Reintenta la misma operación; no crees otra.';}}
 finally{busy=false;formControls();}
 };}
 db.auth.onAuthStateChange((event,s)=>{if(session?.user.id!==s?.user.id){recoveryBlocked=false;tx.forget();pair.clearUser();pending=null;mutationPending=null;savingPending=null;editing=null;$('mutation-status').textContent='';$('savings-status').textContent='';for(const kind of kinds){resetForm(kind);$(ids(kind).status).textContent='';}}session=s;++version;clear();setTimeout(refresh,0);});
 window.addEventListener('storage',event=>{
   if (!wallet || (event.key!==null && !['mutation','saving'].some(g=>event.key===localKey(g,wallet)))) return;
   if (busy) { blockRecovery(); return; }
   restoreLocal(wallet);
   formControls();
 });
 window.addEventListener('focus',()=>{if(session&&!busy&&!editing)refresh();});
}

let partner=null,partnerOffset=0,partnerBusy=false,editing=null,mutationPending=null;
const formatDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)?d.split('-').reverse().join('/'):d;
function clearPartner(){partner=null;partnerOffset=0;partnerBusy=false;for(const id of ['partner-wallet','partner-history','partner-more'])$(id).hidden=true;$('partner-list').replaceChildren();$('partner-balance').textContent='—';$('partner-status').textContent='';}
async function loadPartner(ticket){const w=wallet;try{const result=await readPartner(db,w);if(ticket!==version||wallet!==w)return;available(result.rawBalance);partner=result;const name=result.slot===1?'Dani 🐼':'Karo 🐻';$('partner-name').textContent='Billetera de '+name;$('partner-heading').textContent='Movimientos de '+name;$('partner-balance').textContent=balanceLabel(result.rawBalance);$('partner-wallet').hidden=false;$('partner-history').hidden=false;await Promise.all([loadPartnerHistory(ticket),loadShared(ticket,w,result.user_id)]);}catch{if(ticket===version){$('partner-wallet').hidden=false;$('partner-name').textContent='Billetera de pareja no disponible';sharedError();}}}
async function loadPartnerHistory(ticket){if(!partner||!wallet||partnerBusy)return;const w=wallet,p=partner;partnerBusy=true;$('partner-more').disabled=true;try{const r=await readPersonalHistory(db,w,partnerOffset,20,p.user_id);if(ticket!==version||wallet!==w)return;for(const e of r.rows){const li=document.createElement('li');li.className='movement';const info=document.createElement('div'),t=document.createElement('strong'),m=document.createElement('small'),a=document.createElement('span');t.textContent=e.title;m.textContent=[formatDay(e.day),e.category].filter(Boolean).join(' · ');info.append(t,m);a.className=e.kind==='income'?'positive':'negative';a.textContent=(e.kind==='income'?'+ ':'− ')+money(e.amount);li.append(info,a);$('partner-list').append(li);}partnerOffset+=r.rows.length;$('partner-status').textContent=partnerOffset?'':'Sin movimientos personales.';$('partner-more').hidden=!r.more;}catch{if(ticket===version){$('partner-status').textContent='No se pudo consultar. Reintenta.';$('partner-more').hidden=false;}}finally{if(ticket===version){partnerBusy=false;$('partner-more').disabled=false;}}}
const localKey=(group,w)=>'daka-'+group+'-pending-'+w.userId;
const messageId=group=>group==='mutation'?'mutation-status':'savings-status';
const warning='No se pudo verificar una solicitud pendiente. Revisa el historial antes de operar. Conserva los datos del navegador.';
function blockRecovery() {
  recoveryBlocked=true;
  $('status').textContent=warning;
  formControls();
}
function restoreLocal(w) {
  try {
    const mutation=recoverLocal('mutation',w,localStorage.getItem(localKey('mutation',w)));
    const saving=recoverLocal('saving',w,localStorage.getItem(localKey('saving',w)));
    if ((mutationPending && JSON.stringify(mutationPending)!==JSON.stringify(mutation)) ||
        (savingPending && JSON.stringify(savingPending)!==JSON.stringify(saving))) {
      return blockRecovery();
    }
    const newMutation=mutation && !mutationPending;
    const newSaving=saving && !savingPending;
    mutationPending=mutation;
    savingPending=saving;
    recoveryBlocked=false;
    if (newMutation) $('mutation-status').textContent=mutation.kind==='delete'
      ? 'Eliminación pendiente de confirmar. Revisa tu historial antes de reintentar.'
      : 'Edición pendiente de confirmar. Revisa tu historial antes de reintentar.';
    if (newSaving) {
      const action=saving.rpc==='daka_create_savings_v2'?'Creación de alcancía':
        saving.args.p_type==='deposit'?'Aporte':'Retiro';
      $('savings-status').textContent=action+' pendiente de confirmar. Revisa tu historial antes de reintentar.';
    }
  } catch { blockRecovery(); }
}
function startMutation(kind,entryId,values) {
  const fields={kind,entryId};
  if (kind==='update') fields.values=values;
  return startLocal('mutation',fields);
}
function startSaving(rpc,args) {
  return startLocal('saving',{rpc,args});
}
function startLocal(group,fields) {
  const w=wallet;
  if (!w || session?.user.id!==w.userId || financialLock() || busy || pending || mutationPending || savingPending) return;
  const raw=JSON.stringify({...fields,id:crypto.randomUUID(),userId:w.userId,spaceId:w.spaceId});
  let op;
  try { op=recoverLocal(group,w,raw); }
  catch {
    $(messageId(group)).textContent='Revisa los datos. No se envió la operación.';
    formControls();
    return;
  }
  try {
    if (['mutation','saving'].some(g=>localStorage.getItem(localKey(g,w))!==null)) return blockRecovery();
    localStorage.setItem(localKey(group,w),raw);
  } catch { return blockRecovery(); }
  if (group==='mutation') { mutationPending=op; editing=null; }
  else savingPending=op;
  return runLocal(group);
}
function runMutation(){return runLocal('mutation');}
function runSaving(){return runLocal('saving');}
async function runLocal(group) {
  const mutation=group==='mutation',w=wallet,op=mutation?mutationPending:savingPending;
  if (!w || !op || busy || pending || financialLock() || (!mutation && mutationPending)) return;
  const status=$(messageId(group)),key=localKey(group,w),raw=JSON.stringify(op);
  const current=()=>wallet===w && session?.user.id===w.userId && op===(mutation?mutationPending:savingPending);
  const active=()=>{
    if (!current() || recoveryBlocked) return false;
    try { return localStorage.getItem(key)===raw; } catch { return false; }
  };
  if (!active()) return blockRecovery();
  busy=true;
  formControls();
  status.textContent='Procesando…';
  try {
    const send=mutation?mutateEntry:writeSaving;
    let rejected=false;
    try { await send(db,w,op,active); }
    catch(e) {
      if (!(e instanceof LocalRejection)) throw e;
      rejected=true;
    }
    if (!current()) return;
    if (!active()) {
      status.textContent='La referencia cambió. Revisa el historial antes de continuar.';
      return blockRecovery();
    }
    localStorage.removeItem(key);
    if (mutation) mutationPending=null;
    else savingPending=null;
    if (!rejected && !mutation) $('savings-create').reset();
    status.textContent=rejected?'Operación rechazada. Revisa los datos y el saldo.':
      mutation?'Movimiento actualizado correctamente.':'Operación confirmada.';
    await refresh();
  } catch (error) {
    if (current()) {
      if (error instanceof ReferenceConflict) {
        status.textContent='La solicitud requiere conciliación. Revisa el historial.';
        return blockRecovery();
      }
      if (!active()) blockRecovery();
      status.textContent='No se confirmó la operación. Revisa el historial y reintenta solo la misma solicitud.';
    }
  } finally {
    busy=false;
    if (wallet && session?.user.id===wallet.userId && !recoveryBlocked) restoreLocal(wallet);
    formControls();
  }
}
function syncMutation(){const blocked=financialLock()||busy||!!pending||!!mutationPending||!!savingPending;document.querySelectorAll('.entry-action').forEach(b=>b.disabled=blocked);$('mutation').hidden=!wallet||(!editing&&!mutationPending&&!$('mutation-status').textContent);$('edit-form').hidden=!wallet||!editing||!!mutationPending||!!savingPending;$('mutation-retry').hidden=!wallet||!mutationPending;$('mutation-retry').disabled=busy||financialLock()||!!pending;}
function openEdit(e){if(financialLock()||busy||pending||mutationPending||!wallet)return;editing=e;$('edit-title').value=e.title;$('edit-amount').value=String(e.amount).replace('.',',');$('edit-category').value=e.category||'';$('edit-day').value=e.day;$('mutation-status').textContent='';formControls();$('edit-title').focus();}
function submitEdit(e){e.preventDefault();if(financialLock()||!editing||!wallet||busy||pending||mutationPending)return;const values={title:$('edit-title').value.trim(),amount:legacyAmount($('edit-amount')),category:$('edit-category').value.trim(),day:$('edit-day').value};if(!values.title||!Number.isFinite(values.amount)||values.amount<=0||!values.day)return;if(confirm('¿Guardar cambios en este movimiento real?'))startMutation('update',editing.id,values);}
function removeEntry(e){if(financialLock()||busy||pending||mutationPending||!wallet)return;if(confirm('¿Eliminar este movimiento real: '+e.title+'?'))startMutation('delete',e.id);}
let savingPending=null;
function syncSavings(){const blocked=financialLock()||busy||!!pending||!!mutationPending||!!savingPending; $('savings-fields').disabled=blocked;$('saving-create-button').disabled=blocked;document.querySelectorAll('.saving-action').forEach(b=>b.disabled=blocked);$('savings-retry').hidden=!savingPending||!wallet;$('savings-retry').disabled=financialLock()||busy||!!pending||!!mutationPending;}
function clearSavings(){$('savings').hidden=true;$('savings-list').replaceChildren();$('savings-total').textContent='—';}
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
async function loadSavings(ticket){const w=wallet;$('savings').hidden=false;try{const rows=await readSavings(db,w);if(ticket!==version||wallet!==w)return;$('savings-total').textContent=money(rows.reduce((n,r)=>n+available(r.balance),0n));const list=$('savings-list');list.replaceChildren();if(!rows.length)list.append(el('p','Aún no hay alcancías.'));for(const r of rows){const card=el('div',undefined,'saving-card');card.append(el('h3',(r.icon||'🐷')+' '+r.name),el('small',r.description),el('strong',money(r.balance)));if(r.goal_amount!==null){const goal=available(r.goal_amount);
const tenths=(available(r.balance)*1000n+goal/2n)/goal;
const pct=String(tenths/10n)+','+String(tenths%10n);card.append(el('small','Meta '+money(r.goal_amount)+' · '+pct+'%'));const progress=el('progress');progress.max=100;progress.value=Number(tenths>1000n?1000n:tenths)/10;card.append(progress);}const form=el('form');const amount=el('input');amount.inputMode='decimal';amount.maxLength=15;amount.required=true;amount.placeholder='Valor COP';const note=el('input');note.placeholder='Nota opcional';note.maxLength=200;const valueLabel=el('label','Valor del movimiento (COP)');
valueLabel.htmlFor=amount.id='saving-amount-'+r.id;
const noteLabel=el('label','Nota opcional');
noteLabel.htmlFor=note.id='saving-note-'+r.id;
form.append(valueLabel,amount,noteLabel,note);for(const [type,label] of [['deposit','Aportar'],['withdrawal','Retirar']]){const b=el('button',label,'saving-action');b.type='button';b.onclick=()=>{if(!form.reportValidity())return;const n=legacyAmount(amount);if(!Number.isFinite(n)||n<=0)return;if(confirm(label+' '+money(n)+' '+(type==='deposit'?'desde':'hacia')+' tu billetera?'))startSaving('daka_savings_move_v2',{p_savings_id:r.id,p_type:type,p_amount:n,p_note:note.value.trim()});};form.append(b);}form.onsubmit=e=>e.preventDefault();card.append(form);const history=el('div');const more=el('button','Ver historial de ahorro');let offset=0;more.onclick=async()=>{more.disabled=true;try{const moves=await readSavingMoves(db,r.id,offset);if(ticket!==version||wallet!==w)return;for(const m of moves){const who=m.user_id===w.userId?'Tú':partner?.user_id===m.user_id?(partner.slot===1?'Dani':'Karo'):'Integrante';history.append(el('p',who+' · '+(m.movement_type==='deposit'?'Aporte +':'Retiro −')+money(m.amount)+' · '+new Date(m.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})+(m.note?' · '+m.note:'')));}offset+=moves.length;if(moves.length<20){more.hidden=true;if(!offset)history.append(el('p','Sin movimientos de ahorro.'));}else more.textContent='Ver más';}catch{more.textContent='Reintentar historial';}finally{more.disabled=false;}};card.append(more,history);list.append(card);}syncSavings();}catch{if(ticket===version)$('savings-status').textContent='No se pudieron consultar las alcancías. Actualiza.';}}
$('savings-retry').onclick=runSaving;
$('savings-create').onsubmit=e=>{e.preventDefault();if(!wallet)return;const name=$('saving-name').value.trim(),raw=$('saving-goal').value,goal=raw===''?null:legacyAmount($('saving-goal'));if(!name||(goal!==null&&(!Number.isFinite(goal)||goal<=0)))return;if(confirm('¿Crear alcancía compartida '+name+'?'))startSaving('daka_create_savings_v2',{p_space_id:wallet.spaceId,p_name:name,p_goal:goal,p_description:$('saving-description').value.trim(),p_icon:'🐷'});};
const linked={
  getWallet:()=>wallet && session?.user.id===wallet.userId ? wallet : null,
  getDb:()=>db,
  blocked:()=>recoveryBlocked || busy || !!pending || !!savingPending || !!mutationPending || !!editing,
  setBusy:value=>{busy=value;},
  refresh, sync:formControls
};
const tx=transferForm({...linked,blocked:()=>linked.blocked() || pair.locked()});
const pair=sharedForm({...linked,blocked:()=>linked.blocked() || tx.locked()});
init().catch(()=>{$('status').textContent='No se pudo iniciar la aplicación.';});

function clearShared() {
  tx.clear();
  $('shared').hidden = true;
  $('shared-status').textContent = '';
  $('shared-list').replaceChildren();
  $('shared-totals').replaceChildren();
  $('shared-more').hidden = true;
  $('shared-more').onclick = null;
}

function sharedError() {
  clearShared();
  $('shared').hidden = false;
  $('shared-status').textContent = 'No se pudo verificar la deuda completa. Usa Actualizar saldo para volver a consultar.';
}

async function loadShared(ticket, w, other) {
  $('shared').hidden = false;
  $('shared-status').textContent = 'Consultando gastos y abonos…';
  const current = () => ticket === version && w === wallet && session?.user.id === w.userId;
  const cop = n => '$' + decimal(n);
  try {
    const ledger = await readSharedDebts(db, w, other);
    const {rows, payable, receivable} = ledger;
    if (!current()) return;
    tx.show(w,other,ledger);
    $('shared-status').textContent = rows.length ? 'Valores en COP · Las deudas no cambian tu saldo disponible.' : 'Todavía no hay gastos compartidos.';
    if (!rows.length) return;
    for (const [name, value] of [['Debes',payable],['Te deben',receivable]]) {
      const summary = el('div');
      summary.append(el('small',name),el('strong',cop(value)));
      $('shared-totals').append(summary);
    }
    const partnerName = w.slot === 1 ? 'Karo' : 'Dani';
    let offset = 0;
    function more() {
      if (!current()) return;
      for (const row of rows.slice(offset, offset + 10)) {
        const card = el('li',undefined,'debt-card');
        const payer = row.owedByMe ? partnerName + ' pagó' : 'Pagaste';
        const label = row.owedByMe ? 'Debes' : 'Te deben';
        card.append(el('strong','Gasto '+row.position+' · '+row.title),
          el('small',formatDay(row.day) + ' · ' + payer + ' ' + cop(row.total)),
          el('small','Tu parte ' + decimal(row.owedByMe ? row.debtorPct : row.payerPct) +
            ' % · ' + partnerName + ' ' + decimal(row.owedByMe ? row.payerPct : row.debtorPct) + ' %'),
          el('small','Deuda inicial ' + cop(row.debt) + ' · Abonos ' + cop(row.paid)),
          el('strong',row.remaining ? label + ' ' + cop(row.remaining) : 'Sin deuda pendiente',
            row.remaining && row.owedByMe ? 'negative' : 'positive'));
        $('shared-list').append(card);
      }
      offset += 10;
      $('shared-more').hidden = offset >= rows.length;
    }
    $('shared-more').onclick = more;
    more();
  } catch {
    if (current()) sharedError();
  }
}
