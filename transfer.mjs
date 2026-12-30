import {scaled,numeric} from './shared-entry.mjs?v=14051';
import {hundredths,decimal} from './shared-debts.mjs?v=14051';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const key = w => 'daka-transfer-v2:'+w.userId+':'+w.spaceId;
const pairKey = w => 'daka-shared-v2:'+w.userId+':'+w.spaceId;
const unknown = 'Sin confirmación. Consulta el historial y reintenta solo esta misma solicitud.';
const cop = cents => '$'+decimal(cents);
const check = (ok,message='Revisa la operación pendiente.') => { if (!ok) throw Error(message); };

export function available(raw) {
  // Los números recibidos por JSON con más de 15 cifras significativas
  // pueden haber perdido centavos. No autorizar desde un saldo ambiguo.
  check(typeof raw==='string' || (typeof raw==='number' && raw<1e13),
    'No se pudo verificar la precisión del saldo.');
  return hundredths(String(raw));
}

function verifyPeople(w,other) {
  check(w.userId && w.spaceId && other && other!==w.userId,'Destinatario no disponible.');
}

export function prepare(w,other,rows,{kind,expense,amount,note},id=crypto.randomUUID()) {
  verifyPeople(w,other);
  check(uuid.test(id) && typeof note==='string');
  check(kind==='free' || kind==='debt','Elige el tipo de envío.');
  const cents=scaled(amount);
  if (kind==='debt') {
    const item=rows.find(r=>r.id===expense);
    check(item && item.space_id===w.spaceId && item.debtor_id===w.userId &&
      item.payer_id===other && item.remaining>0n,'Elige una deuda tuya pendiente.');
    check(cents<=item.remaining,'El abono supera la deuda pendiente.');
  } else check(expense===null,'Una transferencia libre no puede estar vinculada a un gasto.');
  check(cents<=available(w.rawBalance),'Saldo insuficiente. Actualiza el saldo antes de continuar.');
  return {user:w.userId,args:{p_space_id:w.spaceId,p_request_id:id,p_receiver_id:other,
    p_amount:numeric(cents),p_shared_expense_id:expense,p_note:note.trim()}};
}

// La deuda puede estar liquidada después de una respuesta perdida.
// Un reintento conserva el UUID aunque ya no haya saldo o deuda.
export function recoverTransfer(store,w) {
  const raw=store.getItem(key(w));
  if (raw===null) return null;
  const {user,args:a}=JSON.parse(raw);
  verifyPeople(w,a.p_receiver_id);
  check(user===w.userId && a.p_space_id===w.spaceId && uuid.test(a.p_request_id));
  check(a.p_shared_expense_id===null || (typeof a.p_shared_expense_id==='string' && a.p_shared_expense_id.length));
  const op={user,args:{p_space_id:w.spaceId,p_request_id:a.p_request_id,p_receiver_id:a.p_receiver_id,
    p_amount:numeric(scaled(a.p_amount)),p_shared_expense_id:a.p_shared_expense_id,p_note:a.p_note.trim()}};
  check(raw===JSON.stringify(op));
  return op;
}

export async function sendTransfer(db,w,other,op,active,timeout=25000) {
  verifyPeople(w,other);
  const a=op.args;
  check(op.user===w.userId && a.p_space_id===w.spaceId && a.p_receiver_id===other);
  let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(unknown)),timeout);});
  try {
    const auth=await Promise.race([db.auth.getUser(),deadline]);
    check(!auth.error && auth.data?.user?.id===w.userId && active());
    const result=await Promise.race([db.rpc('daka_transfer_v2',{...a}),deadline]);
    if (result.error) {
      const {code,message}=result.error;
      if (code==='P0001' && ['Saldo personal insuficiente','El abono supera la deuda pendiente',
          'Deuda no disponible','Destinatario no valido','Monto no valido'].includes(message))
        return {rejected:message};
      throw Error(unknown);
    }
    check(typeof result.data==='string' && uuid.test(result.data));
    return {id:result.data};
  } finally { clearTimeout(timer); }
}

