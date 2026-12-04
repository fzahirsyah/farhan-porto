/* NotaKris — sales rules shared by the office app and the client portal:
   statuses, payment recording/verification, kwitansi (with e-meterai above the threshold), document builders. */
(function () {
  const NK = (window.NK = window.NK || {});
  const DB = () => NK.db; const F = () => NK.fmt;

  const QUO_STATUS = { draft: ['Draf', ''], terkirim: ['Terkirim', 'b'], negosiasi: ['Negosiasi', 'a'], disetujui: ['Disetujui klien', 'g'], ditolak: ['Ditolak', 'r'], diterima: ['Jadi invoice', 'p'] };
  const INV_STATUS = { terbit: ['Belum dibayar', 'a'], sebagian: ['Dibayar sebagian', 'b'], lunas: ['Lunas', 'g'], batal: ['Batal', ''] };
  const METHODS = ['Transfer', 'Tunai', 'QRIS', 'Virtual account', 'Cek/giro'];

  const lineTotal = (i) => Math.round((Number(i.qty) || 0) * (Number(i.price) || 0));
  function itemsOf(table, key, id) { return DB().all(`SELECT * FROM ${table} WHERE ${key}=? ORDER BY id`, [id]); }
  function sums(items) {
    let fund = 0, office = 0;
    items.forEach((i) => { if (NK.acc.isClientFund(i.account_code)) fund += lineTotal(i); else office += lineTotal(i); });
    return { fund, office, total: fund + office };
  }
  function quoTotal(id) { return sums(itemsOf('quotation_items', 'quotation_id', id)).total; }
  function quoEffective(q) { return ['terkirim', 'negosiasi'].includes(q.status) && q.valid_until && q.valid_until < F().today() ? 'kedaluwarsa' : q.status; }
  function invOverdue(inv) { return ['terbit', 'sebagian'].includes(inv.status) && inv.due_date && inv.due_date < F().today(); }

  // ---- all below run inside DB.write ----
  function refreshInvoiceStatus(invId) {
    const inv = DB().get('SELECT status FROM invoices WHERE id=?', [invId]); if (!inv || inv.status === 'batal') return;
    const r = NK.acc.receivable(invId);
    DB().run('UPDATE invoices SET status=? WHERE id=?', [r.due <= 0 ? 'lunas' : r.paid > 0 ? 'sebagian' : 'terbit', invId]);
  }
  function makeReceipt(paymentId) {
    const p = DB().get('SELECT * FROM payments WHERE id=?', [paymentId]);
    const inv = DB().get('SELECT i.*, c.name client FROM invoices i LEFT JOIN clients c ON c.id=i.client_id WHERE i.id=?', [p.invoice_id]);
    const items = itemsOf('invoice_items', 'invoice_id', inv.id);
    const limit = Number(DB().setting('batas_meterai', '5000000')) || 5000000;
    const desc = items.length === 1 ? items[0].description : items[0].description + ' dan ' + (items.length - 1) + ' item lainnya';
    return DB().insert('receipts', { no: NK.num.next('KW', p.date).no, date: p.date, payment_id: p.id, client_id: inv.client_id, received_from: inv.client, amount: p.amount,
      description: desc + ' (' + inv.no + ')', method: p.method, meterai: p.amount > limit ? 1 : 0, created_at: F().nowStamp() });
  }
  function afterVerified(paymentId) {
    const p = DB().get('SELECT * FROM payments WHERE id=?', [paymentId]);
    NK.acc.postPayment(paymentId); const kw = makeReceipt(paymentId); refreshInvoiceStatus(p.invoice_id);
    const inv = DB().get('SELECT * FROM invoices WHERE id=?', [p.invoice_id]);
    if (inv.client_id) DB().notify('klien', 'Pembayaran diterima', `${F().rp(p.amount)} untuk ${inv.no} — kwitansi tersedia di menu Tagihan.`, { client_id: inv.client_id, link: '#/tagihan' });
    return kw;
  }
  function recordPayment(invId, o) {
    const r = NK.acc.receivable(invId);
    if (!(o.amount > 0)) throw new Error('Jumlah pembayaran harus lebih dari nol.');
    if (o.amount > r.due) throw new Error('Jumlah melebihi sisa tagihan (' + F().rp(r.due) + ').');
    const pid = DB().insert('payments', { invoice_id: invId, date: o.date, amount: o.amount, method: o.method, status: 'terverifikasi', source: 'kantor', note: o.note || null, proof_document_id: o.proof || null, bank_account_id: o.bank_account_id || null, trust_account_id: o.trust_account_id || null, created_at: F().nowStamp() });
    const kw = afterVerified(pid);
    DB().log('mencatat pembayaran', 'invoices', invId, F().rp(o.amount) + ' · ' + o.method);
    return { pid, kw };
  }
  function verifyPayment(pid) {
    const p = DB().get('SELECT * FROM payments WHERE id=?', [pid]);
    if (p.status !== 'menunggu verifikasi') throw new Error('Pembayaran ini sudah diproses.');
    const r = NK.acc.receivable(p.invoice_id);
    if (p.amount > r.due) throw new Error('Jumlah bukti transfer melebihi sisa tagihan (' + F().rp(r.due) + ').');
    DB().run("UPDATE payments SET status='terverifikasi' WHERE id=?", [pid]);
    const kw = afterVerified(pid);
    DB().log('memverifikasi bukti transfer klien', 'invoices', p.invoice_id, F().rp(p.amount));
    return kw;
  }
  function rejectPayment(pid, reason) {
    const p = DB().get('SELECT * FROM payments WHERE id=?', [pid]);
    DB().run("UPDATE payments SET status='ditolak', note=? WHERE id=?", [reason || null, pid]);
    const inv = DB().get('SELECT * FROM invoices WHERE id=?', [p.invoice_id]);
    if (inv.client_id) DB().notify('klien', 'Bukti transfer belum dapat diterima', `${inv.no}: ${reason || 'mohon hubungi kantor'}`, { client_id: inv.client_id, link: '#/tagihan' });
    DB().log('menolak bukti transfer klien', 'invoices', p.invoice_id, reason || '');
  }
  function createInvoice(o, items) {
    const no = NK.num.next('INV', o.date).no;
    const id = DB().insert('invoices', Object.assign({ no, status: 'terbit', created_at: F().nowStamp() }, o));
    items.forEach((i) => DB().insert('invoice_items', { invoice_id: id, description: i.description, qty: i.qty, price: i.price, account_code: i.account_code, partner_service_id: i.partner_service_id || null }));
    NK.acc.postInvoice(id);
    if (o.client_id) DB().notify('klien', 'Tagihan baru ' + no, F().rp(sums(items).total) + ' · jatuh tempo ' + F().tgl(o.due_date), { client_id: o.client_id, link: '#/tagihan' });
    DB().log('menerbitkan invoice ' + no, 'invoices', id, F().rp(sums(items).total));
    return id;
  }

  // ---- printable documents ----
  function clientLines(cid) {
    const c = cid ? DB().get('SELECT * FROM clients WHERE id=?', [cid]) : null; if (!c) return ['-'];
    return [c.name, c.kind === 'badan' && c.representative ? 'u.p. ' + c.representative : null, c.address, c.city, c.npwp ? 'NPWP ' + c.npwp : null, c.email];
  }
  function itemRows(items) { return items.map((i, n) => [n + 1, i.description + (NK.acc.isClientFund(i.account_code) ? ' *' : ''), F().num(i.qty), F().num(i.price), F().num(lineTotal(i))]); }
  const office = () => DB().get('SELECT * FROM office WHERE id=1') || {};
  function bankInfo() {
    const o = office(); const b = DB().get("SELECT * FROM bank_accounts WHERE kind='operasional' AND COALESCE(active,1)=1 ORDER BY COALESCE(invoice_default,0) DESC, id LIMIT 1");
    if (b && b.bank_name && b.number && b.number !== '-') return { bank: b.bank_name, number: b.number, holder: b.holder || o.notary_name, va: o.va_no };
    return o.bank_name ? { bank: o.bank_name, number: o.bank_acc || '', holder: o.bank_holder || o.notary_name, va: o.va_no } : null;
  }
  function bankNote() { const b = bankInfo(); return b ? `Pembayaran ke ${b.bank} ${b.number} a.n. ${b.holder}${b.va ? ' · VA ' + b.va : ''}` : null; }
  function quoDoc(id) {
    const q = DB().get('SELECT * FROM quotations WHERE id=?', [id]); const items = itemsOf('quotation_items', 'quotation_id', id); const s = sums(items);
    return { title: 'PENAWARAN', no: q.no, to: { label: 'Kepada', lines: clientLines(q.client_id) }, meta: [['Tanggal', F().tgl(q.date)], ['Berlaku s.d.', F().tgl(q.valid_until)], ['Perihal', q.title]],
      head: ['No', 'Uraian', 'Qty', 'Harga (Rp)', 'Jumlah (Rp)'], numCols: [2, 3, 4], rows: itemRows(items),
      totals: [s.fund ? ['Honorarium & jasa', F().num(s.office)] : null, s.fund ? ['Dana titipan *', F().num(s.fund)] : null, ['TOTAL', F().rp(s.total), 1]].filter(Boolean),
      terbilang: F().terbilangRupiah(s.total),
      notes: [s.fund ? '* Dana titipan (PNBP/BPHTB/PPh) dibayarkan atas nama klien kepada instansi terkait, bukan pendapatan kantor; jumlah final mengikuti tagihan resmi.' : null, 'Honorarium mengikuti ketentuan Pasal 36 UU Jabatan Notaris.', q.notes].filter(Boolean),
      sign: { date: q.date, title: 'Hormat kami,' } };
  }
  function invDoc(id) {
    const inv = DB().get('SELECT * FROM invoices WHERE id=?', [id]); const items = itemsOf('invoice_items', 'invoice_id', id); const s = sums(items); const r = NK.acc.receivable(id);
    return { title: 'INVOICE', no: inv.no, to: { label: 'Ditagihkan kepada', lines: clientLines(inv.client_id) },
      meta: [['Tanggal', F().tgl(inv.date)], ['Jatuh tempo', F().tgl(inv.due_date)], inv.client_po_ref ? ['Ref. PO klien', inv.client_po_ref] : null].filter(Boolean),
      head: ['No', 'Uraian', 'Qty', 'Harga (Rp)', 'Jumlah (Rp)'], numCols: [2, 3, 4], rows: itemRows(items),
      totals: [s.fund ? ['Honorarium & jasa', F().num(s.office)] : null, s.fund ? ['Dana titipan *', F().num(s.fund)] : null, ['TOTAL', F().rp(s.total), 1], r.paid ? ['Sudah dibayar', F().num(r.paid)] : null, r.paid ? ['SISA TAGIHAN', F().rp(r.due), 1] : null].filter(Boolean),
      terbilang: F().terbilangRupiah(s.total),
      notes: [bankNote(), s.fund ? '* Dana titipan disimpan di rekening terpisah dan disetor atas nama klien.' : null, inv.notes].filter(Boolean),
      sign: { date: inv.date, title: 'Hormat kami,' }, stamp: inv.status === 'lunas' ? 'LUNAS' : inv.status === 'batal' ? 'BATAL' : '' };
  }
  function kwDoc(id) {
    const k = DB().get('SELECT * FROM receipts WHERE id=?', [id]);
    return { kind: 'kwitansi', title: 'KWITANSI', no: k.no, kw: { from: k.received_from, amount: k.amount, for: k.description, method: k.method }, meterai: !!k.meterai,
      notes: k.meterai ? ['Dibubuhi e-Meterai Rp 10.000 (nilai di atas ' + F().rp(Number(DB().setting('batas_meterai', '5000000'))) + ').'] : [], sign: { date: k.date, title: 'Penerima,' } };
  }

  NK.sales = { bankInfo, QUO_STATUS, INV_STATUS, METHODS, lineTotal, sums, itemsOf, quoTotal, quoEffective, invOverdue, refreshInvoiceStatus, makeReceipt, recordPayment, verifyPayment, rejectPayment, createInvoice, quoDoc, invDoc, kwDoc };
})();
