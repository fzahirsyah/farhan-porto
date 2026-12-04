/* NotaKris — Purchase Order: vendors, PO draft → approval by the notary → goods received (expense / payable)
   → paid (bank), each step journaled automatically. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $ } = NK.ui; const DB = NK.db;
  const ST = { draft: ['Draf', ''], menunggu: ['Menunggu persetujuan', 'a'], disetujui: ['Disetujui', 'b'], diterima: ['Diterima · belum dibayar', 'p'], dibayar: ['Dibayar', 'g'], batal: ['Batal', ''] };
  let tab = 'po';
  const CATS = ['Website & domain/hosting', 'Virtual office / domisili', 'ATK & cetak', 'Pindai & arsip', 'Peralatan & elektronik', 'Mebel', 'Jasa profesional', 'Lainnya'];
  const renewTag = (d) => { if (!d) return ''; const n = F.daysFromToday(d); return n < 0 ? tag('perpanjangan lewat ' + -n + ' hr', 'r') : n <= 30 ? tag('perpanjang ' + (n ? n + ' hr lagi' : 'hari ini'), 'a') : `<span class="tiny muted">perpanjang ${F.tgl(d, 'dm')}</span>`; };
  const safe = async (p, ok) => { try { const r = await p; if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'err'); throw e; } };
  const expAccounts = () => DB.all("SELECT code,name FROM accounts WHERE active=1 AND (type='beban' OR code IN ('1-2100','1-1500')) AND code NOT IN ('5-1000','5-7000') ORDER BY code").map((a) => [a.code, a.code + ' · ' + a.name]);

  function poDoc(id) {
    const po = DB.get('SELECT p.*, v.name vendor, v.address, v.phone, v.npwp, u.name approver FROM purchase_orders p LEFT JOIN vendors v ON v.id=p.vendor_id LEFT JOIN users u ON u.id=p.approved_by WHERE p.id=?', [id]);
    const items = DB.all('SELECT * FROM po_items WHERE po_id=? ORDER BY id', [id]); const tot = NK.acc.poTotal(id);
    return { title: 'PURCHASE ORDER', no: po.no, to: { label: 'Kepada', lines: [po.vendor, po.address, po.phone, po.npwp ? 'NPWP ' + po.npwp : null] },
      meta: [['Tanggal', F.tgl(po.date)], ['Status', ST[po.status][0]], po.approved_at ? ['Disetujui', F.tgl(po.approved_at.slice(0, 10))] : null].filter(Boolean),
      head: ['No', 'Uraian', 'Qty', 'Harga (Rp)', 'Jumlah (Rp)'], numCols: [2, 3, 4], rows: items.map((i, n) => [n + 1, i.description, F.num(i.qty), F.num(i.price), F.num(Math.round(i.qty * i.price))]),
      totals: [['TOTAL', F.rp(tot), 1]], terbilang: F.terbilangRupiah(tot), notes: ['Mohon cantumkan nomor PO pada faktur/nota.', po.notes].filter(Boolean),
      sign: { date: po.date, title: po.approved_by ? 'Disetujui,' : 'Pemesan,', name: po.approver || undefined } };
  }

  function render(el, param) {
    const [k, id] = String(param || '').split('-');
    if (['po', 'vendor', 'mitra'].includes(k)) tab = k;
    if (k === 'po' && /^\d+$/.test(id || '')) setTimeout(() => poDrawer(Number(id)), 0);
    const pos = DB.all(`SELECT p.*, v.name vendor, (SELECT COALESCE(SUM(qty*price),0) FROM po_items WHERE po_id=p.id) total, (SELECT GROUP_CONCAT(description, '; ') FROM po_items WHERE po_id=p.id) items FROM purchase_orders p LEFT JOIN vendors v ON v.id=p.vendor_id ORDER BY p.date DESC, p.id DESC`);
    const waiting = pos.filter((p) => p.status === 'menunggu'); const unpaid = pos.filter((p) => p.status === 'diterima');
    const month = F.today().slice(0, 7);
    el.innerHTML = NK.app.pageHead('Purchase Order', 'Pembelian kantor dengan persetujuan notaris; penerimaan dan pembayaran dijurnal otomatis.', `<button class="btn" id="vAdd">+ Vendor</button><button class="btn primary" id="pAdd">+ PO</button>`) +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Menunggu persetujuan</div><div class="n" style="color:${waiting.length ? 'var(--amber)' : 'inherit'}">${waiting.length}</div><div class="d">${F.rpShort(waiting.reduce((a, p) => a + p.total, 0))}</div></div>
        <div class="card kpi"><div class="l">Utang vendor</div><div class="n">${F.rpShort(NK.acc.accountBalance('2-1100'))}</div><div class="d">${unpaid.length} PO diterima belum dibayar</div></div>
        <div class="card kpi"><div class="l">Pembelian bulan ini</div><div class="n">${F.rpShort(pos.filter((p) => p.date.startsWith(month) && p.status !== 'batal').reduce((a, p) => a + p.total, 0))}</div></div>
        <div class="card kpi"><div class="l">Perpanjangan ≤ 30 hari</div><div class="n" style="color:${renewSoon() ? 'var(--amber)' : 'inherit'}">${renewSoon()}</div><div class="d">hosting, domain, virtual office…</div></div></div>
      <div class="tabs" id="pTabs"></div><div class="card" style="margin-top:14px"><div id="pT"></div></div>`;
    NK.ui.tabs($('#pTabs'), [{ id: 'po', label: 'Purchase order', count: waiting.length || null, countClass: 'a' }, { id: 'vendor', label: 'Vendor' }, { id: 'mitra', label: 'Layanan mitra', count: unordered().length || null, countClass: 'a' }], tab, (t) => { tab = t; NK.app.refresh(); });
    $('#pAdd').onclick = () => poDrawer(null); $('#vAdd').onclick = () => vendorDrawer(null);
    if (tab === 'po') NK.ui.dataTable($('#pT'), { rows: pos, exportName: 'Purchase order', searchKeys: ['no', 'vendor', 'items'],
      filters: [{ key: 'status', label: 'Status', options: Object.entries(ST).map(([k, v]) => [k, v[0]]) }],
      columns: [{ key: 'no', label: 'No.', render: (r) => `<b class="mono">${esc(r.no)}</b>` }, { key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date },
        { key: 'vendor', label: 'Vendor', render: (r) => `<b>${esc(r.vendor || '')}</b><div class="sub">${esc((r.items || '').slice(0, 80))}</div>` },
        { key: 'total', label: 'Total', num: true, render: (r) => F.num(r.total) }, { key: 'status', label: 'Status', render: (r) => tag(...ST[r.status]), value: (r) => ST[r.status][0] }],
      onRow: (r) => poDrawer(r.id) });
    else if (tab === 'vendor') {
      const vs = DB.all("SELECT v.*, (SELECT COUNT(*) FROM purchase_orders WHERE vendor_id=v.id) n, (SELECT COALESCE(SUM(qty*price),0) FROM po_items i JOIN purchase_orders p ON p.id=i.po_id WHERE p.vendor_id=v.id AND p.status<>'batal') spend, (SELECT COUNT(*) FROM partner_services WHERE vendor_id=v.id AND active=1) svc FROM vendors v ORDER BY v.name");
      NK.ui.dataTable($('#pT'), { rows: vs, exportName: 'Vendor', searchKeys: ['name', 'address', 'npwp', 'category', 'website'],
        filters: [{ key: 'category', label: 'Kategori', options: CATS.map((c) => [c, c]) }, { key: 'is_partner', label: 'Mitra', options: [['1', 'Mitra layanan klien']], test: (r) => !!r.is_partner }],
        columns: [{ key: 'name', label: 'Vendor', render: (r) => `<b>${esc(r.name)}</b> ${r.is_partner ? tag('mitra', 'p') : ''}<div class="sub">${esc(r.category || 'Lainnya')}${r.website ? ' · ' + esc(r.website) : ''}</div>` }, { key: 'phone', label: 'Telepon' },
          { key: 'renewal_date', label: 'Perpanjangan', render: (r) => renewTag(r.renewal_date) + (r.renewal_note ? `<div class="sub">${esc(r.renewal_note)}</div>` : ''), value: (r) => r.renewal_date || '' },
          { key: 'svc', label: 'Layanan mitra', num: true }, { key: 'n', label: 'PO', num: true }, { key: 'spend', label: 'Total pembelian', num: true, render: (r) => F.num(r.spend) }], onRow: (r) => vendorDrawer(r) });
    } else partnerTab($('#pT'));
  }
  function renewSoon() { return DB.all('SELECT renewal_date FROM vendors WHERE renewal_date IS NOT NULL').filter((v) => F.daysFromToday(v.renewal_date) <= 30).length; }
  // partner items sold to clients (invoices) but not yet ordered from the partner
  function unordered() {
    return DB.all(`SELECT it.*, i.no inv_no, i.date inv_date, c.name client, p.name svc, p.cost, p.vendor_id, v.name vendor FROM invoice_items it JOIN invoices i ON i.id=it.invoice_id LEFT JOIN clients c ON c.id=i.client_id
      JOIN partner_services p ON p.id=it.partner_service_id LEFT JOIN vendors v ON v.id=p.vendor_id WHERE it.partner_po_id IS NULL AND i.status<>'batal' ORDER BY i.date`);
  }
  function partnerTab(el) {
    const sold = unordered(); const svc = DB.all('SELECT p.*, v.name vendor FROM partner_services p LEFT JOIN vendors v ON v.id=p.vendor_id ORDER BY p.active DESC, v.name, p.name');
    const byVendor = {}; sold.forEach((x) => (byVendor[x.vendor_id] = byVendor[x.vendor_id] || []).push(x));
    el.innerHTML = `<div class="notice info" style="margin-bottom:12px">Layanan mitra (virtual office, website, email bisnis, dll.) bisa ditambahkan ke penawaran/invoice klien lewat tombol <b>+ Layanan mitra</b>. Setelah ditagihkan, buat PO ke mitra dari sini — biaya dicatat ke akun 5-6500.</div>
      ${sold.length ? `<h3 style="margin-bottom:8px">Sudah ditagihkan ke klien, belum dipesan ke mitra</h3>${Object.values(byVendor).map((list) => `<div class="card" style="padding:12px;margin-bottom:10px"><div class="row"><b>${esc(list[0].vendor || 'Mitra')}</b><span class="spacer"></span><span class="small muted">biaya ${F.rp(list.reduce((s, x) => s + (x.cost || 0) * x.qty, 0))} · ditagih ${F.rp(list.reduce((s, x) => s + x.price * x.qty, 0))}</span><button class="btn sm primary" data-mkpo="${list[0].vendor_id}">Buat PO ke mitra</button></div>
        <div class="list small" style="margin-top:6px">${list.map((x) => `<div class="it"><div style="flex:1">${esc(x.svc)} · <span class="muted">${esc(x.client || '')} · ${esc(x.inv_no)}</span></div><span>${F.num(x.qty)} × ${F.num(x.cost || 0)}</span></div>`).join('')}</div></div>`).join('')}` : ''}
      <div class="card" style="margin-top:12px"><div id="psT"></div></div>`;
    NK.ui.dataTable(el.querySelector('#psT'), { rows: svc, exportName: 'Layanan mitra', searchKeys: ['name', 'vendor', 'description'], toolbar: '<button class="btn sm primary" id="psAdd">+ Layanan mitra</button>',
      columns: [{ key: 'name', label: 'Layanan', render: (r) => `<b>${esc(r.name)}</b>${r.active ? '' : ' ' + tag('nonaktif')}<div class="sub">${esc(r.description || '')}</div>` }, { key: 'vendor', label: 'Mitra' }, { key: 'unit', label: 'Satuan' },
        { key: 'price', label: 'Harga jual', num: true, render: (r) => F.num(r.price) }, { key: 'cost', label: 'Biaya', num: true, render: (r) => F.num(r.cost) }, { key: 'margin', label: 'Margin', num: true, render: (r) => F.num((r.price || 0) - (r.cost || 0)), value: (r) => (r.price || 0) - (r.cost || 0) }],
      onRow: (r) => serviceDrawer(r) });
    el.querySelector('#psAdd').onclick = () => serviceDrawer(null);
    el.querySelectorAll('[data-mkpo]').forEach((b) => (b.onclick = async () => {
      const vid = Number(b.dataset.mkpo); const list = byVendor[vid];
      const pid = await safe(DB.write('PO ke mitra dibuat', () => {
        const pid = DB.insert('purchase_orders', { no: NK.num.next('PO', F.today()).no, date: F.today(), vendor_id: vid, status: 'menunggu', expense_account: '5-6500', created_by: NK.session.id, notes: 'Layanan untuk klien: ' + [...new Set(list.map((x) => x.client))].join(', '), created_at: F.nowStamp() });
        list.forEach((x) => { DB.insert('po_items', { po_id: pid, description: `${x.svc} — ${x.client} (${x.inv_no})`, qty: x.qty, price: x.cost || 0 }); DB.run('UPDATE invoice_items SET partner_po_id=? WHERE id=?', [pid, x.id]); });
        DB.notify('kantor', 'PO menunggu persetujuan', 'Layanan mitra · ' + F.rp(NK.acc.poTotal(pid)), { link: '#/pembelian/po-' + pid });
        DB.log('membuat PO layanan mitra', 'purchase_orders', pid, list.length + ' item'); return pid;
      }), 'PO dibuat & diajukan');
      tab = 'po'; NK.app.refresh(); poDrawer(pid);
    }));
  }
  function serviceDrawer(r) {
    const isNew = !r; const fields = [{ name: 'name', label: 'Nama layanan', required: true, full: true }, { name: 'vendor_id', label: 'Mitra', type: 'select', required: true, placeholder: '— pilih —', options: DB.all('SELECT id,name FROM vendors ORDER BY is_partner DESC, name').map((v) => [v.id, v.name]) },
      { name: 'unit', label: 'Satuan', placeholder: 'mis. 1 tahun' }, { name: 'price', label: 'Harga jual ke klien', type: 'money', required: true }, { name: 'cost', label: 'Biaya dari mitra', type: 'money' },
      { name: 'account_code', label: 'Akun pendapatan', type: 'select', options: DB.all("SELECT code,name FROM accounts WHERE type='pendapatan' ORDER BY code").map((a) => [a.code, a.code + ' · ' + a.name]) },
      { name: 'description', label: 'Keterangan', full: true }, { name: 'active', label: 'Aktif', type: 'checkbox' }];
    NK.ui.drawer.open({ title: isNew ? 'Layanan mitra baru' : r.name, body: `<div id="sf">${NK.ui.formHTML(fields, Object.assign({ active: 1, account_code: '4-3000' }, r || {}))}</div>`, footer: '<span class="spacer"></span><button class="btn primary" id="sS">Simpan</button>',
      onMount(b, d) { NK.ui.bindMoney(b); d.querySelector('#sS').onclick = async () => { const v = NK.ui.validate(b.querySelector('#sf'), fields); if (!v) return; v.vendor_id = Number(v.vendor_id);
        await DB.write('layanan mitra disimpan', () => { const id = isNew ? DB.insert('partner_services', v) : (DB.update('partner_services', r.id, v), r.id); DB.run('UPDATE vendors SET is_partner=1 WHERE id=?', [v.vendor_id]); DB.log(isNew ? 'menambah layanan mitra' : 'mengubah layanan mitra', 'partner_services', id, v.name); });
        NK.ui.drawer.close(); toast('Disimpan', 'ok'); NK.app.refresh(); }; } });
  }

  function vendorDrawer(v) {
    const isNew = !v; const fields = [{ name: 'name', label: 'Nama vendor', required: true, full: true }, { name: 'category', label: 'Kategori', type: 'select', options: CATS.map((c) => [c, c]) }, { name: 'website', label: 'Situs web' },
      { name: 'address', label: 'Alamat', full: true }, { name: 'phone', label: 'Telepon' }, { name: 'email', label: 'Email', type: 'email' },
      { name: 'npwp', label: 'NPWP' }, { name: 'bank', label: 'Bank & nomor rekening' },
      { section: 'Langganan / perpanjangan' }, { name: 'renewal_date', label: 'Tanggal perpanjangan berikutnya', type: 'date', help: 'mis. hosting, domain, sewa virtual office' }, { name: 'renewal_note', label: 'Yang diperpanjang' },
      { name: 'is_partner', label: 'Mitra — layanannya bisa dijual ke klien', type: 'checkbox', full: true }, { name: 'notes', label: 'Catatan', type: 'textarea', rows: 2, full: true }];
    const hist = isNew ? [] : DB.all("SELECT p.*, (SELECT SUM(qty*price) FROM po_items WHERE po_id=p.id) total FROM purchase_orders p WHERE vendor_id=? ORDER BY date DESC LIMIT 8", [v.id]);
    const svcs = isNew ? [] : DB.all('SELECT * FROM partner_services WHERE vendor_id=? ORDER BY name', [v.id]);
    NK.ui.drawer.open({ title: isNew ? 'Vendor baru' : v.name, wide: !isNew, body: `<div id="vf">${NK.ui.formHTML(fields, Object.assign({ category: 'Lainnya' }, v || {}))}</div>
        ${svcs.length ? `<h3 style="margin:16px 0 6px">Layanan mitra</h3><div class="list small">${svcs.map((x) => `<div class="it"><div style="flex:1"><b>${esc(x.name)}</b> <span class="muted">${esc(x.unit || '')}</span></div><span>jual ${F.num(x.price)} · biaya ${F.num(x.cost || 0)}</span></div>`).join('')}</div>` : ''}
        ${hist.length ? `<h3 style="margin:16px 0 6px">Riwayat PO</h3><div class="list small">${hist.map((p) => `<a class="it" href="#/pembelian/po-${p.id}" style="text-decoration:none;color:inherit"><span class="mono">${esc(p.no)}</span><span class="muted">${F.tgl(p.date)}</span><span class="spacer"></span>${tag(...ST[p.status])}<b>${F.num(p.total || 0)}</b></a>`).join('')}</div>` : ''}`,
      footer: `${!isNew && v.renewal_date ? '<button class="btn" id="vRenew">Buat PO perpanjangan</button>' : ''}<span class="spacer"></span><button class="btn primary" id="vS">Simpan</button>`,
      onMount(b, d) {
        const rn = d.querySelector('#vRenew');
        if (rn) rn.onclick = async () => { const last = DB.get("SELECT p.id, p.expense_account FROM purchase_orders p WHERE vendor_id=? AND status<>'batal' ORDER BY date DESC LIMIT 1", [v.id]); const items = last ? DB.all('SELECT description, qty, price FROM po_items WHERE po_id=?', [last.id]) : [{ description: 'Perpanjangan ' + (v.renewal_note || 'layanan') + ' 1 tahun', qty: 1, price: 0 }];
          const pid = await DB.write('PO perpanjangan dibuat', () => { const pid = DB.insert('purchase_orders', { no: NK.num.next('PO', F.today()).no, date: F.today(), vendor_id: v.id, status: 'draft', expense_account: (last && last.expense_account) || '5-8000', created_by: NK.session.id, notes: 'Perpanjangan ' + (v.renewal_note || '') + ' — jatuh tempo ' + F.tgl(v.renewal_date), created_at: F.nowStamp() }); items.forEach((i) => DB.insert('po_items', { po_id: pid, description: i.description, qty: i.qty, price: i.price })); DB.log('membuat PO perpanjangan', 'purchase_orders', pid, v.name); return pid; });
          NK.ui.drawer.close(); tab = 'po'; NK.app.refresh(); poDrawer(pid); }; d.querySelector('#vS').onclick = async () => { const x = NK.ui.validate(b.querySelector('#vf'), fields); if (!x) return; await DB.write(isNew ? 'vendor baru' : 'vendor diperbarui', () => { const id = isNew ? DB.insert('vendors', x) : (DB.update('vendors', v.id, x), v.id); DB.log(isNew ? 'menambah vendor' : 'mengubah vendor', 'vendors', id, x.name); }); NK.ui.drawer.close(); toast('Disimpan', 'ok'); NK.app.refresh(); }; } });
  }

  function poDrawer(id) {
    const isNew = !id; const po = isNew ? { date: F.today(), status: 'draft', expense_account: '5-4000' } : DB.get('SELECT p.*, v.name vendor, a.name approver FROM purchase_orders p LEFT JOIN vendors v ON v.id=p.vendor_id LEFT JOIN users a ON a.id=p.approved_by WHERE p.id=?', [id]);
    if (!po) return;
    const editable = ['draft', 'menunggu'].includes(po.status);
    const fields = [{ name: 'vendor_id', label: 'Vendor', type: 'select', required: true, placeholder: '— pilih vendor —', options: DB.all('SELECT id,name FROM vendors ORDER BY name').map((v) => [v.id, v.name]) },
      { name: 'date', label: 'Tanggal', type: 'date', required: true }, { name: 'expense_account', label: 'Dibebankan ke akun', type: 'select', options: expAccounts(), full: true }, { name: 'notes', label: 'Catatan', full: true }];
    const canApprove = NK.auth.can('pembelian.setujui');
    let ed;
    const steps = [['Dibuat', po.created_at], ['Disetujui' + (po.approver ? ' · ' + po.approver : ''), po.approved_at], ['Diterima', po.received_at], ['Dibayar', po.paid_at]];
    NK.ui.drawer.open({ title: isNew ? 'PO baru' : 'PO ' + po.no, wide: true, headExtra: isNew ? '' : tag(...ST[po.status]),
      body: `${isNew ? '' : `<div class="tl h" style="display:flex;gap:0;margin:0 0 14px">${steps.map(([l, t]) => `<div class="st ${t ? 'done' : ''}" style="flex:1;padding:0"><div class="dt">${t ? '✓' : ''}</div><div><b style="font-size:12.5px">${esc(l)}</b><small>${t ? esc(String(t).slice(0, 10)) : ''}</small></div></div>`).join('')}</div>`}
        <div id="pf">${NK.ui.formHTML(fields, po)}</div><h3 style="margin:16px 0 8px">Barang / jasa</h3><div id="pi"></div>
        ${!isNew && po.status === 'disetujui' ? `<div class="notice info" style="margin-top:12px">Setelah barang/jasa diterima, klik <b>Terima barang</b> — jurnal: Dr ${esc(po.expense_account)} / Cr Utang usaha.</div>` : ''}`,
      footer: `${!isNew && ['draft', 'menunggu', 'disetujui'].includes(po.status) && NK.auth.can('hapus') ? '<button class="btn" id="pBatal">Batalkan</button>' : ''}${!isNew ? '<button class="btn" id="pView">Lihat / PDF</button>' : ''}<span class="spacer"></span>
        ${editable ? '<button class="btn" id="pSave">Simpan draf</button>' : ''}${(isNew || po.status === 'draft') ? '<button class="btn primary" id="pSubmit">Ajukan persetujuan</button>' : ''}
        ${po.status === 'menunggu' && canApprove ? '<button class="btn" id="pReject">Kembalikan</button><button class="btn primary" id="pApprove">Setujui</button>' : ''}
        ${po.status === 'disetujui' ? '<button class="btn primary" id="pRecv">Terima barang</button>' : ''}${po.status === 'diterima' && NK.auth.can('akuntansi') ? `<select class="input" id="pBank" style="width:auto">${(NK.bankOptions ? NK.bankOptions('operasional,kas') : []).map((x) => `<option value="${esc(x.account_code)}" ${x.invoice_default ? 'selected' : ''}>${esc(NK.bankLabel(x))}</option>`).join('')}</select><button class="btn primary" id="pPay">Catat pembayaran</button>` : ''}`,
      onMount(b, d) {
        ed = NK.ui.itemsEditor(b.querySelector('#pi'), isNew ? null : DB.all('SELECT * FROM po_items WHERE po_id=? ORDER BY id', [id]), {});
        if (!editable) b.querySelectorAll('#pf input,#pf select,#pi input,#pi select,#pi button').forEach((x) => (x.disabled = true));
        const save = (status, extra) => {
          const v = NK.ui.validate(b.querySelector('#pf'), fields); if (!v) return null; const items = ed.get(); if (!items.length) { toast('Tambahkan barang/jasa', 'err'); return null; }
          v.vendor_id = Number(v.vendor_id);
          return safe(DB.write('purchase order ' + (status || 'disimpan'), () => {
            let pid = id;
            if (isNew) pid = DB.insert('purchase_orders', Object.assign(v, { no: NK.num.next('PO', v.date).no, status: status || 'draft', created_by: NK.session.id, created_at: F.nowStamp() }));
            else { DB.update('purchase_orders', id, Object.assign(v, status ? { status } : {})); DB.run('DELETE FROM po_items WHERE po_id=?', [id]); }
            items.forEach((i) => DB.insert('po_items', { po_id: pid, description: i.description, qty: i.qty, price: i.price }));
            if (status === 'menunggu') { const p = DB.get('SELECT no FROM purchase_orders WHERE id=?', [pid]); DB.notify('kantor', 'PO menunggu persetujuan', p.no + ' · ' + F.rp(NK.acc.poTotal(pid)), { link: '#/pembelian/po-' + pid }); }
            DB.log(status === 'menunggu' ? 'mengajukan PO' : 'menyimpan PO', 'purchase_orders', pid, F.rp(NK.acc.poTotal(pid)));
            if (extra) extra(pid);
            return pid;
          }));
        };
        const act = async (label, fn, msg) => { await safe(DB.write(label, fn), msg); NK.ui.drawer.close(); NK.app.refresh(); };
        const on = (sel, f) => { const x = d.querySelector(sel); if (x) x.onclick = f; };
        on('#pSave', async () => { if (await save()) { NK.ui.drawer.close(); toast('PO disimpan', 'ok'); NK.app.refresh(); } });
        on('#pSubmit', async () => { if (await save('menunggu')) { NK.ui.drawer.close(); toast('PO diajukan ke notaris', 'ok'); NK.app.refresh(); } });
        on('#pApprove', () => act('PO disetujui', () => { DB.run("UPDATE purchase_orders SET status='disetujui', approved_by=?, approved_at=? WHERE id=?", [NK.session.id, F.nowStamp(), id]); if (po.created_by) DB.notify('kantor', 'PO disetujui', po.no, { user_id: po.created_by, link: '#/pembelian/po-' + id }); DB.log('menyetujui PO', 'purchase_orders', id, po.no); }, 'PO disetujui'));
        on('#pReject', async () => { const r = prompt('Alasan dikembalikan:', ''); if (r === null) return; act('PO dikembalikan', () => { DB.run("UPDATE purchase_orders SET status='draft', notes=TRIM(COALESCE(notes,'') || ' [Dikembalikan: ' || ? || ']') WHERE id=?", [r, id]); if (po.created_by) DB.notify('kantor', 'PO dikembalikan', po.no + ' · ' + r, { user_id: po.created_by, link: '#/pembelian/po-' + id }); DB.log('mengembalikan PO', 'purchase_orders', id, r); }, 'PO dikembalikan ke draf'); });
        on('#pRecv', () => act('PO diterima', () => { const dt = F.today(); DB.run("UPDATE purchase_orders SET status='diterima', received_at=? WHERE id=?", [dt, id]); NK.acc.postPOReceived(id, dt);
          const ven = DB.get('SELECT * FROM vendors WHERE id=?', [po.vendor_id]); if (ven && ven.renewal_date && F.daysFromToday(ven.renewal_date) <= 60) DB.run('UPDATE vendors SET renewal_date=? WHERE id=?', [F.addMonths(ven.renewal_date, 12), ven.id]);
          DB.log('menerima barang PO', 'purchase_orders', id, po.no); }, 'Barang diterima & dijurnal'));
        on('#pPay', () => act('PO dibayar', () => { const dt = F.today(); DB.run("UPDATE purchase_orders SET status='dibayar', paid_at=? WHERE id=?", [dt, id]); NK.acc.postPOPaid(id, dt, (d.querySelector('#pBank') || {}).value || null); DB.log('membayar vendor', 'purchase_orders', id, po.no + ' · ' + F.rp(NK.acc.poTotal(id))); }, 'Pembayaran vendor dijurnal'));
        on('#pBatal', async () => { if (await NK.ui.confirm('Batalkan PO ' + po.no + '?', 'PO tidak dapat diaktifkan lagi.', { danger: true })) act('PO dibatalkan', () => { DB.run("UPDATE purchase_orders SET status='batal' WHERE id=?", [id]); DB.log('membatalkan PO', 'purchase_orders', id, po.no); }, 'PO dibatalkan'); });
        on('#pView', () => NK.docs.show(poDoc(id)));
      } });
  }

  NK.app.register('pembelian', { label: 'Purchase Order', icon: 'po', perm: 'pembelian', section: 'Keuangan', render,
    badge: () => ((NK.auth.can('pembelian.setujui') ? DB.val("SELECT COUNT(*) FROM purchase_orders WHERE status='menunggu'") : 0) || 0) + renewSoon() });
})();
