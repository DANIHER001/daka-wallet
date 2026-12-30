import {decimal} from './shared-debts.mjs?v=14051';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const key = w => 'daka-shared-v2:' + w.userId + ':' + w.spaceId;
const uncertain = 'No se confirmó el gasto. Reintenta la misma solicitud antes de registrar otro movimiento.';

export function scaled(raw, percentage = false) {
  const value = String(raw).trim();
  if (!/^\d{1,14}([.,]\d{1,2})?$/.test(value))
    throw Error(percentage ? 'Usa un porcentaje con hasta dos decimales.' :
      'Escribe el importe sin separadores de miles y con hasta dos decimales.');
  const [whole, frac = ''] = value.split(/[.,]/);
  const n = BigInt(whole) * 100n + BigInt(frac.padEnd(2,'0'));
  if (percentage && n > 10000n) throw Error('Tu porcentaje debe estar entre 0 y 100.');
  if (!percentage && !n) throw Error('El importe debe ser mayor que cero.');
  return n;
}

export const numeric = n => String(n / 100n) + '.' + String(n % 100n).padStart(2,'0');

export function payload({title,amount,percentage,category,day,note}) {
  if (!title.trim() || [...title.trim()].length > 200) throw Error('Escribe un título de hasta 200 caracteres.');
  if (!/^(?!0000)\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0,10) !== day) throw Error('Revisa la fecha del gasto.');
  return {p_title:title.trim(), p_amount:numeric(scaled(amount)),
    p_payer_percentage:numeric(scaled(percentage,true)), p_category:category.trim(),
    p_day:day, p_note:note.trim()};
}

// Un reintento solo puede restaurar la misma intención, con los mismos argumentos.
export function recover(storage,w) {
  const raw = storage.getItem(key(w));
  if (raw === null) return null;
  const {userId,args} = JSON.parse(raw);
  const values = payload({title:args.p_title,amount:args.p_amount,percentage:args.p_payer_percentage,
    day:args.p_day,category:args.p_category,note:args.p_note});
  const op = {userId:w.userId,args:{p_space_id:w.spaceId,p_request_id:args.p_request_id,...values}};
  if (userId !== w.userId || !uuid.test(args.p_request_id) || JSON.stringify(op) !== raw)
    throw Error('Solicitud guardada inválida');
  return op;
}

export async function sendShared(db,w,op,active,timeout = 25000) {
  let timer;
  const deadline = new Promise((_,reject) => {
    timer=setTimeout(()=>reject(Error('Sin respuesta')),timeout);
  });
  try {
    const {data:auth,error} = await Promise.race([db.auth.getUser(),deadline]);
    if (error || auth?.user?.id !== w.userId || op.userId !== w.userId ||
        op.args.p_space_id !== w.spaceId || !active()) throw Error('Sesión cambiada');
    // El saldo, el pagador y la deuda se determinan dentro de la RPC.
    const result = await Promise.race([
      db.rpc('daka_create_shared_expense_v2',{...op.args}), deadline
    ]);
    if (result.error) {
      const {code,message} = result.error;
      if (code === 'P0001' && message === 'Saldo personal insuficiente')
        return {rejected:'Saldo insuficiente para pagar el gasto completo.'};
      if (code === 'P0001' && ['Monto no valido','Porcentaje no valido','Datos del gasto no validos',
        'El nido debe tener dos miembros'].includes(message)) return {rejected:message};
      throw Error('No se pudo verificar la operación');
    }
    if (typeof result.data !== 'string' || !uuid.test(result.data)) throw Error('Sin confirmación');
    return {id:result.data};
  } finally {
    clearTimeout(timer);
  }
}

export function bogotaDay() {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',
    month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  return ['year','month','day'].map(type=>parts.find(p=>p.type===type).value).join('-');
}

