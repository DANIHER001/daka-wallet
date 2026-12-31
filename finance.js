export async function readWallet(db) {
  const {data: auth,error: ae}=await db.auth.getUser();
  if(ae) throw ae;
  if(!auth?.user) throw Error('Sesion no disponible');
  const {data:nests,error:ne}=await db.rpc('my_nest');
  if(ne) throw ne;
  if(!Array.isArray(nests)||nests.length!==1) throw Error('No se encontro un nido unico');
  const nest=nests[0];
  if(![1,2].includes(nest.slot)||!nest.space_id) throw Error('Nido invalido');
  const {data,error}=await db.rpc('daka_wallet_balance',{p_space_id:nest.space_id,p_user_id:auth.user.id});
  if(error) throw error;
  if((typeof data!=='number'&&typeof data!=='string')||String(data).trim()===''||!Number.isFinite(Number(data))) throw Error('Saldo no disponible');
  return {slot:nest.slot,rawBalance:data,userId:auth.user.id,spaceId:nest.space_id};
}

export async function createEntry(db, wallet, requestId, values, kind) {
 if(!['income','expense'].includes(kind)) throw Error('Tipo inválido');
 const {data:auth,error:ae}=await db.auth.getUser();
 if(ae) throw ae;
 if(auth?.user?.id!==wallet.userId) throw Error('La sesión cambió');
 const {data,error}=await db.rpc('daka_create_personal_entry_v2',{
 p_space_id:wallet.spaceId,p_request_id:requestId,p_kind:kind,
 p_title:values.title,p_amount:values.amount,p_category:values.category,p_day:values.day});
 if(error) throw error;
 if(typeof data!=='string'||!data) throw Error('Confirmación no disponible');
 return data;
}

export const createIncome=(db,w,id,v)=>createEntry(db,w,id,v,'income');
export const createExpense=(db,w,id,v)=>createEntry(db,w,id,v,'expense');

// Historial personal: lectura paginada, sin modificar movimientos.
export async function readPersonalHistory(db, wallet, offset=0, limit=20, ownerId=wallet.userId) {
 const {data:auth,error:ae}=await db.auth.getUser();
 if(ae) throw ae;
 if(auth?.user?.id!==wallet.userId) throw Error('La sesión cambió');
 const {data,error}=await db.from('entries')
  .select('id,title,kind,category,amount::text,day,created_at')
  .eq('space_id',wallet.spaceId).eq('owner_id',ownerId)
  .eq('scope','personal').eq('deleted',false).in('kind',['income','expense'])
  .order('day',{ascending:false}).order('created_at',{ascending:false})
  .order('id',{ascending:false}).range(offset,offset+limit);
 if(error) throw error;
 return {rows:data.slice(0,limit),more:data.length>limit};
}

export async function readPartner(db,w){
 const {data,error}=await db.from('members').select('user_id,slot').eq('space_id',w.spaceId).neq('user_id',w.userId);
 if(error)throw error;
 if(data.length!==1)throw Error('Pareja no disponible');
 const partner=data[0];
 if (!partner.user_id || partner.user_id===w.userId || partner.slot!==3-w.slot)
   throw Error('Identidad de pareja no verificable');
 const result=await db.rpc('daka_view_wallet_balance',{p_space_id:w.spaceId,p_user_id:partner.user_id});
 if(result.error)throw result.error;
 if(result.data===null||!Number.isFinite(Number(result.data)))throw Error('Saldo no disponible');
 return {...partner,rawBalance:result.data};
}
// Contrato local v14052. No confiar en localStorage ni inferir una eliminación.
function requireValid(ok) {
  if (!ok) throw new Error('Referencia no verificable');
}
function fields(obj, keys) {
  requireValid(obj && Object.getPrototypeOf(obj)===Object.prototype &&
    Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)));
}
function uuid(s) {
  return typeof s==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s)
    && s!=='00000000-0000-0000-0000-000000000000';
}
function textField(s,max,required=false) {
  requireValid(typeof s==='string' && s===s.trim() && !s.includes('\u0000') &&
    s.length<=max && (!required || s.length>0));
}
function cash(n) {
  // Mantener el tipo numérico y la precisión original del contrato B1/B2.
  requireValid(typeof n==='number' && n>0 && n<=999999999999 && /^\d+(\.\d{1,2})?$/.test(String(n)));
}
function checkedRequest(group,w,op) {
  requireValid(w && op && uuid(w.userId) && uuid(w.spaceId) &&
    op.userId===w.userId && op.spaceId===w.spaceId && uuid(op.id));
  const base=['id','userId','spaceId'];
  if (group==='mutation') {
    requireValid(uuid(op.entryId));
    const keys=[...base,'kind','entryId'];
    const args={p_space_id:w.spaceId,p_request_id:op.id,p_entry_id:op.entryId};
    if (op.kind==='delete') {
      fields(op,keys);
      return {rpc:'daka_delete_personal_entry_v2',args};
    }
    requireValid(op.kind==='update');
    fields(op,[...keys,'values']);
    fields(op.values,['title','amount','category','day']);
    const {title,amount,category,day}=op.values;
    textField(title,120,true);
    textField(category,120);
    cash(amount);
    requireValid(typeof day==='string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(day)
      && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day);
    return {rpc:'daka_update_personal_entry_v2',args:{...args,
      p_title:title,p_amount:amount,p_category:category,p_day:day}};
  }
  requireValid(group==='saving');
  fields(op,[...base,'rpc','args']);
  const a=op.args;
  if (op.rpc==='daka_create_savings_v2') {
    fields(a,['p_space_id','p_name','p_goal','p_description','p_icon']);
    requireValid(a.p_space_id===w.spaceId && a.p_icon==='🐷');
    textField(a.p_name,100,true);
    textField(a.p_description,200);
    if (a.p_goal!==null) cash(a.p_goal);
    return {rpc:'daka_create_savings_v2',args:{p_space_id:w.spaceId,p_name:a.p_name,
      p_goal:a.p_goal,p_description:a.p_description,p_icon:'🐷',p_request_id:op.id}};
  }
  requireValid(op.rpc==='daka_savings_move_v2');
  fields(a,['p_savings_id','p_type','p_amount','p_note']);
  requireValid(uuid(a.p_savings_id) && ['deposit','withdrawal'].includes(a.p_type));
  cash(a.p_amount);
  textField(a.p_note,200);
  return {rpc:'daka_savings_move_v2',args:{p_savings_id:a.p_savings_id,
    p_type:a.p_type,p_amount:a.p_amount,p_note:a.p_note,p_request_id:op.id}};
}

