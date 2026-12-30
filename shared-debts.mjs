// Lectura exclusiva del nido. PostgREST devuelve numeric como texto para
// evitar que JSON.parse pierda centavos antes de convertir a BigInt.
const expenses = 'id,space_id,title,day,payer_id,debtor_id,amount::text,debtor_amount::text,payer_percentage::text,debtor_percentage::text';
const payments = 'id,space_id,sender_id,receiver_id,transfer_type,shared_expense_id,day,created_at,note,amount::text';

function check(ok) {
  if (!ok) throw new Error('Datos de pareja incompletos o inconsistentes');
}

export function hundredths(value) {
  check(typeof value === 'string' && /^\d+(?:\.\d{1,2}0*)?$/.test(value));
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function decimal(value) {
  const fraction = value % 100n;
  return (value / 100n).toLocaleString('es-CO') +
    (fraction ? ',' + String(fraction).padStart(2, '0') : '');
}

async function allRows(db, space, table, columns) {
  const rows = [], ids = new Set();
  let total;
  do {
    let query = db.from(table).select(columns, {count:'exact'}).eq('space_id', space);
    const {data, error, count} = await query.order('id').range(rows.length, rows.length + 99);
    if (error) throw error;
    check(Number.isSafeInteger(count) && count >= 0 && Array.isArray(data));
    total ??= count;
    check(total === count && rows.length + data.length <= total && (data.length || !total));
    for (const row of data) {
      check(row.space_id === space && row.id && !ids.has(row.id));
      ids.add(row.id);
      rows.push(row);
    }
    // El límite del servidor puede ser menor que el tamaño solicitado.
  } while (rows.length < total);
  return rows;
}

export function reconcile(items, transfers, wallet, other) {
  const {userId: me, spaceId} = wallet;
  check(me && other && me !== other && spaceId);
  const byId = new Map(), seen = new Set();
  for (const item of items) {
    const {id, payer_id: payer, debtor_id: debtor} = item;
    check(id && !byId.has(id) && item.space_id === spaceId);
    check((payer === me && debtor === other) || (payer === other && debtor === me));
    const total = hundredths(item.amount), debt = hundredths(item.debtor_amount);
    const payerPct = hundredths(item.payer_percentage), debtorPct = hundredths(item.debtor_percentage);
    check(total > 0n && total < 10n ** 16n && debt <= total && payerPct + debtorPct === 10000n);
    // Comprobar el contrato sin reemplazar el valor generado por PostgreSQL.
    // Centavos × centésimas de porcentaje. numeric redondea los empates hacia arriba
    // en este dominio no negativo. La división por 100 puede redondear primero
    // a 4 decimales en importes grandes (numeric.c, select_div_scale).
    const product = total * debtorPct;
    // El grupo inicial en base 10000 del numerador supera 100 a partir
    // de 101 × 10^12. El producto entero lleva cuatro decimales adicionales.
    const quotient = product >= 101n * 10n ** 16n
      ? ((product + 50n) / 100n) * 100n
      : product;
    check(debt === (quotient + 5000n) / 10000n);
    byId.set(id, {...item, total, debt, payerPct, debtorPct, paid:0n, owedByMe:debtor === me});
  }
  // Historial y deuda comparten exactamente las mismas páginas.
  const history = [];
  for (const t of transfers) {
    check(t.space_id === spaceId && t.id && !seen.has(t.id));
    seen.add(t.id);
    const sent = t.sender_id === me;
    check(sent ? t.receiver_id === other : t.sender_id === other && t.receiver_id === me);
    const cents = hundredths(t.amount);
    check(cents > 0n && cents < 10n ** 16n);
    let title = 'Transferencia libre';
    if (t.transfer_type === 'settlement') {
      const item = byId.get(t.shared_expense_id);
      check(item && t.sender_id === item.debtor_id && t.receiver_id === item.payer_id);
      check(item.paid + cents <= item.debt);
      item.paid += cents;
      title = 'Abono · ' + item.title;
    } else check(t.transfer_type === 'internal' && t.shared_expense_id === null);
    history.push({...t, cents, sent, title});
  }
  history.sort((a,b) => (b.day || '').localeCompare(a.day || '') ||
    (b.created_at || '').localeCompare(a.created_at || '') || b.id.localeCompare(a.id));
  let payable = 0n, receivable = 0n;
  const rows = [...byId.values()];
  for (const row of rows) {
    row.remaining = row.debt - row.paid;
    if (row.owedByMe) payable += row.remaining;
    else receivable += row.remaining;
  }
  rows.sort((a,b) => b.day.localeCompare(a.day) || b.id.localeCompare(a.id));
  rows.forEach((row,i)=>{row.position=i+1;});
  return {rows, payable, receivable, history};
}

export async function readSharedDebts(db, wallet, other) {
  async function verifyUser() {
    const {data,error} = await db.auth.getUser();
    check(!error && data?.user?.id === wallet.userId);
  }
  await verifyUser();
  const items = await allRows(db, wallet.spaceId, 'daka_shared_expenses', expenses);
  const transfers = await allRows(db, wallet.spaceId, 'daka_transfers', payments);
  await verifyUser();
  return reconcile(items, transfers, wallet, other);
}