export function transferForm({getWallet,getDb,blocked,setBusy,refresh,sync}) {
  const f=n=>document.getElementById('tx-'+n);
  const say=text=>{f('status').textContent=text;};
  const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
  const date=day=>(day||'').split('-').reverse().join('/');
  let owner,ledger,other,pending,invalid=false,sending=false;
  const debt=()=>ledger?.rows.find(r=>r.id===f('expense').value && r.owedByMe);
  const isDebt=()=>f('kind').value==='debt';
  const recipient=w=>w.slot===1?'Karo':'Dani';

  function reset() {
    f('form').reset();
    f('kind').value='';
    f('amount').value=f('note').value=f('expense').value='';
    say('');
  }
  function clear() {
    ledger=other=null;
    f('box').hidden=true;
    f('list').replaceChildren();
    f('more').onclick=null;
    f('expense').replaceChildren();
    f('receiver').textContent=f('help').textContent=f('detail').textContent='';
  }
  function forget() {
    owner=pending=null;
    invalid=false;
    reset();
    clear();
  }
  function restore(w) {
    if (owner!==key(w)) {forget();owner=key(w);}
    const prior=pending;
    pending=null;
    invalid=false;
    try { pending=recoverTransfer(localStorage,w); }
    catch {invalid=true;say('Referencia inválida. Conserva el almacenamiento y verifica el historial.');return;}
    if (pending) {
      const a=pending.args;
      f('kind').value=a.p_shared_expense_id===null?'free':'debt';
      f('amount').value=a.p_amount.replace('.',',');
      f('note').value=a.p_note;
      f('expense').value=a.p_shared_expense_id||'';
      say(unknown);
    } else if (prior) reset();
  }
  function controls() {
    const w=getWallet();
    if (!w || !ledger) return;
    const waiting=blocked() || sending || invalid;
    const item=debt();
    const owed=isDebt();
    f('fields').disabled=waiting || !!pending;
    f('choice').hidden=!owed;
    f('expense').disabled=!owed;
    f('full').disabled=!item?.remaining;
    f('detail').hidden=!owed || !item;
    f('detail').textContent=owed && item ?
      item.title+' · '+date(item.day)+' · Total '+cop(item.total)+' · ID '+item.id : '';
    f('help').textContent=owed ? (item?'Pendiente · '+cop(item.remaining):'Elige el gasto que quieres pagar.') :
      f('kind').value==='free'?'Este envío no reduce ninguna deuda.':'Selecciona un abono o una transferencia libre.';
    f('save').hidden=!!pending || invalid;
    f('save').disabled=waiting || !f('kind').value || (owed && !item?.remaining);
    f('save').textContent=owed?'Confirmar abono':'Confirmar transferencia';
    f('retry').hidden=!pending || invalid;
    f('retry').disabled=waiting;
  }
  function show(w,partner,data) {
    verifyPeople(w,partner);
    const chosen=f('expense').value;
    ledger=data;
    other=partner;
    const options=f('expense');
    options.replaceChildren();
    function option(id,text) {
      const n=el('option',text);n.value=id;options.append(n);
    }
    option('','Selecciona una deuda');
    const selected=pending?.args.p_shared_expense_id || chosen;
    let count=0;
    for (const row of data.rows) {
      if (!row.owedByMe || (!row.remaining && !(pending && row.id===selected))) continue;
      // Clave real en value. El número identifica la misma tarjeta en esta consulta.
      option(row.id,'Gasto '+row.position);
      count++;
    }
    options.value=selected||'';
    if (!count && !pending && isDebt()) {
      f('kind').value='';
      f('amount').value='';
    }
    f('debt-option').disabled=!count;
    f('receiver').textContent='Para '+recipient(w)+' · Tu saldo '+cop(available(w.rawBalance))+' COP';
    f('box').hidden=false;
    f('list').replaceChildren();
    f('empty').hidden=!!data.history.length;
    let cursor=0;
    function more() {
      if (ledger!==data) return;
      for (const t of data.history.slice(cursor,cursor+10)) {
        const li=el('li','');
        const value=el('strong',(t.sent?'− ':'+ ')+cop(t.cents));
        value.className=t.sent?'negative':'positive';
        li.append(el('strong',t.title),el('small',date(t.day)+' · '+(t.sent?'Enviaste a ':'Recibiste de ')+recipient(w)),value);
        if (t.note) li.append(el('small',t.note));
        f('list').append(li);
      }
      cursor+=10;
      f('more').hidden=cursor>=data.history.length;
    }
    f('more').onclick=more;
    more();
    controls();
  }

  async function submit(retry) {
    const w=getWallet(),snapshot=ledger,receiver=other;
    if (!w || !snapshot || blocked() || sending || invalid || !!pending!==retry) return;
    const active=()=>getWallet()===w && ledger===snapshot && receiver===other;
    let op=pending;
    try {
      if (!retry) op=prepare(w,receiver,snapshot.rows,{kind:f('kind').value,
        expense:isDebt()?f('expense').value:null,amount:f('amount').value,note:f('note').value});
      const a=op.args;
      check(a.p_receiver_id===receiver,'El destinatario cambió. Revisa la solicitud.');
      const item=snapshot.rows.find(r=>r.id===a.p_shared_expense_id);
      if (a.p_shared_expense_id!==null) check(item?.owedByMe && item.payer_id===receiver,'No se pudo verificar el gasto.');
      const why=item?'Abono a «'+item.title+'» del '+date(item.day)+' · ID '+item.id:'Transferencia libre sin abonar deudas';
      if (!confirm((retry?'Reintentar la misma solicitud. ':'')+why+'. ¿Enviar '+cop(scaled(a.p_amount))+' COP a '+recipient(w)+'?')) return;
    } catch(e) {say(e.message);return;}
    sending=true;setBusy(true);sync();
    try {
      const perform=async lock=>{
        if (!active()) return;
        if (!lock || localStorage.getItem(pairKey(w))!==null) {
          say('Hay otra operación en curso. Actualiza antes de continuar.');return;
        }
        if (JSON.stringify(recoverTransfer(localStorage,w))!==JSON.stringify(pending)) {
          restore(w);say('Cambió la solicitud en otra pestaña. Revisa el historial.');return;
        }
        const raw=JSON.stringify(op);
        if (!retry) {
          localStorage.setItem(key(w),raw);
          pending=op;
        }
        check(localStorage.getItem(key(w))===raw);
        say('Esperando confirmación del servidor…');
        const result=await sendTransfer(getDb(),w,receiver,op,
          ()=>active() && localStorage.getItem(key(w))===raw);
        check(localStorage.getItem(key(w))===raw);
        localStorage.removeItem(key(w));
        if (owner!==key(w)) return;
        pending=null;
        reset();
        say(result.rejected ? 'Operación rechazada. '+result.rejected+'.' :
          'Operación confirmada. Si falla la consulta, actualiza sin repetir el envío.');
        await refresh();
      };
      if (globalThis.navigator?.locks?.request) await navigator.locks.request(pairKey(w),{ifAvailable:true},perform);
      else await perform(true);
    } catch {
      if (owner===key(w)) {
        restore(w);
        if (!invalid) say(pending?unknown:'Revisa el historial y el almacenamiento antes de volver a enviar.');
      }
    } finally {
      sending=false;setBusy(false);sync();
    }
  }
  f('kind').onchange=f('expense').onchange=()=>{
    if (pending) return;
    f('amount').value='';say('');controls();
  };
  f('amount').oninput=()=>{if (!pending && !invalid && !sending) say('');};
  f('full').onclick=()=>{
    if (!pending && !invalid) say('');
    if (isDebt() && debt()?.remaining && !pending) f('amount').value=numeric(debt().remaining).replace('.',',');
  };
  f('form').onsubmit=e=>{e.preventDefault();return submit(false);};
  f('retry').onclick=()=>submit(true);
  window.addEventListener('storage',event=>{
    const w=getWallet();
    if (!w || sending || (event.key!==key(w) && event.key!==null)) return;
    restore(w);sync();
    if (!pending && !invalid && !blocked()) refresh();
  });
  return {clear,forget,restore,show,controls,locked:()=>!!pending||invalid};
}
