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
  return {slot:nest.slot,balance:Number(data),userId:auth.user.id};
}
