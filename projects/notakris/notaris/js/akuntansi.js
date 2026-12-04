/* NotaKris — Akuntansi: profit & loss, balance sheet, trial balance, general ledger, journal (automatic + manual),
   bank statement import & reconciliation, period closing, chart of accounts. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db;
  let tab = 'laporan', rep = 'lr', from = null, to = null, ledgerAcc = '1-1200', jMonth = null, bankId = null;
  const TYPES = { aset: 'Aset', kewajiban: 'Kewajiban', ekuitas: 'Ekuitas', pendapatan: 'Pendapatan', beban: 'Beban' };
  const SRC = { invoice: 'Invoice', payment: 'Pembayaran', setoran: 'Setoran titipan', 'po-terima': 'PO diterima', 'po-bayar': 'PO dibayar', gaji: 'Gaji', manual: 'Manual', kas: 'Kas/bank', pajak: 'Pajak', ringkasan: 'Ringkasan (demo)', 'saldo-awal': 'Saldo awal', bank: 'Mutasi bank' };
  const safe = async (p, ok) => { try { const r = await p; if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'err'); throw e; } };
  const accOpts = () => DB.all('SELECT code,name FROM accounts WHERE active=1 ORDER BY code').map((a) => [a.code, a.code + ' · ' + a.name]);
  const money = (n) => (n < 0 ? '(' + F.num(-n) + ')' : F.num(n));

  function render(el, param) {
    if (['laporan', 'jurnal', 'buku', 'rekening', 'bank', 'periode', 'akun'].includes(param)) tab = param;
    const Y = F.today().slice(0, 4); from = from || Y + '-01-01'; to = to || F.today();
    const tb = NK.acc.trialOk();
    const cash = DB.all("SELECT account_code FROM bank_accounts WHERE kind IN ('operasional','kas')").reduce((a, c) => a + NK.acc.accountBalance(c.account_code), 0);
    const pl = profit(Y + '-01-01', F.today());
    const unmatched = DB.val('SELECT COUNT(*) FROM bank_transactions WHERE matched_entry_id IS NULL');
    el.innerHTML = NK.app.pageHead('Akuntansi', `Pembukuan berpasangan otomatis dari invoice, pembayaran, PO, dan gaji · neraca saldo ${tb.ok ? tag('seimbang', 'g') : tag('TIDAK seimbang', 'r')}`,
      `<button class="btn primary" id="jAdd">+ Jurnal manual</button>`) +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Kas & bank operasional</div><div class="n">${F.rpShort(cash)}</div></div>
        <div class="card kpi"><div class="l">Pendapatan ${Y}</div><div class="n">${F.rpShort(pl.rev)}</div></div>
        <div class="card kpi"><div class="l">Laba bersih ${Y}</div><div class="n" style="color:${pl.net < 0 ? 'var(--red)' : 'inherit'}">${F.rpShort(pl.net)}</div><div class="d">margin ${pl.rev ? Math.round((pl.net / pl.rev) * 100) : 0}%</div></div>
        <div class="card kpi"><div class="l">Mutasi bank belum cocok</div><div class="n" style="color:${unmatched ? 'var(--amber)' : 'inherit'}">${unmatched}</div></div></div>
      <div class="tabs" id="aTabs"></div><div id="aBody" style="margin-top:14px"></div>`;
    NK.ui.tabs($('#aTabs'), [{ id: 'laporan', label: 'Laporan' }, { id: 'jurnal', label: 'Jurnal' }, { id: 'buku', label: 'Buku besar' }, { id: 'rekening', label: 'Rekening bank' }, { id: 'bank', label: 'Rekonsiliasi bank', count: unmatched || null, countClass: 'a' }, { id: 'periode', label: 'Tutup buku' }, { id: 'akun', label: 'Daftar akun' }],
      tab, (t) => { tab = t; NK.app.refresh(); });
    $('#jAdd').onclick = () => manualDrawer();
    const b = $('#aBody');
    ({ laporan: reports, jurnal: journal, buku: ledger, rekening: bankAccounts, bank, periode: periods, akun: accounts })[tab](b);
  }
  function profit(a, b) {
    const rows = NK.acc.balances(a, b);
    const rev = rows.filter((r) => r.type === 'pendapatan').reduce((s, r) => s + r.balance, 0), exp = rows.filter((r) => r.type === 'beban').reduce((s, r) => s + r.balance, 0);
    return { rows, rev, exp, net: rev - exp };
  }

  // ---------- reports ----------
  function reports(b) {
    b.innerHTML = `<div class="card"><div class="toolbar row" style="margin-bottom:12px">
        ${[['lr', 'Laba rugi'], ['neraca', 'Neraca'], ['ns', 'Neraca saldo'], ['tren', 'Tren bulanan']].map(([k, l]) => `<button class="chip ${rep === k ? 'on' : ''}" data-rep="${k}">${l}</button>`).join('')}
        <span class="spacer"></span>${rep === 'lr' || rep === 'ns' ? `<label class="small muted">Dari</label><input type="date" class="input" id="rFrom" value="${from}" style="width:auto">` : ''}
        ${rep !== 'tren' ? `<label class="small muted">${rep === 'neraca' ? 'Per tanggal' : 's.d.'}</label><input type="date" class="input" id="rTo" value="${to}" style="width:auto">` : ''}
        <button class="btn sm" data-x="xlsx">⬇ Excel</button><button class="btn sm" data-x="pdf">⬇ PDF</button></div><div id="rOut"></div></div>`;
    $$('[data-rep]').forEach((x) => (x.onclick = () => { rep = x.dataset.rep; NK.app.refresh(); }));
    const rf = $('#rFrom'), rt = $('#rTo'); if (rf) rf.onchange = () => { from = rf.value; NK.app.refresh(); }; if (rt) rt.onchange = () => { to = rt.value; NK.app.refresh(); };
    let title = '', rows = [];
    const sec = (label, list, total, totalLabel) => { rows.push([label, '', '']); list.filter((r) => r.balance).forEach((r) => rows.push(['   ' + r.code + ' ' + r.name, r.balance, ''])); rows.push([totalLabel, '', total]); };
    if (rep === 'lr') {
      const p = profit(from, to); title = `Laporan laba rugi ${F.tgl(from)} – ${F.tgl(to)}`;
      sec('PENDAPATAN', p.rows.filter((r) => r.type === 'pendapatan'), p.rev, 'Jumlah pendapatan'); sec('BEBAN', p.rows.filter((r) => r.type === 'beban'), p.exp, 'Jumlah beban'); rows.push(['LABA (RUGI) BERSIH', '', p.net]);
    } else if (rep === 'neraca') {
      const all = NK.acc.balances(null, to); const g = (t) => all.filter((r) => r.type === t); const sum = (l) => l.reduce((s, r) => s + r.balance, 0);
      const p = profit(null, to); title = 'Neraca per ' + F.tgl(to);
      sec('ASET', g('aset'), sum(g('aset')), 'Jumlah aset');
      sec('KEWAJIBAN', g('kewajiban'), sum(g('kewajiban')), 'Jumlah kewajiban');
      rows.push(['EKUITAS', '', '']); g('ekuitas').filter((r) => r.balance).forEach((r) => rows.push(['   ' + r.code + ' ' + r.name, r.balance, ''])); rows.push(['   Laba berjalan (belum ditutup)', p.net, '']);
      rows.push(['Jumlah ekuitas', '', sum(g('ekuitas')) + p.net]); rows.push(['JUMLAH KEWAJIBAN & EKUITAS', '', sum(g('kewajiban')) + sum(g('ekuitas')) + p.net]);
      const diff = sum(g('aset')) - (sum(g('kewajiban')) + sum(g('ekuitas')) + p.net); if (diff) rows.push(['⚠ Selisih', '', diff]);
    } else if (rep === 'ns') {
      title = `Neraca saldo ${F.tgl(from)} – ${F.tgl(to)}`; const all = NK.acc.balances(from, to).filter((r) => r.d || r.c);
      $('#rOut').innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Akun</th><th>Jenis</th><th class="num">Debit</th><th class="num">Kredit</th></tr></thead><tbody>${all.map((r) => `<tr><td><span class="mono">${r.code}</span> ${esc(r.name)}${r.client_fund ? ' ' + tag('titipan', 'b') : ''}</td><td>${TYPES[r.type]}</td><td class="num">${F.num(r.d)}</td><td class="num">${F.num(r.c)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2"><b>Jumlah</b></td><td class="num"><b>${F.num(all.reduce((s, r) => s + r.d, 0))}</b></td><td class="num"><b>${F.num(all.reduce((s, r) => s + r.c, 0))}</b></td></tr></tfoot></table></div>`;
      bindX(title, ['Akun', 'Jenis', 'Debit', 'Kredit'], all.map((r) => [r.code + ' ' + r.name, TYPES[r.type], r.d, r.c])); return;
    } else {
      title = 'Tren 12 bulan'; const months = []; for (let i = 11; i >= 0; i--) months.push(F.addMonths(F.today().slice(0, 7) + '-01', -i).slice(0, 7));
      const data = months.map((m) => { const p = profit(m + '-01', F.addDays(F.addMonths(m + '-01', 1), -1)); return { m, rev: p.rev, exp: p.exp, net: p.net }; });
      const max = Math.max(1, ...data.map((d) => Math.max(d.rev, d.exp)));
      $('#rOut').innerHTML = `<div class="legend small muted" style="margin-bottom:8px"><span><i style="display:inline-block;width:10px;height:10px;background:var(--plum);border-radius:2px"></i> Pendapatan</span><span><i style="display:inline-block;width:10px;height:10px;background:var(--gold);border-radius:2px"></i> Beban</span></div>
        <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:8px;align-items:end;height:200px;border-bottom:1px solid var(--line)">${data.map((d) => `<div title="${F.bulanTahun(d.m)}: pendapatan ${F.rp(d.rev)}, beban ${F.rp(d.exp)}" style="display:flex;gap:2px;align-items:end;height:100%;justify-content:center"><div style="width:42%;height:${(d.rev / max) * 100}%;background:var(--plum);border-radius:3px 3px 0 0"></div><div style="width:42%;height:${(d.exp / max) * 100}%;background:var(--gold);border-radius:3px 3px 0 0"></div></div>`).join('')}</div>
        <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:8px;font-size:11px;color:var(--muted);text-align:center;margin-top:4px">${data.map((d) => `<div>${F.BLN[Number(d.m.slice(5)) - 1]}</div>`).join('')}</div>
        <div class="tbl-wrap" style="margin-top:14px"><table class="tbl"><thead><tr><th>Bulan</th><th class="num">Pendapatan</th><th class="num">Beban</th><th class="num">Laba bersih</th></tr></thead><tbody>${data.map((d) => `<tr><td>${F.bulanTahun(d.m)}</td><td class="num">${F.num(d.rev)}</td><td class="num">${F.num(d.exp)}</td><td class="num"><b>${money(d.net)}</b></td></tr>`).join('')}</tbody></table></div>`;
      bindX(title, ['Bulan', 'Pendapatan', 'Beban', 'Laba bersih'], data.map((d) => [F.bulanTahun(d.m), d.rev, d.exp, d.net])); return;
    }
    $('#rOut').innerHTML = `<div class="letter" style="max-width:760px;margin:0 auto"><h2>${esc(title)}</h2><div class="small" style="text-align:center;margin-bottom:14px">${esc((DB.get('SELECT name FROM office WHERE id=1') || {}).name || '')}</div>
      <table class="tbl"><tbody>${rows.map(([a, x, y]) => { const head = x === '' && y === ''; const total = x === '' && y !== ''; return `<tr${head ? ' style="background:#fbfaf8"' : ''}><td${head || total ? ' style="font-weight:800"' : ''}>${esc(a)}</td><td class="num">${x === '' ? '' : money(x)}</td><td class="num"${total ? ' style="font-weight:800;border-top:1px solid var(--ink)"' : ''}>${y === '' ? '' : money(y)}</td></tr>`; }).join('')}</tbody></table></div>`;
    bindX(title, ['Keterangan', 'Rincian', 'Jumlah'], rows);
  }
  function bindX(title, head, rows) { $$('[data-x]').forEach((x) => (x.onclick = () => NK.exp.download(x.dataset.x, title, head, rows, { title }))); }

  // ---------- journal ----------
  function journal(b) {
    jMonth = jMonth || F.today().slice(0, 7);
    const months = DB.all("SELECT DISTINCT substr(date,1,7) m FROM journal_entries ORDER BY m DESC").map((r) => r.m); if (!months.includes(jMonth)) months.unshift(jMonth);
    const es = DB.all(`SELECT e.*, (SELECT SUM(debit) FROM journal_lines WHERE entry_id=e.id) amt, (SELECT GROUP_CONCAT(account_code || CASE WHEN debit>0 THEN ' D ' ELSE ' K ' END || (debit+credit), '|') FROM journal_lines WHERE entry_id=e.id) lines FROM journal_entries e WHERE substr(e.date,1,7)=? ORDER BY e.date DESC, e.id DESC`, [jMonth]);
    const names = Object.fromEntries(DB.all('SELECT code,name FROM accounts').map((a) => [a.code, a.name]));
    b.innerHTML = `<div class="card"><div class="row" style="margin-bottom:10px"><select class="input" id="jM" style="width:auto">${months.map((m) => `<option value="${m}" ${m === jMonth ? 'selected' : ''}>${F.bulanTahun(m)}</option>`).join('')}</select>${NK.acc.periodClosed(jMonth + '-01') ? tag('periode ditutup', 'r') : ''}</div><div id="jT"></div></div>`;
    $('#jM').onchange = (e) => { jMonth = e.target.value; NK.app.refresh(); };
    NK.ui.dataTable($('#jT'), { rows: es, exportName: 'Jurnal ' + jMonth, searchKeys: ['ref', 'description', 'lines'], filters: [{ key: 'source', label: 'Sumber', options: Object.entries(SRC) }],
      columns: [{ key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date }, { key: 'ref', label: 'Ref', render: (r) => `<span class="mono">${esc(r.ref || '')}</span>` },
        { key: 'description', label: 'Keterangan', render: (r) => `<b>${esc(r.description)}</b><div class="sub">${(r.lines || '').split('|').map((l) => { const [c, dk, v] = l.split(' '); return `${dk === 'D' ? '' : '&nbsp;&nbsp;&nbsp;&nbsp;'}${esc(c)} ${esc(names[c] || '')} <b>${dk}</b> ${F.num(Number(v))}`; }).join('<br>')}</div>`, value: (r) => r.description },
        { key: 'source', label: 'Sumber', render: (r) => tag(SRC[r.source] || r.source, r.manual ? 'a' : ''), value: (r) => SRC[r.source] || r.source }, { key: 'amt', label: 'Jumlah', num: true, render: (r) => F.num(r.amt) }],
      onRow: (r) => (r.manual ? manualDrawer(r.id) : null) });
  }
  function manualDrawer(id) {
    const e = id ? DB.get('SELECT * FROM journal_entries WHERE id=?', [id]) : { date: F.today() };
    let lines = id ? DB.all('SELECT account_code account, debit, credit FROM journal_lines WHERE entry_id=?', [id]) : [{ account: '5-9000', debit: 0, credit: 0 }, { account: '1-1200', debit: 0, credit: 0 }];
    const locked = id && NK.acc.periodClosed(e.date); const opts = accOpts();
    NK.ui.drawer.open({ title: id ? 'Jurnal manual ' + (e.ref || '') : 'Jurnal manual', wide: true,
      body: `${locked ? '<div class="notice warn" style="margin-bottom:10px">Periode sudah ditutup — jurnal tidak dapat diubah.</div>' : ''}<div class="form" id="mf"><div class="f"><label>Tanggal</label><input class="input" type="date" name="date" value="${e.date}"></div><div class="f"><label>Nomor bukti</label><input class="input" name="ref" value="${esc(e.ref || '')}" placeholder="mis. BK/2026/10/015"></div>
        <div class="f full"><label>Keterangan</label><input class="input" name="description" value="${esc(e.description || '')}"></div></div><div id="ml" style="margin-top:12px"></div>
        <p class="small muted" style="margin-top:10px">Jurnal otomatis (invoice, pembayaran, PO, gaji) tidak perlu dicatat manual. Gunakan untuk penyesuaian, penyusutan, prive, atau biaya kas kecil.</p>`,
      footer: `${id && !locked && NK.auth.can('hapus') ? '<button class="btn" id="mDel">Hapus</button>' : ''}<span class="spacer"></span>${locked ? '' : '<button class="btn primary" id="mS">Simpan jurnal</button>'}`,
      onMount(b, d) {
        const draw = () => {
          const td = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0), tc = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
          b.querySelector('#ml').innerHTML = `<table class="tbl items-ed"><thead><tr><th>Akun</th><th style="width:150px">Debit</th><th style="width:150px">Kredit</th><th></th></tr></thead><tbody>${lines.map((l, i) => `<tr data-i="${i}"><td><select class="input" data-k="account">${opts.map(([c, n]) => `<option value="${c}" ${c === l.account ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></td><td><input class="input" data-k="debit" data-money value="${l.debit ? F.num(l.debit) : ''}"></td><td><input class="input" data-k="credit" data-money value="${l.credit ? F.num(l.credit) : ''}"></td><td><button class="del" data-del="${i}">✕</button></td></tr>`).join('')}</tbody>
            <tfoot><tr><td><button class="btn sm" data-add>+ Baris</button></td><td class="num"><b>${F.num(td)}</b></td><td class="num"><b>${F.num(tc)}</b></td><td>${td === tc && td ? '<span style="color:var(--green)">✓</span>' : '<span style="color:var(--red)">≠</span>'}</td></tr></tfoot></table>`;
          NK.ui.bindMoney(b.querySelector('#ml')); if (locked) b.querySelectorAll('input,select,#ml button').forEach((x) => (x.disabled = true));
        };
        draw();
        b.querySelector('#ml').addEventListener('change', (ev) => { const tr = ev.target.closest('[data-i]'); if (!tr) return; const l = lines[Number(tr.dataset.i)]; const k = ev.target.dataset.k; l[k] = k === 'account' ? ev.target.value : F.parseNum(ev.target.value); if (k === 'debit' && l.debit) l.credit = 0; if (k === 'credit' && l.credit) l.debit = 0; draw(); });
        b.querySelector('#ml').addEventListener('click', (ev) => { if (ev.target.closest('[data-add]')) { lines.push({ account: '1-1200', debit: 0, credit: 0 }); draw(); } const x = ev.target.closest('[data-del]'); if (x && lines.length > 2) { lines.splice(Number(x.dataset.del), 1); draw(); } });
        const s = d.querySelector('#mS');
        if (s) s.onclick = async () => {
          const f = b.querySelector('#mf'); const v = { date: f.querySelector('[name=date]').value, ref: f.querySelector('[name=ref]').value.trim(), description: f.querySelector('[name=description]').value.trim() };
          if (!v.date || !v.description) return toast('Isi tanggal dan keterangan', 'err');
          await safe(DB.write('jurnal manual', () => { if (id) DB.run('DELETE FROM journal_entries WHERE id=?', [id]); const nid = NK.acc.post(Object.assign(v, { source: 'manual', manual: 1, lines })); if (!nid) throw new Error('Isi nilai debit/kredit'); DB.log(id ? 'mengubah jurnal manual' : 'mencatat jurnal manual', 'journal_entries', nid, v.description); }), 'Jurnal disimpan');
          NK.ui.drawer.close(); NK.app.refresh();
        };
        const del = d.querySelector('#mDel');
        if (del) del.onclick = async () => { if (!(await NK.ui.confirm('Hapus jurnal?', esc(e.description), { danger: true }))) return; await safe(DB.write('jurnal dihapus', () => { DB.run('DELETE FROM journal_entries WHERE id=?', [id]); DB.log('menghapus jurnal manual', 'journal_entries', id, e.description); })); NK.ui.drawer.close(); NK.app.refresh(); };
      } });
  }

  // ---------- ledger ----------
  function ledger(b) {
    const acc = DB.get('SELECT * FROM accounts WHERE code=?', [ledgerAcc]) || {};
    const debitNormal = ['aset', 'beban'].includes(acc.type);
    const open = DB.get('SELECT COALESCE(SUM(l.debit),0) d, COALESCE(SUM(l.credit),0) c FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_code=? AND e.date<?', [ledgerAcc, from]);
    let bal = debitNormal ? open.d - open.c : open.c - open.d; const opening = bal;
    const rows = DB.all('SELECT e.date, e.ref, e.description, e.source, l.debit, l.credit FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_code=? AND e.date>=? AND e.date<=? ORDER BY e.date, e.id', [ledgerAcc, from, to])
      .map((r) => { bal += debitNormal ? r.debit - r.credit : r.credit - r.debit; return Object.assign(r, { bal }); });
    b.innerHTML = `<div class="card"><div class="row" style="margin-bottom:12px"><select class="input" id="lA" style="width:auto">${accOpts().map(([c, n]) => `<option value="${c}" ${c === ledgerAcc ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <input type="date" class="input" id="lF" value="${from}" style="width:auto"><span>–</span><input type="date" class="input" id="lT" value="${to}" style="width:auto"><span class="spacer"></span><span class="small muted">Saldo awal <b>${money(opening)}</b> · saldo akhir <b>${money(bal)}</b></span></div><div id="lTbl"></div></div>`;
    $('#lA').onchange = (e) => { ledgerAcc = e.target.value; NK.app.refresh(); }; $('#lF').onchange = (e) => { from = e.target.value; NK.app.refresh(); }; $('#lT').onchange = (e) => { to = e.target.value; NK.app.refresh(); };
    NK.ui.dataTable($('#lTbl'), { rows, exportName: 'Buku besar ' + ledgerAcc, exportTitle: `Buku besar ${ledgerAcc} ${acc.name || ''} (${from} – ${to})`, searchKeys: ['ref', 'description'], pageSize: 50, initialSort: { key: 'date', dir: 1 },
      columns: [{ key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date }, { key: 'ref', label: 'Ref', render: (r) => `<span class="mono">${esc(r.ref || '')}</span>` }, { key: 'description', label: 'Keterangan' },
        { key: 'debit', label: 'Debit', num: true, render: (r) => (r.debit ? F.num(r.debit) : '') }, { key: 'credit', label: 'Kredit', num: true, render: (r) => (r.credit ? F.num(r.credit) : '') }, { key: 'bal', label: 'Saldo', num: true, render: (r) => `<b>${money(r.bal)}</b>`, sortable: false }] });
  }

  // ---------- bank accounts ----------
  const KINDS = { operasional: ['Operasional', 'b', '1-12', 'Bank operasional'], titipan: ['Titipan klien', 'p', '1-13', 'Bank titipan klien'], kas: ['Kas', '', '1-11', 'Kas'] };
  function bankAccounts(b) {
    const rows = DB.all('SELECT b.*, (SELECT MAX(date) FROM bank_transactions t WHERE t.bank_account_id=b.id) last_tx, (SELECT COUNT(*) FROM bank_transactions t WHERE t.bank_account_id=b.id AND t.matched_entry_id IS NULL) unmatched FROM bank_accounts b ORDER BY COALESCE(active,1) DESC, kind, id')
      .map((r) => Object.assign(r, { bal: NK.acc.accountBalance(r.account_code), active: r.active === null || r.active === undefined ? 1 : r.active }));
    b.innerHTML = `<div class="notice info" style="margin-bottom:12px">Setiap rekening punya akun buku besar sendiri. Dana klien (BPHTB, PPh, PNBP) wajib di rekening jenis <b>titipan</b> — terpisah dari rekening operasional kantor.</div><div class="card"><div id="rbT"></div></div>`;
    NK.ui.dataTable($('#rbT'), { rows, exportName: 'Rekening bank', noSearch: true, toolbar: NK.auth.can('akuntansi') ? '<button class="btn sm primary" id="rbAdd">+ Rekening</button>' : '',
      columns: [{ key: 'name', label: 'Rekening', render: (r) => `<b>${esc(r.bank_name || r.name)}</b> ${r.invoice_default ? tag('di invoice', 'g') : ''}${r.active ? '' : ' ' + tag('nonaktif', '')}<div class="sub mono">${esc(r.number || '-')}${r.holder ? ' · a.n. ' + esc(r.holder) : ''}${r.branch ? ' · ' + esc(r.branch) : ''}</div>` },
        { key: 'kind', label: 'Jenis', render: (r) => tag(...(KINDS[r.kind] || [r.kind, '']).slice(0, 2)), value: (r) => (KINDS[r.kind] || [r.kind])[0] }, { key: 'account_code', label: 'Akun', render: (r) => `<span class="mono" style="white-space:nowrap">${esc(r.account_code)}</span>` },
        { key: 'bal', label: 'Saldo buku', num: true, render: (r) => `<b>${money(r.bal)}</b>` }, { key: 'last_tx', label: 'Mutasi terakhir', render: (r) => (r.last_tx ? F.tgl(r.last_tx) + (r.unmatched ? ' ' + tag(r.unmatched + ' belum cocok', 'a') : '') : '—'), value: (r) => r.last_tx || '' }],
      onRow: (r) => (NK.auth.can('akuntansi') ? bankDrawer(r) : null) });
    const add = $('#rbAdd'); if (add) add.onclick = () => bankDrawer(null);
  }
  function nextCode(prefix) {
    const used = DB.all('SELECT code FROM accounts WHERE code LIKE ?', [prefix + '%']).map((r) => Number(r.code.replace('-', '')));
    let n = Number((prefix + '00').replace('-', '')); while (used.includes(n)) n += 10;
    const s = String(n); return s[0] + '-' + s.slice(1);
  }
  function bankDrawer(r) {
    const isNew = !r; r = r || { kind: 'operasional', active: 1 };
    const fields = [{ name: 'bank_name', label: 'Bank', required: true, placeholder: 'mis. Bank Mandiri' }, { name: 'number', label: 'Nomor rekening', required: true }, { name: 'holder', label: 'Atas nama' }, { name: 'branch', label: 'Cabang' },
      { name: 'kind', label: 'Jenis', type: 'select', options: Object.entries(KINDS).map(([k, v]) => [k, v[0]]), readonly: !isNew },
      { name: 'invoice_default', label: 'Tampilkan di invoice & portal klien (rekening utama penerimaan)', type: 'checkbox', full: true }, { name: 'active', label: 'Aktif', type: 'checkbox' }, { name: 'notes', label: 'Catatan', full: true }]
      .concat(isNew ? [{ section: 'Saldo awal (opsional)' }, { name: 'opening', label: 'Saldo awal', type: 'money' }, { name: 'opening_date', label: 'Per tanggal', type: 'date' }] : []);
    const bal = isNew ? 0 : NK.acc.accountBalance(r.account_code);
    NK.ui.drawer.open({ title: isNew ? 'Rekening baru' : (r.bank_name || r.name), body: `<div id="bf">${NK.ui.formHTML(fields, Object.assign({ holder: (DB.get('SELECT notary_name FROM office WHERE id=1') || {}).notary_name, opening_date: F.today() }, r))}</div>
        <p class="small muted" style="margin-top:10px">${isNew ? 'Akun buku besar dibuat otomatis (Operasional 1-12xx, Titipan 1-13xx, Kas 1-11xx). Saldo awal dijurnal lawan Modal notaris (operasional/kas) atau Titipan pajak klien (titipan).' : `Akun <span class="mono">${esc(r.account_code)}</span> · saldo ${F.rp(bal)}. Rekening hanya bisa dinonaktifkan bila saldonya nol.`}</p>`,
      footer: '<span class="spacer"></span><button class="btn primary" id="bS">Simpan</button>',
      onMount(bb, d) { NK.ui.bindMoney(bb); d.querySelector('#bS').onclick = async () => {
        const v = NK.ui.validate(bb.querySelector('#bf'), fields, (v, fail) => { if (!isNew && !v.active && bal) fail('active', 'Saldo belum nol'); if (v.invoice_default && (isNew ? v.kind : r.kind) !== 'operasional') fail('invoice_default', 'Hanya rekening operasional'); }); if (!v) return;
        await safe(DB.write(isNew ? 'rekening bank baru' : 'rekening bank diperbarui', () => {
          const row = { bank_name: v.bank_name, number: v.number || '-', holder: v.holder || null, branch: v.branch || null, invoice_default: v.invoice_default, active: v.active, notes: v.notes || null, name: v.bank_name + (v.number ? ' ' + v.number : '') };
          if (v.invoice_default) DB.run('UPDATE bank_accounts SET invoice_default=0');
          let id = r.id;
          if (isNew) {
            const k = KINDS[v.kind]; const code = nextCode(k[2]);
            DB.insert('accounts', { code, name: `${k[3]} — ${v.bank_name}${v.number ? ' ' + v.number : ''}`, type: 'aset', client_fund: v.kind === 'titipan' ? 1 : 0, note: v.kind === 'titipan' ? 'Rekening terpisah, hanya untuk dana klien' : null });
            id = DB.insert('bank_accounts', Object.assign(row, { kind: v.kind, account_code: code }));
            if (v.opening) NK.acc.post({ date: v.opening_date || F.today(), ref: 'SALDO AWAL', description: 'Saldo awal ' + row.name, source: 'saldo-awal', manual: 1, lines: [{ account: code, debit: v.opening }, { account: v.kind === 'titipan' ? '2-1200' : '3-1000', credit: v.opening }] });
          } else { DB.update('bank_accounts', r.id, row); DB.run('UPDATE accounts SET active=? WHERE code=?', [v.active, r.account_code]); }
          DB.log(isNew ? 'menambah rekening bank' : 'mengubah rekening bank', 'bank_accounts', id, row.name);
        }), 'Rekening disimpan');
        NK.ui.drawer.close(); NK.app.refresh(); }; } });
  }

  // ---------- bank reconciliation ----------
  function candidates(t, acc) {
    const amt = t.amount_in || t.amount_out; const col = t.amount_in ? 'debit' : 'credit';
    return DB.all(`SELECT e.id, e.date, e.ref, e.description FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_code=? AND l.${col}=? AND abs(julianday(e.date)-julianday(?))<=7
      AND NOT EXISTS (SELECT 1 FROM bank_transactions b WHERE b.matched_entry_id=e.id) ORDER BY abs(julianday(e.date)-julianday(?)) LIMIT 3`, [acc, amt, t.date, t.date]);
  }
  function bank(b) {
    const banks = DB.all('SELECT * FROM bank_accounts WHERE COALESCE(active,1)=1 ORDER BY id'); bankId = bankId || (banks.find((x) => x.kind === 'operasional') || banks[0] || {}).id;
    const ba = banks.find((x) => x.id === bankId) || {};
    const txs = DB.all('SELECT t.*, e.ref mref, e.description mdesc FROM bank_transactions t LEFT JOIN journal_entries e ON e.id=t.matched_entry_id WHERE t.bank_account_id=? ORDER BY t.date DESC, t.id DESC', [bankId]);
    const book = NK.acc.accountBalance(ba.account_code);
    b.innerHTML = `<div class="card"><div class="row" style="margin-bottom:12px"><select class="input" id="bA" style="width:auto">${banks.map((x) => `<option value="${x.id}" ${x.id === bankId ? 'selected' : ''}>${esc(NK.bankLabel ? NK.bankLabel(x) : x.name)}</option>`).join('')}</select>
      <span class="small muted">Saldo buku (${esc(ba.account_code)}) <b>${F.rp(book)}</b></span><span class="spacer"></span><button class="btn sm" id="bTpl">⬇ Templat</button><button class="btn sm primary" id="bImp">Impor mutasi (Excel/CSV)</button></div>
      <div class="list" id="bL">${txs.map((t) => { const c = t.matched_entry_id ? [] : candidates(t, ba.account_code); const inv = !t.matched_entry_id && t.amount_in ? openInvoicesFor(t.amount_in) : [];
        return `<div class="it" style="align-items:flex-start"><div style="width:90px" class="small">${F.tgl(t.date, 'dm')}</div><div style="flex:1;min-width:0"><b class="small">${esc(t.description)}</b>
          ${t.matched_entry_id ? `<div class="tiny" style="color:var(--green)">✓ cocok dengan ${esc(t.mref || '')} · ${esc(t.mdesc || '')}</div>`
            : `<div class="row" style="margin-top:6px;gap:6px">${c.map((x) => `<button class="btn sm" data-m="${t.id}" data-e="${x.id}">Cocokkan: ${esc(x.ref || '')} ${F.tgl(x.date, 'dm')}</button>`).join('')}
              ${inv.map((i) => `<button class="btn sm gold" data-pay="${t.id}" data-inv="${i.id}">Catat sbg pembayaran ${esc(i.no)} · ${esc(i.client)}</button>`).join('')}<button class="btn sm" data-new="${t.id}">Buat jurnal…</button></div>`}</div>
          <b class="num" style="color:${t.amount_in ? 'var(--green)' : 'var(--red)'}">${t.amount_in ? '+' + F.num(t.amount_in) : '−' + F.num(t.amount_out)}</b></div>`; }).join('') || '<div class="small muted">Belum ada mutasi diimpor untuk rekening ini.</div>'}</div></div>`;
    $('#bA').onchange = (e) => { bankId = Number(e.target.value); NK.app.refresh(); };
    $('#bTpl').onclick = () => { const ws = XLSX.utils.aoa_to_sheet([['Tanggal', 'Keterangan', 'Masuk', 'Keluar'], [F.today(), 'TRSF CR CONTOH', 1000000, 0]]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Mutasi'); XLSX.writeFile(wb, 'templat_mutasi_bank.xlsx'); };
    $('#bImp').onclick = async () => {
      const f = await NK.files.pick('.xlsx,.xls,.csv'); if (!f) return;
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true }); const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const pick = (r, ...ks) => { for (const k of Object.keys(r)) if (ks.some((x) => k.toLowerCase().includes(x))) return r[k]; return ''; };
      const n = await safe(DB.write('impor mutasi bank', () => { let n = 0, dup = 0;
        rows.forEach((r) => { let d = pick(r, 'tanggal', 'date', 'tgl'); d = d instanceof Date ? F.iso(d) : String(d).trim(); if (/^\d{2}[/-]\d{2}[/-]\d{4}$/.test(d)) d = d.slice(6) + '-' + d.slice(3, 5) + '-' + d.slice(0, 2); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
          const tin = Math.round(F.parseNum(pick(r, 'masuk', 'kredit', 'credit', 'cr'))), tout = Math.round(F.parseNum(pick(r, 'keluar', 'debet', 'debit', 'db'))), desc = String(pick(r, 'ket', 'desc', 'uraian') || '').trim();
          if (!tin && !tout) return;
          if (DB.val('SELECT 1 FROM bank_transactions WHERE bank_account_id=? AND date=? AND description=? AND amount_in=? AND amount_out=?', [bankId, d, desc, tin, tout])) { dup++; return; }
          DB.insert('bank_transactions', { bank_account_id: bankId, date: d, description: desc, amount_in: tin, amount_out: tout, imported_at: F.nowStamp() }); n++; });
        DB.log('mengimpor mutasi bank', 'bank_transactions', null, n + ' baris, ' + dup + ' duplikat dilewati'); return n; }), null);
      toast(n + ' mutasi diimpor', 'ok'); NK.app.refresh();
    };
    $('#bL').onclick = async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.m) { await safe(DB.write('mutasi dicocokkan', () => DB.run('UPDATE bank_transactions SET matched_entry_id=? WHERE id=?', [Number(t.dataset.e), Number(t.dataset.m)])), 'Dicocokkan'); NK.app.refresh(); }
      if (t.dataset.pay) {
        const tx = DB.get('SELECT * FROM bank_transactions WHERE id=?', [Number(t.dataset.pay)]);
        await safe(DB.write('pembayaran dari mutasi bank', () => { const r = NK.sales.recordPayment(Number(t.dataset.inv), { date: tx.date, amount: tx.amount_in, method: 'Transfer', note: 'Dari mutasi: ' + tx.description }); const eid = DB.val('SELECT entry_id FROM payments WHERE id=?', [r.pid]); DB.run('UPDATE bank_transactions SET matched_entry_id=? WHERE id=?', [eid, tx.id]); }), 'Pembayaran dicatat, kwitansi dibuat');
        NK.app.refresh();
      }
      if (t.dataset.new) newFromBank(DB.get('SELECT * FROM bank_transactions WHERE id=?', [Number(t.dataset.new)]), ba);
    };
  }
  function openInvoicesFor(amount) {
    return DB.all("SELECT i.id, i.no, c.name client FROM invoices i LEFT JOIN clients c ON c.id=i.client_id WHERE i.status IN ('terbit','sebagian')").filter((i) => NK.acc.receivable(i.id).due === amount).slice(0, 2);
  }
  function newFromBank(tx, ba) {
    const fields = [{ name: 'account', label: tx.amount_in ? 'Akun lawan (kredit)' : 'Akun lawan (debit)', type: 'select', options: accOpts(), full: true }, { name: 'description', label: 'Keterangan', full: true }];
    NK.ui.drawer.open({ title: 'Jurnal dari mutasi bank', body: `<div class="notice info" style="margin-bottom:12px">${F.tgl(tx.date)} · ${esc(tx.description)} · <b>${F.rp(tx.amount_in || tx.amount_out)}</b></div><div id="nf">${NK.ui.formHTML(fields, { account: tx.amount_in ? '4-9000' : '5-9000', description: tx.description })}</div>`,
      footer: '<span class="spacer"></span><button class="btn primary" id="nS">Buat jurnal & cocokkan</button>',
      onMount(b, d) { d.querySelector('#nS').onclick = async () => { const v = NK.ui.validate(b.querySelector('#nf'), fields); if (!v) return; const amt = tx.amount_in || tx.amount_out;
        await safe(DB.write('jurnal dari mutasi bank', () => { const id = NK.acc.post({ date: tx.date, ref: 'BANK ' + tx.date, description: v.description, source: 'bank', lines: tx.amount_in ? [{ account: ba.account_code, debit: amt }, { account: v.account, credit: amt }] : [{ account: v.account, debit: amt }, { account: ba.account_code, credit: amt }] }); DB.run('UPDATE bank_transactions SET matched_entry_id=? WHERE id=?', [id, tx.id]); DB.log('membuat jurnal dari mutasi bank', 'journal_entries', id, v.description); }), 'Jurnal dibuat');
        NK.ui.drawer.close(); NK.app.refresh(); }; } });
  }

  // ---------- period closing ----------
  function periods(b) {
    const first = DB.val('SELECT MIN(date) FROM journal_entries') || F.today(); const ms = [];
    for (let m = first.slice(0, 7); m <= F.today().slice(0, 7); m = F.addMonths(m + '-01', 1).slice(0, 7)) ms.push(m);
    const rows = ms.reverse().map((m) => { const p = DB.get('SELECT * FROM periods WHERE month=?', [m]) || {}; const pl = profit(m + '-01', F.addDays(F.addMonths(m + '-01', 1), -1)); return { m, closed: p.closed, closed_at: p.closed_at, closed_by: p.closed_by, net: pl.net, n: DB.val('SELECT COUNT(*) FROM journal_entries WHERE substr(date,1,7)=?', [m]) }; });
    b.innerHTML = `<div class="notice info" style="margin-bottom:12px">Periode yang ditutup terkunci: jurnal, invoice, pembayaran, dan PO bertanggal di periode itu tidak dapat ditambah atau diubah. Tutup secara berurutan setelah rekonsiliasi bank selesai.</div><div class="card"><div id="pT"></div></div>`;
    const canReopen = NK.auth.can('pengaturan');
    NK.ui.dataTable($('#pT'), { rows, exportName: 'Periode akuntansi', noSearch: true, pageSize: 24,
      columns: [{ key: 'm', label: 'Periode', render: (r) => `<b>${F.bulanTahun(r.m)}</b>` }, { key: 'n', label: 'Jurnal', num: true }, { key: 'net', label: 'Laba bersih', num: true, render: (r) => money(r.net) },
        { key: 'closed', label: 'Status', render: (r) => (r.closed ? tag('ditutup ' + (r.closed_by ? '· ' + r.closed_by : ''), 'g') : tag('terbuka', 'a')), value: (r) => (r.closed ? 'ditutup' : 'terbuka') },
        { key: 'act', label: '', hideExport: true, sortable: false, render: (r) => (r.closed ? (canReopen ? `<button class="btn sm" data-open="${r.m}">Buka kembali</button>` : '') : r.m < F.today().slice(0, 7) ? `<button class="btn sm primary" data-close="${r.m}">Tutup buku</button>` : '<span class="small muted">bulan berjalan</span>') }] });
    $('#pT').onclick = async (e) => {
      const c = e.target.closest('[data-close]'), o = e.target.closest('[data-open]');
      if (c) { const m = c.dataset.close; const earlier = DB.val('SELECT COUNT(*) FROM periods WHERE month<? AND closed=0', [m]) + rows.filter((r) => r.m < m && !r.closed).length;
        const um = DB.val('SELECT COUNT(*) FROM bank_transactions WHERE matched_entry_id IS NULL AND substr(date,1,7)=?', [m]); const pend = DB.val("SELECT COUNT(*) FROM payments WHERE status='menunggu verifikasi' AND substr(date,1,7)=?", [m]);
        if (!(await NK.ui.confirm('Tutup buku ' + F.bulanTahun(m) + '?', `${earlier ? `<p>⚠ Masih ada ${earlier} periode sebelumnya yang terbuka.</p>` : ''}${um ? `<p>⚠ ${um} mutasi bank bulan ini belum dicocokkan.</p>` : ''}${pend ? `<p>⚠ ${pend} bukti transfer belum diverifikasi.</p>` : ''}<p>Neraca saldo: ${NK.acc.trialOk().ok ? 'seimbang ✓' : 'TIDAK seimbang'}</p>`, { ok: 'Tutup buku' }))) return;
        await safe(DB.write('tutup buku ' + m, () => { DB.run('INSERT OR REPLACE INTO periods(month,closed,closed_at,closed_by) VALUES(?,1,?,?)', [m, F.nowStamp(), NK.session.name]); DB.log('menutup buku', 'periods', null, m); }), 'Periode ditutup'); NK.app.refresh(); }
      if (o) { const m = o.dataset.open; if (!(await NK.ui.confirm('Buka kembali ' + F.bulanTahun(m) + '?', 'Perubahan di periode yang sudah dilaporkan dapat membuat laporan tidak konsisten.', { danger: true, ok: 'Buka kembali' }))) return;
        await safe(DB.write('buka periode ' + m, () => { DB.run('UPDATE periods SET closed=0 WHERE month=?', [m]); DB.log('membuka kembali periode', 'periods', null, m); }), 'Periode dibuka'); NK.app.refresh(); }
    };
  }

  // ---------- chart of accounts ----------
  function accounts(b) {
    const rows = NK.acc.balances(null, null);
    b.innerHTML = '<div class="card"><div id="cT"></div></div>';
    NK.ui.dataTable($('#cT'), { rows, exportName: 'Daftar akun', searchKeys: ['code', 'name'], pageSize: 50, filters: [{ key: 'type', label: 'Jenis', options: Object.entries(TYPES) }],
      toolbar: '<button class="btn sm primary" id="cAdd">+ Akun</button>',
      columns: [{ key: 'code', label: 'Kode', render: (r) => `<b class="mono">${r.code}</b>` }, { key: 'name', label: 'Nama', render: (r) => esc(r.name) + (r.client_fund ? ' ' + tag('dana klien', 'b') : '') }, { key: 'type', label: 'Jenis', render: (r) => TYPES[r.type], value: (r) => TYPES[r.type] }, { key: 'balance', label: 'Saldo', num: true, render: (r) => money(r.balance) }],
      onRow: (r) => accDrawer(r) });
    $('#cAdd').onclick = () => accDrawer(null);
  }
  function accDrawer(a) {
    const isNew = !a; const used = a && DB.val('SELECT COUNT(*) FROM journal_lines WHERE account_code=?', [a.code]);
    const fields = [{ name: 'code', label: 'Kode', required: true, readonly: !isNew, pattern: /^\d-\d{4}$/, patternMsg: 'Format 9-9999' }, { name: 'name', label: 'Nama akun', required: true },
      { name: 'type', label: 'Jenis', type: 'select', options: Object.entries(TYPES), readonly: !!used }, { name: 'note', label: 'Catatan', full: true }, { name: 'active', label: 'Aktif', type: 'checkbox' }];
    NK.ui.drawer.open({ title: isNew ? 'Akun baru' : a.code + ' ' + a.name, body: `<div id="af">${NK.ui.formHTML(fields, Object.assign({ active: 1, type: 'beban' }, a || {}, a ? { note: DB.val('SELECT note FROM accounts WHERE code=?', [a.code]), active: DB.val('SELECT active FROM accounts WHERE code=?', [a.code]) } : {}))}</div>${used ? `<p class="small muted" style="margin-top:8px">Akun dipakai di ${used} baris jurnal — jenis tidak dapat diubah.</p>` : ''}`,
      footer: '<span class="spacer"></span><button class="btn primary" id="aS">Simpan</button>',
      onMount(b, d) { d.querySelector('#aS').onclick = async () => { const v = NK.ui.validate(b.querySelector('#af'), fields, (v, fail) => { if (isNew && DB.val('SELECT 1 FROM accounts WHERE code=?', [v.code])) fail('code', 'Kode sudah dipakai'); }); if (!v) return;
        await safe(DB.write('akun disimpan', () => { if (isNew) DB.run('INSERT INTO accounts(code,name,type,note,active) VALUES(?,?,?,?,?)', [v.code, v.name, v.type, v.note || null, v.active]); else DB.run('UPDATE accounts SET name=?, type=?, note=?, active=? WHERE code=?', [v.name, used ? a.type : v.type, v.note || null, v.active, a.code]); DB.log(isNew ? 'menambah akun' : 'mengubah akun', 'accounts', null, v.code + ' ' + v.name); }), 'Disimpan');
        NK.ui.drawer.close(); NK.app.refresh(); }; } });
  }

  NK.app.register('akuntansi', { label: 'Akuntansi', icon: 'acc', perm: 'akuntansi', section: 'Keuangan', render,
    badge: () => DB.val('SELECT COUNT(*) FROM bank_transactions WHERE matched_entry_id IS NULL') || 0 });
})();