export function sharedForm({getWallet,getDb,blocked,setBusy,refresh,sync}) {
  const field = name => document.getElementById('pair-'+name);
  const say = message => {field('status').textContent=message;};
  let owner, pending, invalid=false, sending=false;
  const names = w => w.slot===1 ? ['Dani','Karo'] : ['Karo','Dani'];
  const split = () => field('mode').value==='custom' ? field('percent').value : '50';

  function preview() {
    const w=getWallet();
    if (!w) return;
    field('custom').hidden=field('mode').value!=='custom';
    field('percent').disabled=field('custom').hidden;
    try {
      const pct=scaled(split(),true);
      field('summary').textContent='Tu parte '+decimal(pct)+' % · '+names(w)[1]+' '+decimal(10000n-pct)+' %';
    } catch { field('summary').textContent='Escribe un porcentaje entre 0 y 100.'; }
  }

  function reset() {
    field('form').reset();
    field('mode').value='equal';
    field('day').value=bogotaDay();
    field('percent').value='50';
    for (const name of ['title','amount','category','note']) field(name).value='';
    say('');
    preview();
  }

  function restore(w) {
    if (owner !== key(w)) {
      owner=key(w);
      reset();
    }
    const previous=pending;
    pending=null;
    invalid=false;
    try { pending=recover(localStorage,w); }
    catch {
      invalid=true;
      say('No se pudo verificar la referencia guardada. No borres los datos del navegador. Revisa el historial.');
      return;
    }
    if (pending) {
      const a=pending.args;
      for (const name of ['title','amount','category','day','note']) field(name).value=a['p_'+name];
      field('mode').value=a.p_payer_percentage==='50.00'?'equal':'custom';
      field('percent').value=a.p_payer_percentage.replace('.',',');
      field('amount').value=a.p_amount.replace('.',',');
      say(uncertain);
    } else if (previous) reset();
    preview();
  }

  function controls() {
    const w=getWallet();
    field('form').hidden=!w;
    if (!w) return;
    field('payer').textContent=names(w)[0]+' paga el total con su billetera.';
    field('fields').disabled=blocked() || sending || invalid || !!pending;
    field('save').hidden=!!pending || invalid;
    field('save').disabled=field('fields').disabled;
    field('retry').hidden=!pending;
    field('retry').disabled=blocked() || sending || invalid;
  }

  async function submit(retry) {
    const w=getWallet();
    if (!w || sending || invalid || blocked() || retry!==!!pending) return;
    const active=()=>getWallet()===w;
    let values;
    if (!retry) {
      try {
        values=payload({title:field('title').value,amount:field('amount').value,percentage:split(),
          category:field('category').value,day:field('day').value,note:field('note').value});
      } catch(e) { say(e.message); return; }
      if (!confirm('¿Registrar «'+values.p_title+'»? Pagarás $'+decimal(scaled(values.p_amount))+
        ' COP en total. '+field('summary').textContent+'.')) return;
    }
    sending=true;
    setBusy(true);
    sync();
    let sent=false;
    try {
      const perform=async lock=>{
        if (!active()) return;
        if (!lock) {restore(w);say('Hay otra pestaña procesando el gasto. Actualiza al terminar.');return;}
        if (localStorage.getItem('daka-transfer-v2:'+w.userId+':'+w.spaceId)!==null) {
          say('Primero confirma la transferencia pendiente.');
          return;
        }
        const saved=recover(localStorage,w);
        if (JSON.stringify(saved)!==JSON.stringify(pending)) {
          restore(w);
          say('La solicitud cambió en otra pestaña. Actualiza y revisa el historial.');
          return;
        }
        if (!retry) {
          const op={userId:w.userId,args:{p_space_id:w.spaceId,p_request_id:crypto.randomUUID(),...values}};
          localStorage.setItem(key(w),JSON.stringify(op));
          pending=op;
        }
        const op=pending;
        if (JSON.stringify(recover(localStorage,w))!==JSON.stringify(op)) throw Error();
        say('Verificando el gasto con el servidor…');
        sent=true;
        const result=await sendShared(getDb(),w,op,active);
        if (localStorage.getItem(key(w))!==JSON.stringify(op)) throw Error();
        localStorage.removeItem(key(w));
        if (owner===key(w)) {
          pending=null;
          if (result.id) reset();
          say(result.rejected || 'Gasto confirmado. Si falla la actualización, consulta de nuevo sin repetir el gasto.');
        }
        if (owner===key(w)) await refresh();
      };
      if (globalThis.navigator?.locks?.request) await navigator.locks.request(key(w),{ifAvailable:true},perform);
      else await perform(true);
    } catch {
      if (owner===key(w)) {
        restore(w);
        if (!invalid) say(sent || pending ? uncertain : 'No se pudo guardar la referencia. No se envió el gasto.');
      }
    } finally {
      sending=false;
      setBusy(false);
      sync();
    }
  }
  field('form').oninput=()=>{if (!pending && !invalid && !sending) say('');};
  field('mode').onchange=preview;
  field('percent').oninput=preview;
  field('form').onsubmit=e=>{e.preventDefault();return submit(false);};
  field('retry').onclick=()=>submit(true);
  window.addEventListener('storage',event=>{
    const w=getWallet();
    if (w && !sending && (event.key===key(w) || event.key===null)) {
      const hadPending=!!pending;
      restore(w);
      sync();
      if (hadPending && !pending && !invalid && !blocked()) refresh();
    }
  });
  return {controls,restore,locked:()=>!!pending || invalid,
    clearUser(){owner=null;pending=null;invalid=false;reset();}};
}
