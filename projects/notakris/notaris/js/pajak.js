/* NotaKris — Pajak Kantor: office tax calendar (PPh 21 withheld from staff, PPh 25 instalments, annual SPT),
   payment journaling, PPh 21 recap per employee, annual SPT draft from the books. Client taxes live in Dana titipan. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $ } = NK.ui; const DB = NK.db;
  const ST = { terjadwal: ['Terjadwal', ''], disetor: ['Disetor · belum lapor', 'b'], dilaporkan: ['Selesai', 'g'] };
  const safe = async (p, ok) => { try { const r = await p; if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'err'); throw e; } };
  const mDue = (ym, day) => F.addMonths(ym + '-01', 1).slice(0, 8) + F.pad(day);
  const accFor = (name) => (/PPh\s*21/i.test(name) ? '2-1400' : '3-2000');
  let tab = 'kalender';

  function state(t) {
    if (t.status === 'dilaporkan') return t;
    const due = t.status === 'disetor' ? t.due_file : t.due_pay; const n = F.daysFromToday(due);
    return Object.assign(t, { late: n < 0, soon: n >= 0 && n <= 7, nextDue: due });
  }

  function render(el, param) {
    if (['kalender', 'pph21', 'spt'].includes(param)) tab = param;
    const rows = DB.all('SELECT * FROM tax_obligations ORDER BY COALESCE(due_pay, due_file), id').map(state);
    const open = rows.filter((r) => r.status !== 'dilaporkan');
    el.innerHTML = NK.app.pageHead('Pajak Kantor', 'Kewajiban pajak kantor & notaris (Coretax). Pajak klien (BPHTB, PPh final) dikelola di Penawaran & Tagihan → Dana titipan.',
      `<button class="btn" id="tGen">Siapkan bulan berikutnya</button><button class="btn primary" id="tAdd">+ Kewajiban</button>`) +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Kewajiban terbuka</div><div class="n">${open.length}</div><div class="d">${F.rpShort(open.filter((r) => r.status === 'terjadwal').reduce((a, r) => a + (r.amount || 0), 0))} belum disetor</div></div>
        <div class="card kpi"><div class="l">Terlambat</div><div class="n" style="color:${open.some((r) => r.late) ? 'var(--red)' : 'inherit'}">${open.filter((r) => r.late).length}</div></div>
        <div class="card kpi"><div class="l">Jatuh tempo ≤ 7 hari</div><div class="n" style="color:${open.some((r) => r.soon) ? 'var(--amber)' : 'inherit'}">${open.filter((r) => r.soon).length}</div></div>
        <div class="card kpi"><div class="l">Utang PPh 21 (buku)</div><div class="n">${F.rpShort(NK.acc.accountBalance('2-1400'))}</div></div></div>
      <div class="tabs" id="tTabs"></div><div id="tBody" style="margin-top:14px"></div>`;
    NK.ui.tabs($('#tTabs'), [{ id: 'kalender', label: 'Kalender pajak', count: open.filter((r) => r.late || r.soon).length || null, countClass: 'r' }, { id: 'pph21', label: 'Rekap PPh 21' }, { id: 'spt', label: 'Draf SPT Tahunan' }], tab, (t) => { tab = t; NK.app.refresh(); });
    $('#tAdd').onclick = () => taxDrawer(null);
    $('#tGen').onclick = generate;
    const b = $('#tBody');
    if (tab === 'kalender') {
      b.innerHTML = '<div class="card"><div id="tT"></div></div>';
      NK.ui.dataTable($('#tT'), { rows: rows.slice().reverse(), exportName: 'Kalender pajak kantor', searchKeys: ['name', 'period', 'notes'],
        filters: [{ key: 'status', label: 'Status', options: Object.entries(ST).map(([k, v]) => [k, v[0]]) }],
        columns: [{ key: 'name', label: 'Kewajiban', render: (r) => `<b>${esc(r.name)}</b><div class="sub">Masa ${esc(/^\d{4}-\d{2}$/.test(r.period) ? F.bulanTahun(r.period) : r.period)}${r.notes ? ' · ' + esc(r.notes) : ''}</div>` },
          { key: 'amount', label: 'Jumlah', num: true, render: (r) => (r.amount ? F.num(r.amount) : '—') },
          { key: 'due_pay', label: 'Batas setor', render: (r) => (r.status === 'terjadwal' ? NK.ui.dueTag(r.due_pay) + ` <span class="tiny muted">${F.tgl(r.due_pay, 'dm')}</span>` : r.paid_date ? '✓ ' + F.tgl(r.paid_date, 'dm') : '—'), value: (r) => r.due_pay },
          { key: 'due_file', label: 'Batas lapor', render: (r) => (r.status !== 'dilaporkan' ? (r.status === 'disetor' ? NK.ui.dueTag(r.due_file) + ' ' : '') + `<span class="tiny muted">${F.tgl(r.due_file, 'dm')}</span>` : '✓ ' + F.tgl(r.filed_date, 'dm')), value: (r) => r.due_file },
          { key: 'status', label: 'Status', render: (r) => (r.late ? tag('terlambat', 'r') : tag(...ST[r.status])), value: (r) => ST[r.status][0] }],
        rowClass: (r) => (r.late ? 'warn' : ''), onRow: (r) => taxDrawer(r) });
    } else if (tab === 'pph21') pph21(b); else spt(b);
  }

  async function generate() {
    const next = F.addMonths(F.today().slice(0, 7) + '-01', 1).slice(0, 7); const cur = F.today().slice(0, 7);
    const targets = [cur, next].filter((m) => !DB.val("SELECT 1 FROM tax_obligations WHERE period=? AND name LIKE 'PPh 21%'", [m]));
    if (!targets.length) return toast('Kewajiban bulan ini & bulan depan sudah ada', 'ok');
    const n = await safe(DB.write('kewajiban pajak disiapkan', () => {
      let n = 0;
      targets.forEach((m) => {
        const run = DB.get('SELECT id FROM payroll_runs WHERE period=?', [m]);
        const pph = run ? DB.val('SELECT COALESCE(SUM(pph21),0) FROM payroll_lines WHERE run_id=?', [run.id]) : DB.val("SELECT amount FROM tax_obligations WHERE name LIKE 'PPh 21%' ORDER BY period DESC LIMIT 1") || 0;
        const staff = DB.val("SELECT COUNT(*) FROM users WHERE active=1 AND role<>'notaris'");
        DB.insert('tax_obligations', { name: `PPh 21 karyawan (${staff} staf)`, period: m, due_pay: mDue(m, 15), due_file: mDue(m, 20), amount: pph, status: 'terjadwal' }); n++;
        const p25 = DB.val("SELECT amount FROM tax_obligations WHERE name LIKE 'PPh 25%' ORDER BY period DESC LIMIT 1");
        if (p25 !== null && p25 !== undefined && !DB.val("SELECT 1 FROM tax_obligations WHERE period=? AND name LIKE 'PPh 25%'", [m])) { DB.insert('tax_obligations', { name: 'PPh 25 angsuran notaris', period: m, due_pay: mDue(m, 15), due_file: mDue(m, 20), amount: p25, status: 'terjadwal' }); n++; }
      });
      DB.log('menyiapkan kewajiban pajak', 'tax_obligations', null, targets.join(', ')); return n;
    }));
    toast(n + ' kewajiban dibuat', 'ok'); NK.app.refresh();
  }

  function taxDrawer(t) {
    const isNew = !t; t = t || { period: F.today().slice(0, 7), status: 'terjadwal' };
    const fields = [{ name: 'name', label: 'Kewajiban', required: true, full: true, placeholder: 'mis. PPh 21 karyawan / PPh 25 angsuran notaris' }, { name: 'period', label: 'Masa / tahun', required: true },
      { name: 'amount', label: 'Jumlah', type: 'money' }, { name: 'due_pay', label: 'Batas setor', type: 'date' }, { name: 'due_file', label: 'Batas lapor', type: 'date' }, { name: 'notes', label: 'Catatan', full: true }];
    NK.ui.drawer.open({ title: isNew ? 'Kewajiban pajak' : t.name, headExtra: isNew ? '' : tag(...ST[t.status]),
      body: `<div id="tf">${NK.ui.formHTML(fields, t)}</div>
        ${!isNew && t.status === 'terjadwal' ? `<div class="card" style="padding:12px;margin-top:14px;background:#fbfaf8"><b>Catat setoran</b><div class="form" style="margin-top:8px"><div class="f"><label>Tanggal setor</label><input class="input" type="date" id="pd" value="${F.today()}"></div><div class="f"><label>NTPN / kode billing</label><input class="input" id="pn"></div>
          <div class="f full"><label class="check-row"><input type="checkbox" id="pj" checked> Buat jurnal: Dr ${accFor(t.name) === '2-1400' ? '2-1400 Utang PPh 21' : '3-2000 Prive (pajak pribadi notaris)'} / Cr 1-1200 Bank</label></div></div><div class="row"><span class="spacer"></span><button class="btn sm primary" id="pS">Tandai disetor</button></div></div>` : ''}
        ${!isNew && t.status === 'disetor' ? `<div class="card" style="padding:12px;margin-top:14px;background:#fbfaf8"><b>Lapor SPT masa</b><div class="form" style="margin-top:8px"><div class="f"><label>Tanggal lapor</label><input class="input" type="date" id="fd" value="${F.today()}"></div><div class="f"><label>Nomor BPE</label><input class="input" id="fn"></div></div><div class="row"><span class="spacer"></span><button class="btn sm primary" id="fS">Tandai dilaporkan</button></div></div>` : ''}`,
      footer: `${!isNew && t.status === 'terjadwal' && NK.auth.can('hapus') ? '<button class="btn" id="tDel">Hapus</button>' : ''}<span class="spacer"></span><button class="btn primary" id="tS">Simpan</button>`,
      onMount(b, d) {
        NK.ui.bindMoney(b);
        d.querySelector('#tS').onclick = async () => { const v = NK.ui.validate(b.querySelector('#tf'), fields); if (!v) return; await DB.write('kewajiban pajak disimpan', () => { if (isNew) DB.insert('tax_obligations', Object.assign(v, { status: 'terjadwal' })); else DB.update('tax_obligations', t.id, v); DB.log(isNew ? 'menambah kewajiban pajak' : 'mengubah kewajiban pajak', 'tax_obligations', t.id || null, v.name + ' ' + v.period); }); NK.ui.drawer.close(); toast('Disimpan', 'ok'); NK.app.refresh(); };
        const ps = b.querySelector('#pS');
        if (ps) ps.onclick = async () => { const v = NK.ui.readForm(b.querySelector('#tf'), fields); const date = b.querySelector('#pd').value, ntpn = b.querySelector('#pn').value.trim();
          await safe(DB.write('pajak disetor', () => { DB.run("UPDATE tax_obligations SET status='disetor', paid_date=?, amount=?, notes=TRIM(COALESCE(notes,'') || ?) WHERE id=?", [date, v.amount || 0, ntpn ? ' NTPN ' + ntpn : '', t.id]);
            if (b.querySelector('#pj').checked && v.amount) NK.acc.post({ date, ref: ntpn || 'PAJAK ' + t.period, description: 'Setor ' + t.name + ' masa ' + t.period, source: 'pajak', source_id: t.id, lines: [{ account: accFor(t.name), debit: v.amount }, { account: '1-1200', credit: v.amount }] });
            DB.log('mencatat setoran pajak', 'tax_obligations', t.id, t.name + ' · ' + F.rp(v.amount || 0)); }), 'Setoran dicatat'); NK.ui.drawer.close(); NK.app.refresh(); };
        const fs = b.querySelector('#fS');
        if (fs) fs.onclick = async () => { const date = b.querySelector('#fd').value, bpe = b.querySelector('#fn').value.trim(); await DB.write('SPT masa dilaporkan', () => { DB.run("UPDATE tax_obligations SET status='dilaporkan', filed_date=?, notes=TRIM(COALESCE(notes,'') || ?) WHERE id=?", [date, bpe ? ' BPE ' + bpe : '', t.id]); DB.log('melaporkan SPT masa', 'tax_obligations', t.id, t.name); }); toast('Ditandai dilaporkan', 'ok'); NK.ui.drawer.close(); NK.app.refresh(); };
        const del = d.querySelector('#tDel'); if (del) del.onclick = async () => { await DB.write('kewajiban pajak dihapus', () => DB.run('DELETE FROM tax_obligations WHERE id=?', [t.id])); NK.ui.drawer.close(); NK.app.refresh(); };
      } });
  }

  function pph21(b) {
    const Y = F.today().slice(0, 4);
    const rows = DB.all(`SELECT u.name, u.nik, u.npwp, COUNT(l.id) months, SUM(l.base+l.allowance+l.overtime) gross, SUM(l.pph21) pph, SUM(l.net) net FROM payroll_lines l JOIN payroll_runs r ON r.id=l.run_id JOIN users u ON u.id=l.user_id
      WHERE substr(r.period,1,4)=? AND r.status='diposting' GROUP BY u.id ORDER BY u.name`, [Y]);
    b.innerHTML = `<div class="notice info" style="margin-bottom:12px">Rekap dari penggajian yang sudah diposting tahun ${Y} — dasar bukti potong PPh 21 (1721-A1) di Coretax. Tarif efektif rata-rata (TER) dihitung di modul Karyawan.</div><div class="card"><div id="rT"></div></div>`;
    NK.ui.dataTable($('#rT'), { rows, exportName: 'Rekap PPh 21 ' + Y, noSearch: true,
      columns: [{ key: 'name', label: 'Karyawan', render: (r) => `<b>${esc(r.name)}</b><div class="sub">${esc(r.npwp || r.nik || 'NIK/NPWP belum diisi')}</div>` }, { key: 'months', label: 'Bulan', num: true },
        { key: 'gross', label: 'Penghasilan bruto', num: true, render: (r) => F.num(r.gross) }, { key: 'pph', label: 'PPh 21 dipotong', num: true, render: (r) => F.num(r.pph) }, { key: 'net', label: 'Dibayar bersih', num: true, render: (r) => F.num(r.net) }],
      emptyTitle: 'Belum ada penggajian yang diposting tahun ini' });
  }

  function spt(b) {
    const Y = F.today().slice(0, 4); const prev = String(Number(Y) - 1);
    const make = (y) => { const rows = NK.acc.balances(y + '-01-01', y + '-12-31'); const rev = rows.filter((r) => r.type === 'pendapatan').reduce((s, r) => s + r.balance, 0); const exp = rows.filter((r) => r.type === 'beban').reduce((s, r) => s + r.balance, 0);
      const p25 = DB.val("SELECT COALESCE(SUM(amount),0) FROM tax_obligations WHERE name LIKE 'PPh 25%' AND substr(period,1,4)=? AND status<>'terjadwal'", [y]); return { rev, exp, net: rev - exp, p25 }; };
    const cols = [prev, Y].map((y) => Object.assign({ y }, make(y)));
    const lines = [['Peredaran bruto (pendapatan usaha)', 'rev'], ['Biaya usaha', 'exp'], ['Penghasilan neto dalam negeri dari usaha', 'net'], ['Kredit pajak PPh 25 yang sudah disetor', 'p25']];
    b.innerHTML = `<div class="notice warn" style="margin-bottom:12px">Draf pendukung — bukan SPT resmi. Notaris memakai pembukuan (Pasal 28 UU PPh); koreksi fiskal, PTKP, dan tarif progresif Pasal 17 diisi di Coretax. Prive dan pajak pribadi tidak dibebankan.</div>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Uraian</th>${cols.map((c) => `<th class="num">${c.y}${c.y === Y ? ' (s.d. hari ini)' : ''}</th>`).join('')}</tr></thead>
      <tbody>${lines.map(([l, k]) => `<tr><td${k === 'net' ? ' style="font-weight:800"' : ''}>${l}</td>${cols.map((c) => `<td class="num"${k === 'net' ? ' style="font-weight:800"' : ''}>${F.num(c[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn sm" id="sX">⬇ Excel</button></div></div>`;
    $('#sX').onclick = () => NK.exp.download('xlsx', 'Draf SPT Tahunan', ['Uraian'].concat(cols.map((c) => c.y)), lines.map(([l, k]) => [l].concat(cols.map((c) => c[k]))), { title: 'Draf data SPT Tahunan PPh orang pribadi' });
  }

  NK.app.register('pajak', { label: 'Pajak Kantor', icon: 'tax', perm: 'pajak', section: 'Keuangan', render,
    badge: () => DB.all("SELECT * FROM tax_obligations WHERE status<>'dilaporkan'").map(state).filter((r) => r.late || r.soon).length });
})();
