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
  return {slot:nest.slot,balance:Number(data),userId:auth.user.id,spaceId:nest.space_id};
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
export async function readPersonalHistory(db, wallet, offset=0, limit=20) {
 const {data:auth,error:ae}=await db.auth.getUser();
 if(ae) throw ae;
 if(auth?.user?.id!==wallet.userId) throw Error('La sesión cambió');
 const {data,error}=await db.from('entries')
  .select('id,title,kind,category,amount,day,created_at')
  .eq('space_id',wallet.spaceId).eq('owner_id',wallet.userId)
  .eq('scope','personal').eq('deleted',false).in('kind',['income','expense'])
  .order('day',{ascending:false}).order('created_at',{ascending:false})
  .order('id',{ascending:false}).range(offset,offset+limit);
 if(error) throw error;
 return {rows:data.slice(0,limit),more:data.length>limit};
}