export function recoverLocal(group,w,raw) {
  if (raw===null) return null;
  const op=JSON.parse(raw);
  // El cliente escribe solo JSON.stringify. No aceptar claves duplicadas o números alterados al leer.
  requireValid(JSON.stringify(op)===raw);
  checkedRequest(group,w,op);
  return op;
}

export class LocalRejection extends Error {}
export class ReferenceConflict extends Error {}
const rejections=new Set([
  'Nombre no válido','Meta no válida','Movimiento no válido','Monto no válido',
  'Alcancía no disponible','Saldo personal insuficiente','Saldo insuficiente o alcancía no disponible',
  'Movimiento no valido','El titulo es obligatorio','Monto no valido','Fecha obligatoria',
  'Movimiento no disponible o no autorizado','Operacion rechazada: saldo personal insuficiente'
]);

async function checkedWrite(group,db,w,op,active) {
  const request=checkedRequest(group,w,op);
  if (request.rpc==='daka_savings_move_v2') {
    // Esta RPC deriva el nido desde la alcancía. No añadir un parámetro ajeno a su firma.
    const target=request.args.p_savings_id;
    const {data,error}=await db.from('daka_savings').select('id,space_id')
      .eq('space_id',w.spaceId).eq('id',target);
    requireValid(!error && data?.length===1 && data[0].space_id===w.spaceId && data[0].id===target);
  }
  const {data:auth,error}=await db.auth.getUser();
  requireValid(!error && auth?.user?.id===w.userId && active());
  const result=await db.rpc(request.rpc,request.args);
  if (result.error) {
    // Solo un rechazo explícito de la RPC permite descartar esta referencia.
    const {code,message}=result.error;
    if (code==='P0001' && ['Identificador reutilizado con datos diferentes',
      'Solicitud anterior sin resultado'].includes(message)) throw new ReferenceConflict();
    if (result.data==null && code==='P0001' && rejections.has(message))
      throw new LocalRejection('Operación rechazada');
    throw result.error;
  }
  requireValid(uuid(result.data) && (group!=='mutation' || result.data===request.args.p_entry_id));
  return result.data;
}

export function mutateEntry(db,w,op,active) {
  return checkedWrite('mutation',db,w,op,active);
}
export function writeSaving(db,w,op,active) {
  return checkedWrite('saving',db,w,op,active);
}

export async function readSavings(db,w){
 const {data,error}=await db.from('daka_savings').select('id,name,description,icon,goal_amount::text,balance::text').eq('space_id',w.spaceId).eq('archived',false).order('created_at').order('id');if(error)throw error;return data;
}
export async function readSavingMoves(db,id,offset=0){const {data,error}=await db.from('daka_savings_movements').select('id,user_id,movement_type,amount::text,note,created_at').eq('savings_id',id).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+19);if(error)throw error;return data;}
