/* NotaKris — Penawaran & Tagihan: quotation → invoice → payment (incl. client transfer proofs from the portal)
   → kwitansi with e-meterai, client-fund (titipan) control and deposits to the tax office / ministry. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db; const S = NK.sales;
  let tab = 'invoice';

  // ---------- reusable line-item editor ----------
  /* opts: { accounts:[[code,label]] | null, onChange(total) } → { get(), total() } */
  function itemsEditor(el, items, opts) {
    opts = opts || {}; let rows = (items && items.length ? items : [{ description: '', qty: 1, price: 0, account_code: opts.defaultAccount }]).map((i) => Object.assign({}, i));
    const draw = () => {
      el.innerHTML = `<table class="tbl items-ed"><thead><tr><th style="width:44%">Uraian</th><th style="width:70px">Qty</th><th style="width:140px">Harga</th>${opts.accounts ? '<th>Akun</th>' : ''}<th class="num" style="width:120px">Jumlah</th><th></th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr data-i="${i}"><td><input class="input" data-k="description" value="${esc(r.description)}" placeholder="Uraian">${r.partner_service_id ? '<div class="tiny" style="color:var(--plum)">layanan mitra</div>' : ''}</td><td><input class="input" data-k="qty" type="number" min="0" step="any" value="${r.qty}"></td>
          <td><input class="input" data-k="price" data-money value="${F.num(r.price || 0)}"></td>
          ${opts.accounts ? `<td><select class="input" data-k="account_code">${opts.accounts.map(([c, l]) => `<option value="${c}" ${c === r.account_code ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td>` : ''}
          <td class="num" data-sum>${F.num(S.lineTotal(r))}</td><td><button class="del" data-del="${i}" title="Hapus baris">✕</button></td></tr>`).join('')}</tbody></table>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-add>+ Baris</button>${opts.accounts && DB.val('SELECT COUNT(*) FROM partner_services WHERE active=1') ? '<button class="btn sm" data-partner data-popbtn>+ Layanan mitra</button>' : ''}<span class="spacer"></span><div class="tot" data-tot></div></div>`;
      NK.ui.bindMoney(el); tot();
    };
    const tot = () => {
      const s = opts.accounts ? S.sums(rows) : { office: rows.reduce((a, r) => a + S.lineTotal(r), 0), fund: 0 }; s.total = s.office + s.fund;
      el.querySelector('[data-tot]').innerHTML = (s.fund ? `<span>Honorarium & jasa</span><b>${F.rp(s.office)}</b><span>Dana titipan</span><b>${F.rp(s.fund)}</b>` : '') + `<span class="big">Total</span><b class="big">${F.rp(s.total)}</b>`;
      if (opts.onChange) opts.onChange(s.total);
    };
    el.oninput = el.onchange = (e) => {
      const tr = e.target.closest('[data-i]'); if (!tr) return; const r = rows[Number(tr.dataset.i)]; const k = e.target.dataset.k;
      r[k] = k === 'price' ? F.parseNum(e.target.value) : k === 'qty' ? Number(e.target.value) || 0 : e.target.value;
      tr.querySelector('[data-sum]').textContent = F.num(S.lineTotal(r)); tot(); NK.ui.drawer.dirty = true;
    };
    el.onclick = (e) => {
      if (e.target.closest('[data-add]')) { rows.push({ description: '', qty: 1, price: 0, account_code: opts.defaultAccount }); draw(); }
      const pb = e.target.closest('[data-partner]');
      if (pb) NK.ui.popMenu(pb, DB.all('SELECT p.*, v.name vendor FROM partner_services p LEFT JOIN vendors v ON v.id=p.vendor_id WHERE p.active=1 ORDER BY p.name').map((p) => ({ label: `${p.name} · ${F.rpShort(p.price)} (${p.vendor || 'mitra'})`, onClick: () => { const blank = rows.length === 1 && !rows[0].description && !rows[0].price; if (blank) rows.pop(); rows.push({ description: p.name + (p.unit ? ' (' + p.unit + ')' : ''), qty: 1, price: p.price, account_code: p.account_code || '4-3000', partner_service_id: p.id }); draw(); } })));
      const d = e.target.closest('[data-del]'); if (d && rows.length > 1) { rows.splice(Number(d.dataset.del), 1); draw(); }
    };
    draw();
    return { get: () => rows.filter((r) => r.description.trim() || r.price), total: () => rows.reduce((a, r) => a + S.lineTotal(r), 0) };
  }
  NK.ui.itemsEditor = itemsEditor;
  const salesAccounts = () => DB.all("SELECT code,name,client_fund FROM accounts WHERE active=1 AND (type='pendapatan' OR client_fund=1) AND code<>'1-1300' ORDER BY client_fund, code").map((a) => [a.code, (a.client_fund ? 'Titipan · ' : '') + a.name]);
  const clientOpts = () => DB.all('SELECT id,name FROM clients ORDER BY name').map((c) => [c.id, c.name]);
  const jobOpts = (cid) => DB.all(`SELECT id, no || ' · ' || title t FROM jobs WHERE stage<>'batal' ${cid ? 'AND client_id=' + Number(cid) : ''} ORDER BY id DESC`).map((j) => [j.id, j.t]);
  const banks = (kinds) => DB.all(`SELECT * FROM bank_accounts WHERE COALESCE(active,1)=1 AND kind IN (${kinds.split(',').map((k) => `'${k}'`).join(',')}) ORDER BY kind DESC, COALESCE(invoice_default,0) DESC, id`);
  const bankLabel = (b) => [b.bank_name || b.name, b.number && b.number !== '-' ? b.number : '', '(' + b.kind + ')'].filter(Boolean).join(' ');
  NK.bankOptions = banks; NK.bankLabel = bankLabel;
  const safe = async (p, ok) => { try { const r = await p; if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'err'); throw e; } };

  // ---------- page ----------
  function render(el, param) {
    const [kind, id] = String(param || '').split('-');
    if (['penawaran', 'invoice', 'pembayaran', 'kwitansi', 'titipan'].includes(kind)) tab = kind;
    if (id && /^\d+$/.test(id)) setTimeout(() => (kind === 'penawaran' ? quoDrawer(Number(id)) : kind === 'invoice' ? invDrawer(Number(id)) : null), 0);
    const invs = DB.all(`SELECT i.*, c.name client, (SELECT COALESCE(SUM(qty*price),0) FROM invoice_items WHERE invoice_id=i.id) total,
      (SELECT COALESCE(SUM(amount),0) FROM payments WHERE invoice_id=i.id AND status='terverifikasi') paid FROM invoices i LEFT JOIN clients c ON c.id=i.client_id ORDER BY i.date DESC, i.id DESC`);
    invs.forEach((i) => { i.due = i.status === 'batal' ? 0 : Math.round(i.total - i.paid); i.over = S.invOverdue(i); });
    const pending = DB.val("SELECT COUNT(*) FROM payments WHERE status='menunggu verifikasi'");
    const quos = DB.all('SELECT q.*, c.name client FROM quotations q LEFT JOIN clients c ON c.id=q.client_id ORDER BY q.date DESC, q.id DESC');
    quos.forEach((q) => { q.total = S.quoTotal(q.id); q.eff = S.quoEffective(q); });
    const openQ = quos.filter((q) => ['terkirim', 'negosiasi', 'disetujui'].includes(q.eff));
    el.innerHTML = NK.app.pageHead('Penawaran & Tagihan', 'Penawaran → invoice → pembayaran → kwitansi. Dana titipan klien dipisahkan dari pendapatan kantor.',
      `<button class="btn" id="sQ">+ Penawaran</button><button class="btn primary" id="sI">+ Invoice</button>`) +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Piutang berjalan</div><div class="n">${F.rpShort(invs.reduce((a, i) => a + Math.max(0, i.due), 0))}</div><div class="d">${invs.filter((i) => i.due > 0).length} invoice</div></div>
        <div class="card kpi"><div class="l">Lewat jatuh tempo</div><div class="n" style="color:${invs.some((i) => i.over) ? 'var(--red)' : 'inherit'}">${F.rpShort(invs.filter((i) => i.over).reduce((a, i) => a + i.due, 0))}</div><div class="d">${invs.filter((i) => i.over).length} invoice</div></div>
        <div class="card kpi"><div class="l">Penawaran terbuka</div><div class="n">${F.rpShort(openQ.reduce((a, q) => a + q.total, 0))}</div><div class="d">${openQ.length} penawaran</div></div>
        <div class="card kpi"><div class="l">Bukti transfer menunggu</div><div class="n" style="color:${pending ? 'var(--amber)' : 'inherit'}">${pending}</div><div class="d">dari Portal Klien</div></div></div>
      <div class="tabs" id="sTabs"></div><div id="sBody" style="margin-top:14px"></div>`;
    NK.ui.tabs($('#sTabs'), [{ id: 'penawaran', label: 'Penawaran', count: openQ.length }, { id: 'invoice', label: 'Invoice', count: invs.filter((i) => i.due > 0).length }, { id: 'pembayaran', label: 'Pembayaran', count: pending || null, countClass: 'a' }, { id: 'kwitansi', label: 'Kwitansi' }, { id: 'titipan', label: 'Dana titipan' }],
      tab, (t) => { tab = t; NK.app.refresh(); });
    $('#sQ').onclick = () => quoDrawer(null);
    $('#sI').onclick = () => newInvDrawer({});
    const b = $('#sBody');
    if (tab === 'penawaran') quoTab(b, quos); else if (tab === 'invoice') invTab(b, invs); else if (tab === 'pembayaran') payTab(b); else if (tab === 'kwitansi') kwTab(b); else titipanTab(b);
  }

  function quoTab(b, rows) {
    b.innerHTML = '<div class="card"><div id="qT"></div></div>';
    NK.ui.dataTable($('#qT'), { rows, exportName: 'Penawaran', searchKeys: ['no', 'client', 'title'],
      filters: [{ key: 'eff', label: 'Status', options: Object.entries(S.QUO_STATUS).map(([k, v]) => [k, v[0]]).concat([['kedaluwarsa', 'Kedaluwarsa']]) }],
      columns: [{ key: 'no', label: 'No.', render: (r) => `<b class="mono">${esc(r.no)}</b>` }, { key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date },
        { key: 'client', label: 'Klien', render: (r) => `<b>${esc(r.client || '')}</b><div class="sub">${esc(r.title || '')}</div>` },
        { key: 'total', label: 'Nilai', num: true, render: (r) => F.num(r.total) }, { key: 'valid_until', label: 'Berlaku s.d.', render: (r) => F.tgl(r.valid_until), value: (r) => r.valid_until },
        { key: 'eff', label: 'Status', render: (r) => (r.eff === 'kedaluwarsa' ? tag('Kedaluwarsa', 'r') : tag(...S.QUO_STATUS[r.eff])), value: (r) => (S.QUO_STATUS[r.eff] || ['Kedaluwarsa'])[0] }],
      onRow: (r) => quoDrawer(r.id) });
  }
  function invTab(b, rows) {
    b.innerHTML = '<div class="card"><div id="iT"></div></div>';
    NK.ui.dataTable($('#iT'), { rows, exportName: 'Invoice', searchKeys: ['no', 'client', 'client_po_ref'],
      filters: [{ key: 'status', label: 'Status', options: Object.entries(S.INV_STATUS).map(([k, v]) => [k, v[0]]) }, { key: 'over', label: 'Jatuh tempo', options: [['1', 'Lewat jatuh tempo']], test: (r) => r.over }],
      columns: [{ key: 'no', label: 'No.', render: (r) => `<b class="mono">${esc(r.no)}</b>${r.client_po_ref ? `<div class="sub">PO ${esc(r.client_po_ref)}</div>` : ''}` },
        { key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date }, { key: 'client', label: 'Klien', render: (r) => `<b>${esc(r.client || '')}</b>` },
        { key: 'total', label: 'Total', num: true, render: (r) => F.num(r.total) }, { key: 'due', label: 'Sisa', num: true, render: (r) => (r.due > 0 ? `<b>${F.num(r.due)}</b>` : '<span class="muted">0</span>') },
        { key: 'due_date', label: 'Jatuh tempo', render: (r) => (r.due > 0 ? NK.ui.dueTag(r.due_date) : F.tgl(r.due_date)), value: (r) => r.due_date },
        { key: 'status', label: 'Status', render: (r) => tag(...S.INV_STATUS[r.status]), value: (r) => S.INV_STATUS[r.status][0] }],
      rowClass: (r) => (r.over ? 'warn' : ''), onRow: (r) => invDrawer(r.id) });
  }
  function payTab(b) {
    const rows = DB.all(`SELECT p.*, i.no inv_no, c.name client, r.id kw_id, r.no kw_no FROM payments p JOIN invoices i ON i.id=p.invoice_id LEFT JOIN clients c ON c.id=i.client_id LEFT JOIN receipts r ON r.payment_id=p.id ORDER BY (p.status='menunggu verifikasi') DESC, p.date DESC, p.id DESC`);
    b.innerHTML = '<div class="card"><div id="pT"></div></div>';
    NK.ui.dataTable($('#pT'), { rows, exportName: 'Pembayaran', searchKeys: ['inv_no', 'client', 'method', 'note'],
      filters: [{ key: 'status', label: 'Status', options: [['menunggu verifikasi', 'Menunggu verifikasi'], ['terverifikasi', 'Terverifikasi'], ['ditolak', 'Ditolak']] }],
      columns: [{ key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date }, { key: 'inv_no', label: 'Invoice', render: (r) => `<span class="mono">${esc(r.inv_no)}</span>` },
        { key: 'client', label: 'Klien' }, { key: 'method', label: 'Cara', render: (r) => esc(r.method) + (r.source === 'portal' ? ' ' + tag('portal', 'p') : '') }, { key: 'amount', label: 'Jumlah', num: true, render: (r) => F.num(r.amount) },
        { key: 'status', label: 'Status', render: (r) => tag(r.status, { terverifikasi: 'g', 'menunggu verifikasi': 'a', ditolak: 'r' }[r.status]) },
        { key: 'act', label: '', hideExport: true, sortable: false, render: (r) => `${r.proof_document_id ? `<button class="btn sm" data-proof="${r.proof_document_id}">Bukti</button> ` : ''}${r.status === 'menunggu verifikasi' && NK.auth.can('akuntansi') ? `<button class="btn sm primary" data-ok="${r.id}">Verifikasi</button> <button class="btn sm" data-no="${r.id}">Tolak</button>` : ''}${r.kw_id ? `<button class="btn sm" data-kw="${r.kw_id}">${esc(r.kw_no)}</button>` : ''}` }] });
    b.onclick = async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.proof) NK.files.open(Number(t.dataset.proof));
      if (t.dataset.kw) NK.docs.show(S.kwDoc(Number(t.dataset.kw)));
      if (t.dataset.ok) { const kw = await safe(DB.write('bukti transfer diverifikasi', () => S.verifyPayment(Number(t.dataset.ok))), 'Terverifikasi — kwitansi dibuat'); NK.app.refresh(); NK.docs.show(S.kwDoc(kw)); }
      if (t.dataset.no) { const reason = prompt('Alasan penolakan (dikirim ke klien):', 'Nominal/rekening tujuan tidak sesuai'); if (reason === null) return; await safe(DB.write('bukti transfer ditolak', () => S.rejectPayment(Number(t.dataset.no), reason)), 'Ditolak, klien diberi tahu'); NK.app.refresh(); }
    };
  }
  function kwTab(b) {
    const rows = DB.all('SELECT r.*, i.no inv_no FROM receipts r LEFT JOIN payments p ON p.id=r.payment_id LEFT JOIN invoices i ON i.id=p.invoice_id ORDER BY r.date DESC, r.id DESC');
    b.innerHTML = '<div class="card"><div id="kT"></div></div>';
    NK.ui.dataTable($('#kT'), { rows, exportName: 'Kwitansi', searchKeys: ['no', 'received_from', 'description', 'inv_no'],
      columns: [{ key: 'no', label: 'No.', render: (r) => `<b class="mono">${esc(r.no)}</b>` }, { key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date },
        { key: 'received_from', label: 'Diterima dari' }, { key: 'description', label: 'Untuk pembayaran', render: (r) => `<span class="small">${esc(r.description)}</span>` },
        { key: 'amount', label: 'Jumlah', num: true, render: (r) => F.num(r.amount) }, { key: 'meterai', label: 'e-Meterai', render: (r) => (r.meterai ? tag('Rp 10.000', 'b') : '—'), value: (r) => (r.meterai ? 'ya' : '') }],
      onRow: (r) => NK.docs.show(S.kwDoc(r.id)) });
  }
  function titipanTab(b) {
    const A = NK.acc.A;
    const bank = NK.acc.trustBalance(), lp = NK.acc.accountBalance(A.TITIPAN_PAJAK), ln = NK.acc.accountBalance(A.TITIPAN_PNBP);
    const open = DB.all("SELECT id FROM invoices WHERE status IN ('terbit','sebagian')").map((i) => NK.acc.invoiceSplit(i.id)).reduce((a, s) => a + s.fundDue, 0);
    const diff = bank - (lp + ln - open);
    const deps = DB.all("SELECT e.*, (SELECT SUM(debit) FROM journal_lines WHERE entry_id=e.id) amt, (SELECT account_code FROM journal_lines WHERE entry_id=e.id AND debit>0 LIMIT 1) acc FROM journal_entries e WHERE e.source='setoran' ORDER BY e.date DESC");
    const items = DB.all(`SELECT i.no, i.date, c.name client, it.description, it.qty*it.price v, it.account_code FROM invoice_items it JOIN invoices i ON i.id=it.invoice_id LEFT JOIN clients c ON c.id=i.client_id
      JOIN accounts a ON a.code=it.account_code WHERE a.client_fund=1 AND i.status<>'batal' ORDER BY i.date DESC`);
    b.innerHTML = `<div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi"><div class="l">Saldo rekening titipan</div><div class="n">${F.rpShort(bank)}</div><div class="d">${banks('titipan').length} rekening titipan</div></div>
      <div class="card kpi"><div class="l">Titipan pajak (BPHTB/PPh)</div><div class="n">${F.rpShort(lp)}</div><div class="d">belum disetor, termasuk yang belum dibayar klien</div></div>
      <div class="card kpi"><div class="l">Titipan PNBP</div><div class="n">${F.rpShort(ln)}</div></div>
      <div class="card kpi"><div class="l">Kontrol rekonsiliasi</div><div class="n" style="color:${diff ? 'var(--red)' : 'var(--green)'}">${diff ? F.rpShort(diff) : '✓ cocok'}</div><div class="d">saldo bank = titipan − bagian belum dibayar (${F.rpShort(open)})</div></div></div>
      <div class="grid g2" style="align-items:start"><div class="card"><div class="card-h"><h3>Setoran ke instansi</h3>${NK.auth.can('akuntansi') ? '<button class="btn sm primary" id="tDep" style="margin-left:auto">+ Catat setoran</button>' : ''}</div>
        <div class="list small">${deps.map((d) => `<div class="it"><div style="flex:1"><b>${esc(d.description)}</b><div class="tiny muted">${F.tgl(d.date)} · ${esc(d.ref || '')} · ${d.acc === A.TITIPAN_PNBP ? 'PNBP' : 'Pajak'}</div></div><b>${F.rp(d.amt)}</b></div>`).join('') || '<div class="muted">Belum ada setoran.</div>'}</div></div>
      <div class="card"><h3>Dana titipan yang ditagihkan</h3><div id="tiT" style="margin-top:8px"></div></div></div>`;
    NK.ui.dataTable($('#tiT'), { rows: items, exportName: 'Dana titipan klien', pageSize: 8, searchKeys: ['no', 'client', 'description'],
      columns: [{ key: 'no', label: 'Invoice', render: (r) => `<span class="mono">${esc(r.no)}</span>` }, { key: 'client', label: 'Klien', render: (r) => `${esc(r.client)}<div class="sub">${esc(r.description)}</div>` }, { key: 'v', label: 'Nilai', num: true, render: (r) => F.num(r.v) }] });
    const dep = $('#tDep');
    if (dep) dep.onclick = () => {
      const fields = [{ name: 'date', label: 'Tanggal setor', type: 'date', required: true, default: F.today() }, { name: 'account', label: 'Jenis', type: 'select', options: [[A.TITIPAN_PAJAK, 'Pajak (BPHTB / PPh) — saldo ' + F.rp(lp)], [A.TITIPAN_PNBP, 'PNBP — saldo ' + F.rp(ln)]] },
        { name: 'bank', label: 'Dibayar dari rekening', type: 'select', options: banks('titipan').map((x) => [x.account_code, bankLabel(x) + ' — saldo ' + F.rp(NK.acc.accountBalance(x.account_code))]) }, { name: 'amount', label: 'Jumlah', type: 'money', required: true }, { name: 'ref', label: 'Nomor bukti (NTPN / kode billing)', required: true }, { name: 'description', label: 'Keterangan', required: true, full: true, placeholder: 'mis. Setor BPHTB AJB … ke Bapenda' }];
      NK.ui.drawer.open({ title: 'Catat setoran dana titipan', body: `<div id="df">${NK.ui.formHTML(fields, { date: F.today() })}</div><p class="small muted" style="margin-top:10px">Jurnal: Dr titipan / Cr bank titipan. Setoran tidak boleh melebihi saldo rekening titipan.</p>`,
        footer: '<button class="btn primary" id="dS">Simpan</button>', onMount(bb, d) { NK.ui.bindMoney(bb); d.querySelector('#dS').onclick = async () => {
          const v = NK.ui.validate(bb.querySelector('#df'), fields, (v, fail) => { const amt = F.parseNum(v.amount); if (amt > NK.acc.accountBalance(v.bank)) fail('amount', 'Melebihi saldo rekening titipan ini'); if (amt > NK.acc.accountBalance(v.account)) fail('amount', 'Melebihi saldo titipan jenis ini'); }); if (!v) return;
          await safe(DB.write('setoran dana titipan', () => { NK.acc.postDeposit({ date: v.date, account: v.account, bank: v.bank, amount: F.parseNum(v.amount), ref: v.ref, description: v.description }); DB.log('mencatat setoran titipan', 'journal_entries', null, v.description + ' · ' + F.rp(F.parseNum(v.amount))); }), 'Setoran dicatat');
          NK.ui.drawer.close(); NK.app.refresh(); }; } });
    };
  }

  // ---------- quotation ----------
  function quoDrawer(id, preset) {
    const isNew = !id; const q = isNew ? Object.assign({ date: F.today(), valid_until: F.addDays(F.today(), 14), status: 'draft' }, preset) : DB.get('SELECT * FROM quotations WHERE id=?', [id]);
    if (!q) return;
    const locked = ['diterima'].includes(q.status);
    const fields = [{ name: 'client_id', label: 'Klien', type: 'select', required: true, placeholder: '— pilih klien —', options: clientOpts() }, { name: 'job_id', label: 'Pekerjaan (opsional)', type: 'select', placeholder: '—', options: jobOpts() },
      { name: 'title', label: 'Perihal', required: true, full: true }, { name: 'date', label: 'Tanggal', type: 'date', required: true }, { name: 'valid_until', label: 'Berlaku s.d.', type: 'date', required: true },
      { name: 'notes', label: 'Catatan (tampil di dokumen)', full: true }];
    let ed;
    NK.ui.drawer.open({ title: isNew ? 'Penawaran baru' : 'Penawaran ' + q.no, wide: true, headExtra: isNew ? '' : tag(...(S.QUO_STATUS[q.status] || ['?'])),
      body: `<div id="qf">${NK.ui.formHTML(fields, q)}</div><h3 style="margin:16px 0 8px">Rincian</h3><div id="qi"></div>
        ${!isNew ? `<div class="row small muted" style="margin-top:12px">Status: <select class="input" id="qSt" style="width:auto;padding:4px 8px" ${locked ? 'disabled' : ''}>${Object.entries(S.QUO_STATUS).filter(([k]) => k !== 'diterima' || locked).map(([k, v]) => `<option value="${k}" ${k === q.status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>${q.invoice_id ? `<a href="#/penjualan/invoice-${q.invoice_id}">→ lihat invoice</a>` : ''}</div>` : ''}`,
      footer: `${!isNew && q.status === 'draft' && NK.auth.can('hapus') ? '<button class="btn" id="qDel">Hapus</button>' : ''}${!isNew ? '<button class="btn" id="qView">Lihat / PDF</button>' : ''}<span class="spacer"></span>
        ${!isNew && !locked ? '<button class="btn" id="qSend">Kirim ke klien</button><button class="btn gold" id="qInv">Jadikan invoice</button>' : ''}${locked ? '' : '<button class="btn primary" id="qSave">Simpan</button>'}`,
      onMount(b, d) {
        ed = itemsEditor(b.querySelector('#qi'), isNew ? (preset && preset.items) : S.itemsOf('quotation_items', 'quotation_id', id), { accounts: salesAccounts(), defaultAccount: '4-1000' });
        if (locked) b.querySelectorAll('input,select,button').forEach((x) => (x.disabled = true));
        b.querySelector('[name=job_id]').onchange = (e) => { const j = e.target.value && DB.get('SELECT j.*, s.name svc FROM jobs j LEFT JOIN services s ON s.id=j.service_id WHERE j.id=?', [Number(e.target.value)]); if (j) { const t = b.querySelector('[name=title]'); if (!t.value) t.value = j.title + (j.subtitle ? ' — ' + j.subtitle : ''); if (j.client_id) b.querySelector('[name=client_id]').value = j.client_id; } };
        const save = async (extra) => {
          const v = NK.ui.validate(b.querySelector('#qf'), fields); if (!v) return null; const items = ed.get();
          if (!items.length) { toast('Tambahkan minimal satu baris', 'err'); return null; }
          v.client_id = Number(v.client_id); v.job_id = v.job_id ? Number(v.job_id) : null; if (b.querySelector('#qSt')) v.status = b.querySelector('#qSt').value;
          return safe(DB.write(isNew ? 'penawaran baru' : 'penawaran diperbarui', () => {
            let qid = id;
            if (isNew) qid = DB.insert('quotations', Object.assign(v, { no: NK.num.next('QUO', v.date).no, status: 'draft', created_at: F.nowStamp() }));
            else { DB.update('quotations', id, v); DB.run('DELETE FROM quotation_items WHERE quotation_id=?', [id]); }
            items.forEach((i) => DB.insert('quotation_items', { quotation_id: qid, description: i.description, qty: i.qty, price: i.price, account_code: i.account_code, partner_service_id: i.partner_service_id || null }));
            if (extra) extra(qid);
            DB.log(isNew ? 'membuat penawaran' : 'mengubah penawaran', 'quotations', qid, v.title + ' · ' + F.rp(S.sums(items).total));
            return qid;
          }));
        };
        const sv = d.querySelector('#qSave'); if (sv) sv.onclick = async () => { const qid = await save(); if (qid) { NK.ui.drawer.close(); toast('Penawaran disimpan', 'ok'); NK.app.refresh(); } };
        const sd = d.querySelector('#qSend'); if (sd) sd.onclick = async () => {
          const c = DB.get('SELECT * FROM clients WHERE id=?', [Number(b.querySelector('[name=client_id]').value)]);
          if (!c || !c.email) return toast('Klien belum punya email', 'err');
          const qid = await save((qid) => { const qq = DB.get('SELECT * FROM quotations WHERE id=?', [qid]); if (['draft'].includes(qq.status)) DB.run("UPDATE quotations SET status='terkirim' WHERE id=?", [qid]);
            DB.email(c.email, c.name, 'Penawaran ' + qq.no + ' — ' + qq.title, `Yth. ${c.name},\n\nTerlampir penawaran ${qq.no} untuk ${qq.title} senilai ${F.rp(S.quoTotal(qid))}, berlaku sampai ${F.tgl(qq.valid_until, 'long')}.\n${c.portal_enabled ? 'Anda dapat melihat dan menyetujui penawaran melalui Portal Klien.\n' : ''}\nSalam,\n${(DB.get('SELECT name FROM office WHERE id=1') || {}).name}`, 'penawaran', c.id);
            if (c.portal_enabled) DB.notify('klien', 'Penawaran baru ' + qq.no, qq.title, { client_id: c.id, link: '#/tagihan' }); });
          if (qid) { NK.ui.drawer.close(); toast('Penawaran dikirim (Outbox' + (c.portal_enabled ? ' + Portal' : '') + ')', 'ok'); NK.app.refresh(); }
        };
        const iv = d.querySelector('#qInv'); if (iv) iv.onclick = async () => {
          if (!(await NK.ui.confirm('Jadikan invoice?', 'Invoice baru diterbitkan dengan rincian yang sama dan langsung dijurnal (piutang). Penawaran ditandai “jadi invoice”.', { ok: 'Terbitkan' }))) return;
          let invId;
          const qid = await save((qid) => { const qq = DB.get('SELECT * FROM quotations WHERE id=?', [qid]);
            invId = S.createInvoice({ date: F.today(), due_date: F.addDays(F.today(), 14), client_id: qq.client_id, job_id: qq.job_id, quotation_id: qid, notes: qq.notes }, S.itemsOf('quotation_items', 'quotation_id', qid));
            DB.run("UPDATE quotations SET status='diterima', invoice_id=? WHERE id=?", [invId, qid]); });
          if (qid) { NK.ui.drawer.close(); tab = 'invoice'; NK.app.refresh(); invDrawer(invId); }
        };
        const vw = d.querySelector('#qView'); if (vw) vw.onclick = () => NK.docs.show(S.quoDoc(id));
        const del = d.querySelector('#qDel'); if (del) del.onclick = async () => { if (!(await NK.ui.confirm('Hapus penawaran?', 'Nomor penawaran tidak dipakai ulang.', { danger: true }))) return; await DB.write('penawaran dihapus', () => { DB.run('DELETE FROM quotations WHERE id=?', [id]); DB.log('menghapus penawaran', 'quotations', id, q.no); }); NK.ui.drawer.close(); NK.app.refresh(); };
      } });
  }

  // ---------- invoices ----------
  function newInvDrawer(preset) {
    const fields = [{ name: 'client_id', label: 'Klien', type: 'select', required: true, placeholder: '— pilih klien —', options: clientOpts() }, { name: 'job_id', label: 'Pekerjaan (opsional)', type: 'select', placeholder: '—', options: jobOpts() },
      { name: 'date', label: 'Tanggal', type: 'date', required: true }, { name: 'due_date', label: 'Jatuh tempo', type: 'date', required: true },
      { name: 'client_po_ref', label: 'Nomor PO klien (opsional)' }, { name: 'notes', label: 'Catatan', full: true }];
    let ed;
    NK.ui.drawer.open({ title: 'Invoice baru', wide: true, body: `<div id="nf">${NK.ui.formHTML(fields, Object.assign({ date: F.today(), due_date: F.addDays(F.today(), 14) }, preset))}</div><h3 style="margin:16px 0 8px">Rincian</h3><div id="ni"></div>
      <p class="small muted" style="margin-top:10px">Pilih akun “Titipan” untuk BPHTB, PPh, atau PNBP yang ditagihkan atas nama klien — dicatat sebagai kewajiban, bukan pendapatan.</p>`,
      footer: '<span class="spacer"></span><button class="btn primary" id="nS">Terbitkan invoice</button>',
      onMount(b, d) {
        ed = itemsEditor(b.querySelector('#ni'), preset.items, { accounts: salesAccounts(), defaultAccount: '4-1000' });
        b.querySelector('[name=job_id]').onchange = (e) => { const j = e.target.value && DB.get('SELECT * FROM jobs WHERE id=?', [Number(e.target.value)]); if (j && j.client_id) b.querySelector('[name=client_id]').value = j.client_id; if (j && j.value && ed.total() === 0) { ed = itemsEditor(b.querySelector('#ni'), [{ description: 'Honorarium ' + j.title.toLowerCase(), qty: 1, price: j.value, account_code: j.category === 'P' ? '4-2000' : j.category === 'U' ? '4-3000' : '4-1000' }], { accounts: salesAccounts(), defaultAccount: '4-1000' }); } };
        d.querySelector('#nS').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#nf'), fields, (v, fail) => { if (v.due_date < v.date) fail('due_date', 'Jatuh tempo sebelum tanggal invoice'); }); if (!v) return;
          const items = ed.get(); if (!items.length || !S.sums(items).total) return toast('Isi rincian invoice', 'err');
          v.client_id = Number(v.client_id); v.job_id = v.job_id ? Number(v.job_id) : null;
          const iid = await safe(DB.write('invoice diterbitkan', () => S.createInvoice(v, items)));
          NK.ui.drawer.close(); tab = 'invoice'; NK.app.refresh(); invDrawer(iid);
        };
      } });
  }
  NK.newInvoice = newInvDrawer;

  function invDrawer(id) {
    const inv = DB.get('SELECT i.*, c.name client, c.email, c.portal_enabled FROM invoices i LEFT JOIN clients c ON c.id=i.client_id WHERE i.id=?', [id]); if (!inv) return;
    const items = S.itemsOf('invoice_items', 'invoice_id', id); const s = S.sums(items); const r = NK.acc.receivable(id);
    const pays = DB.all('SELECT p.*, k.id kw_id, k.no kw_no FROM payments p LEFT JOIN receipts k ON k.payment_id=p.id WHERE p.invoice_id=? ORDER BY p.date, p.id', [id]);
    const editable = inv.status !== 'batal' && !pays.some((p) => p.status === 'terverifikasi');
    const canPay = NK.auth.can('akuntansi') || NK.auth.can('penjualan');
    NK.ui.drawer.open({ title: 'Invoice ' + inv.no, wide: true, headExtra: tag(...S.INV_STATUS[inv.status]) + (S.invOverdue(inv) ? ' ' + tag('lewat jatuh tempo', 'r') : ''),
      body: `<div class="kv" style="margin-bottom:14px"><span>Klien</span><span>${inv.client_id ? `<a href="#/klien/${inv.client_id}">${esc(inv.client)}</a>` : '—'}</span><span>Tanggal</span><span>${F.tgl(inv.date)}</span>
          <span>Jatuh tempo</span><span>${F.tgl(inv.due_date)}</span>${inv.client_po_ref ? `<span>PO klien</span><span>${esc(inv.client_po_ref)}</span>` : ''}${inv.job_id ? `<span>Pekerjaan</span><span><a href="#/pekerjaan/${inv.job_id}">buka</a></span>` : ''}</div>
        <div id="iItems"><table class="tbl"><thead><tr><th>Uraian</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead><tbody>${items.map((i) => `<tr><td>${esc(i.description)}${NK.acc.isClientFund(i.account_code) ? ' ' + tag('titipan', 'b') : ''}</td><td class="num">${F.num(i.qty)}</td><td class="num">${F.num(i.price)}</td><td class="num">${F.num(S.lineTotal(i))}</td></tr>`).join('')}</tbody></table>
          ${editable ? '<button class="btn sm" id="iEdit" style="margin-top:8px">Ubah rincian</button>' : ''}</div>
        <div class="tot" style="margin-top:12px">${s.fund ? `<span>Honorarium & jasa</span><b>${F.rp(s.office)}</b><span>Dana titipan</span><b>${F.rp(s.fund)}</b>` : ''}<span class="big">Total</span><b class="big">${F.rp(s.total)}</b><span>Dibayar</span><b>${F.rp(r.paid)}</b><span class="big">Sisa</span><b class="big" style="color:${r.due > 0 ? 'var(--red)' : 'var(--green)'}">${F.rp(r.due)}</b></div>
        <h3 style="margin:18px 0 8px">Pembayaran</h3><div class="list small">${pays.map((p) => `<div class="it"><div style="flex:1"><b>${F.rp(p.amount)}</b> · ${esc(p.method)} · ${F.tgl(p.date)} ${p.source === 'portal' ? tag('dari portal', 'p') : ''}<div class="tiny muted">${esc(p.note || '')}</div></div>
          ${tag(p.status, { terverifikasi: 'g', 'menunggu verifikasi': 'a', ditolak: 'r' }[p.status])}${p.proof_document_id ? `<button class="btn sm" data-proof="${p.proof_document_id}">Bukti</button>` : ''}${p.kw_id ? `<button class="btn sm" data-kw="${p.kw_id}">${esc(p.kw_no)}</button>` : ''}
          ${p.status === 'menunggu verifikasi' && NK.auth.can('akuntansi') ? `<button class="btn sm primary" data-ok="${p.id}">Verifikasi</button>` : ''}</div>`).join('') || '<div class="muted">Belum ada pembayaran.</div>'}</div>
        ${r.due > 0 && inv.status !== 'batal' && canPay ? `<div class="card" style="padding:12px;margin-top:12px;background:#fbfaf8"><b>Catat pembayaran</b><div class="form" id="pf" style="margin-top:8px">
          <div class="f"><label>Tanggal</label><input class="input" type="date" name="date" value="${F.today()}"></div><div class="f"><label>Jumlah</label><input class="input" name="amount" data-money value="${F.num(r.due)}"></div>
          <div class="f"><label>Cara bayar</label><select class="input" name="method">${S.METHODS.map((m) => `<option>${m}</option>`).join('')}</select></div>
          <div class="f"><label>Diterima di</label><select class="input" name="bank">${banks('operasional,kas').map((b) => `<option value="${b.id}" data-kind="${b.kind}" ${b.invoice_default ? 'selected' : ''}>${esc(bankLabel(b))}</option>`).join('')}</select></div>
          ${NK.acc.invoiceSplit(id).fundDue > 0 ? `<div class="f"><label>Bagian titipan (${F.rpShort(NK.acc.invoiceSplit(id).fundDue)}) masuk ke</label><select class="input" name="trust">${banks('titipan').map((b) => `<option value="${b.id}">${esc(bankLabel(b))}</option>`).join('')}</select></div>` : ''}
          <div class="f"><label>Catatan</label><input class="input" name="note" placeholder="mis. ref. transfer"></div></div>
          <div class="row" style="margin-top:8px"><span class="small muted">Bagian titipan otomatis masuk rekening titipan lebih dulu. Kwitansi dibuat otomatis.</span><span class="spacer"></span><button class="btn primary sm" id="pSave">Simpan pembayaran</button></div></div>` : ''}`,
      footer: `${editable && NK.auth.can('hapus') ? '<button class="btn" id="iCancel">Batalkan invoice</button>' : ''}<button class="btn" id="iView">Lihat / PDF</button><span class="spacer"></span>${r.due > 0 && inv.status !== 'batal' ? '<button class="btn" id="iMail">Kirim tagihan / pengingat</button>' : ''}`,
      onMount(b, d) {
        NK.ui.bindMoney(b);
        b.onclick = async (e) => {
          const t = e.target.closest('button'); if (!t) return;
          if (t.dataset.proof) NK.files.open(Number(t.dataset.proof));
          if (t.dataset.kw) NK.docs.show(S.kwDoc(Number(t.dataset.kw)));
          if (t.dataset.ok) { const kw = await safe(DB.write('bukti transfer diverifikasi', () => S.verifyPayment(Number(t.dataset.ok))), 'Terverifikasi'); NK.app.refresh(); invDrawer(id); NK.docs.show(S.kwDoc(kw)); }
        };
        const mSel = b.querySelector('#pf [name=method]'); if (mSel) mSel.onchange = () => { const bs = b.querySelector('#pf [name=bank]'); const want = mSel.value === 'Tunai' ? 'kas' : 'operasional'; const opt = [...bs.options].find((x) => x.dataset.kind === want && (want === 'kas' || x.defaultSelected)) || [...bs.options].find((x) => x.dataset.kind === want); if (opt) bs.value = opt.value; };
        const ps = b.querySelector('#pSave');
        if (ps) ps.onclick = async () => {
          const f = b.querySelector('#pf'); const tr = f.querySelector('[name=trust]'); const o = { date: f.querySelector('[name=date]').value, amount: F.parseNum(f.querySelector('[name=amount]').value), method: f.querySelector('[name=method]').value, note: f.querySelector('[name=note]').value, bank_account_id: Number(f.querySelector('[name=bank]').value) || null, trust_account_id: tr ? Number(tr.value) : null };
          const res = await safe(DB.write('pembayaran ' + inv.no, () => S.recordPayment(id, o)), 'Pembayaran dicatat — kwitansi dibuat');
          NK.app.refresh(); invDrawer(id); NK.docs.show(S.kwDoc(res.kw));
        };
        const ie = b.querySelector('#iEdit');
        if (ie) ie.onclick = () => {
          const box = b.querySelector('#iItems'); const ed = itemsEditor(box, items, { accounts: salesAccounts(), defaultAccount: '4-1000' });
          const sv = document.createElement('button'); sv.className = 'btn sm primary'; sv.textContent = 'Simpan rincian & jurnal ulang'; sv.style.marginTop = '8px'; box.appendChild(sv);
          sv.onclick = async () => { const it = ed.get(); if (!it.length) return; await safe(DB.write('rincian invoice diubah', () => { NK.acc.removeBySource('invoice', id); DB.run('DELETE FROM invoice_items WHERE invoice_id=?', [id]); it.forEach((i) => DB.insert('invoice_items', { invoice_id: id, description: i.description, qty: i.qty, price: i.price, account_code: i.account_code, partner_service_id: i.partner_service_id || null })); NK.acc.postInvoice(id); S.refreshInvoiceStatus(id); DB.log('mengubah rincian invoice', 'invoices', id, inv.no + ' · ' + F.rp(S.sums(it).total)); }), 'Invoice diperbarui'); NK.app.refresh(); invDrawer(id); };
        };
        d.querySelector('#iView').onclick = () => NK.docs.show(S.invDoc(id));
        const im = d.querySelector('#iMail');
        if (im) im.onclick = async () => {
          if (!inv.email) return toast('Klien belum punya email', 'err');
          await DB.write('tagihan dikirim', () => { DB.email(inv.email, inv.client, (S.invOverdue(inv) ? 'Pengingat: ' : 'Tagihan ') + inv.no, `Yth. ${inv.client},\n\nBerikut tagihan ${inv.no} tanggal ${F.tgl(inv.date, 'long')} dengan sisa ${F.rp(r.due)}, jatuh tempo ${F.tgl(inv.due_date, 'long')}.\n${(DB.get('SELECT bank_name,bank_acc,bank_holder FROM office WHERE id=1') || {}).bank_name ? 'Pembayaran dapat ditransfer ke ' + DB.val("SELECT bank_name || ' ' || bank_acc || ' a.n. ' || bank_holder FROM office WHERE id=1") + '.\n' : ''}${inv.portal_enabled ? 'Unggah bukti transfer melalui menu Tagihan di Portal Klien.\n' : ''}\nTerima kasih.`, 'tagihan', inv.client_id); DB.log('mengirim tagihan', 'invoices', id, inv.no); });
          toast('Email tagihan masuk Outbox', 'ok'); NK.app.refreshChrome();
        };
        const ic = d.querySelector('#iCancel');
        if (ic) ic.onclick = async () => { if (!(await NK.ui.confirm('Batalkan invoice ' + inv.no + '?', 'Jurnal piutang invoice ini dihapus. Nomor tidak dipakai ulang.', { danger: true, ok: 'Batalkan' }))) return; await safe(DB.write('invoice dibatalkan', () => { NK.acc.removeBySource('invoice', id); DB.run("UPDATE invoices SET status='batal', entry_id=NULL WHERE id=?", [id]); DB.run("UPDATE payments SET status='ditolak', note=COALESCE(note,'') || ' (invoice dibatalkan)' WHERE invoice_id=? AND status='menunggu verifikasi'", [id]); DB.log('membatalkan invoice', 'invoices', id, inv.no); }), 'Invoice dibatalkan'); NK.ui.drawer.close(); NK.app.refresh(); };
      } });
  }
  NK.invDrawer = invDrawer;

  NK.app.register('penjualan', { label: 'Penawaran & Tagihan', icon: 'bill', perm: 'penjualan', section: 'Keuangan', render,
    badge: () => DB.val("SELECT COUNT(*) FROM payments WHERE status='menunggu verifikasi'") || 0 });
})();
