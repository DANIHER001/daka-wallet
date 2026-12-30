// Lectura exclusiva del nido. PostgREST devuelve numeric como texto para
// evitar que JSON.parse pierda centavos antes de convertir a BigInt.
const expenses = 'id,space_id,title,day,payer_id,debtor_id,amount::text,debtor_amount::text,payer_percentage::text,debtor_percentage::text';
const payments = 'id,space_id,sender_id,receiver_id,transfer_type,shared_expense_id,amount::text';

function check(ok) {
  if (!ok) throw new Error('Datos de pareja incompletos o inconsistentes');
}

function hundredths(value) {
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
    if (table === 'daka_transfers') query = query.eq('transfer_type', 'settlement');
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
    check(total > 0n && debt <= total && payerPct + debtorPct === 10000n);
    // Admitir ambos sentidos de redondeo al centavo sin elegir uno en el cliente.
    const product = total * debtorPct;
    check(debt >= product / 10000n && debt <= (product + 9999n) / 10000n);
    byId.set(id, {...item, total, debt, payerPct, debtorPct, paid:0n, owedByMe:debtor === me});
  }
  for (const t of transfers) {
    if (t.transfer_type === 'internal') continue;
    check(t.transfer_type === 'settlement' && t.space_id === spaceId && t.id && !seen.has(t.id));
    seen.add(t.id);
    const item = byId.get(t.shared_expense_id);
    check(item && t.sender_id === item.debtor_id && t.receiver_id === item.payer_id);
    const amount = hundredths(t.amount);
    check(amount > 0n && item.paid + amount <= item.debt);
    item.paid += amount;
  }
  let payable = 0n, receivable = 0n;
  const rows = [...byId.values()];
  for (const row of rows) {
    row.remaining = row.debt - row.paid;
    if (row.owedByMe) payable += row.remaining;
    else receivable += row.remaining;
  }
  rows.sort((a,b) => b.day.localeCompare(a.day) || b.id.localeCompare(a.id));
  return {rows, payable, receivable};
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
