/* NotaKris — Repertorium, klapper, monthly reports: Notaris to MPD (UUJN Pasal 61, by the 15th), PPAT to BPN/KPP/Bapenda
   (by the 10th), and the will register to Daftar Pusat Wasiat (UUJN Pasal 16 (1) i–j, by the 5th — NIHIL included). */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db;
  const KIND = { notaris: 'Akta notaris', ppat: 'Akta PPAT', legalisasi: 'Legalisasi', waarmerking: 'Waarmerking' };
  const KIND_CLS = { notaris: 'p', ppat: 'b', legalisasi: '', waarmerking: '' };
  const NUMTYPE = { notaris: 'AKTA', ppat: 'PPAT', legalisasi: 'LEG', waarmerking: 'WAR' };
  const REPORTS = { notaris: ['Laporan bulanan Notaris ke MPD', 15], ppat: ['Laporan bulanan PPAT', 10], wasiat: ['Laporan wasiat ke Daftar Pusat Wasiat', 5] };
  let tab = 'rep', month = null, letter = '', kyear = null;

  const prevMonth = () => F.addMonths(F.today().slice(0, 7) + '-01', -1).slice(0, 7);
  const isWasiat = (d) => d.kind === 'notaris' && /wasiat|testament/i.test(d.nature || '');
  const repKey = (type, m) => 'lapor_' + type + '.' + m;
  const reportDue = (type, m) => F.addMonths(m + '-01', 1).slice(0, 8) + F.pad(REPORTS[type][1]);
  const reported = (type, m) => DB.setting(repKey(type, m), '') || '';
  function deedsOf(m) {
    const rows = DB.all(`SELECT d.*, c.name client, (SELECT GROUP_CONCAT(name, ', ') FROM deed_parties p WHERE p.deed_id=d.id) parties, pp.hak, pp.nop, pp.location, pp.land_area, pp.building_area,
      pp.transaction_value, pp.njop, pp.bphtb, pp.pph, pp.ssp_date, pp.ssb_date, pp.from_party, pp.to_party FROM deeds d LEFT JOIN clients c ON c.id=d.client_id LEFT JOIN ppat_details pp ON pp.deed_id=d.id
      WHERE substr(d.deed_date,1,7)=? ORDER BY d.rep_no, d.deed_date, d.id`, [m]);
    return rows;
  }

  function render(el, param) {
    if (param && ['rep', 'klapper', 'notaris', 'ppat', 'wasiat'].includes(param)) tab = param;
    month = month || F.today().slice(0, 7);
    const pm = prevMonth();
    const pend = ['notaris', 'ppat', 'wasiat'].filter((t) => !reported(t, pm));
    const months = []; for (let i = 0; i < 18; i++) months.push(F.addMonths(F.today().slice(0, 7) + '-01', -i).slice(0, 7));
    el.innerHTML = NK.app.pageHead('Repertorium & Laporan', 'Daftar akta, klapper, dan laporan bulanan wajib — termasuk laporan NIHIL.',
      `<select class="input" id="rMonth" style="width:auto">${months.map((m) => `<option value="${m}" ${m === month ? 'selected' : ''}>${F.bulanTahun(m + '-01')}</option>`).join('')}</select>
       <button class="btn primary" id="rAdd">+ Catat akta</button>`) +
      (pend.length ? `<div class="notice warn" style="margin-bottom:14px">Laporan ${F.bulanTahun(pm + '-01')} belum ditandai terkirim: ${pend.map((t) => `<b>${REPORTS[t][0]}</b> (batas ${F.tgl(reportDue(t, pm), 'dm')})`).join(', ')}.</div>` : '') +
      `<div class="tabs" id="rTabs"></div><div id="rBody" style="margin-top:14px"></div>`;
    const all = deedsOf(month);
    NK.ui.tabs($('#rTabs'), [{ id: 'rep', label: 'Repertorium', count: all.length }, { id: 'klapper', label: 'Klapper' }, { id: 'notaris', label: 'Laporan Notaris' }, { id: 'ppat', label: 'Laporan PPAT' }, { id: 'wasiat', label: 'Wasiat', count: pend.includes('wasiat') ? '!' : null, countClass: 'r' }],
      tab, (t) => { tab = t; NK.app.refresh(); });
    $('#rMonth').onchange = (e) => { month = e.target.value; NK.app.refresh(); };
    $('#rAdd').onclick = () => deedDrawer(null);
    const b = $('#rBody');
    if (tab === 'rep') repTab(b, all); else if (tab === 'klapper') klapperTab(b); else if (tab === 'wasiat') wasiatTab(b); else reportTab(b, tab, all);
  }

  function repTab(b, rows) {
    b.innerHTML = '<div class="card"><div id="rT"></div></div>';
    NK.ui.dataTable($('#rT'), { rows, exportName: 'Repertorium ' + month, exportTitle: 'Repertorium ' + F.bulanTahun(month + '-01'), searchKeys: ['number', 'nature', 'parties', 'client'],
      filters: [{ key: 'kind', label: 'Jenis', options: Object.entries(KIND) }], emptyTitle: 'Belum ada akta bulan ini', emptyText: 'Catat dari Studio Akta atau tombol “+ Catat akta”.',
      columns: [
        { key: 'rep_no', label: 'No. urut', num: true }, { key: 'number', label: 'No. akta', render: (r) => `<b class="mono">${esc(r.number)}</b>` },
        { key: 'deed_date', label: 'Tanggal', render: (r) => F.tgl(r.deed_date), value: (r) => r.deed_date },
        { key: 'kind', label: 'Jenis', render: (r) => tag(KIND[r.kind], KIND_CLS[r.kind]), value: (r) => KIND[r.kind] },
        { key: 'nature', label: 'Sifat akta', render: (r) => `${esc(r.nature)}${r.hak ? `<div class="sub">${esc(r.hak)} · ${esc(r.location || '')}</div>` : ''}` },
        { key: 'parties', label: 'Nama penghadap / pihak', render: (r) => `<span class="small">${esc(r.parties || '')}</span>` },
        { key: 'job_id', label: 'Pekerjaan', hideExport: true, render: (r) => (r.job_id ? `<a href="#/pekerjaan/${r.job_id}" onclick="event.stopPropagation()">buka</a>` : '') }],
      onRow: (r) => deedDrawer(r) });
  }

  function klapperTab(b) {
    kyear = kyear || F.today().slice(0, 4);
    const ps = DB.all(`SELECT p.name, d.id, d.number, d.deed_date, d.nature, d.kind FROM deed_parties p JOIN deeds d ON d.id=p.deed_id WHERE substr(d.deed_date,1,4)=? AND d.kind IN ('notaris','ppat') ORDER BY upper(p.name), d.deed_date`, [kyear]);
    const key = (n) => (String(n).replace(/^(tuan|nyonya|nona|sdr\.?|bpk\.?|ibu|h\.|hj\.|ir\.|dr\.|drs\.|pt|cv)\s+/gi, '').trim()[0] || '#').toUpperCase();
    const has = new Set(ps.map((p) => key(p.name)));
    const rows = ps.filter((p) => !letter || key(p.name) === letter);
    const years = [...new Set([F.today().slice(0, 4), ...DB.all('SELECT DISTINCT substr(deed_date,1,4) y FROM deeds').map((r) => r.y)])].sort().reverse();
    b.innerHTML = `<div class="card"><div class="row" style="margin-bottom:10px"><select class="input" id="kY" style="width:auto">${years.map((y) => `<option ${y === kyear ? 'selected' : ''}>${y}</option>`).join('')}</select>
      <span class="small muted">Klapper: indeks nama penghadap menurut abjad (UUJN Pasal 59) — gelar & bentuk badan diabaikan saat mengurutkan.</span></div>
      <div class="az"><button data-l="" class="${!letter ? 'on' : ''}" style="width:auto;padding:0 8px">Semua</button>${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `<button data-l="${l}" class="${letter === l ? 'on' : ''}" ${has.has(l) ? '' : 'disabled'}>${l}</button>`).join('')}</div><div id="kT"></div></div>`;
    NK.ui.dataTable($('#kT'), { rows: rows.map((r) => Object.assign(r, { L: key(r.name) })), exportName: 'Klapper ' + kyear, exportTitle: 'Klapper ' + kyear, searchKeys: ['name', 'nature', 'number'], pageSize: 50,
      columns: [{ key: 'L', label: 'Huruf' }, { key: 'name', label: 'Nama', render: (r) => `<b>${esc(r.name)}</b>` }, { key: 'nature', label: 'Sifat akta' }, { key: 'number', label: 'No. akta', render: (r) => `<span class="mono">${esc(r.number)}</span>` }, { key: 'deed_date', label: 'Tanggal', render: (r) => F.tgl(r.deed_date), value: (r) => r.deed_date }, { key: 'kind', label: 'Jenis', render: (r) => tag(KIND[r.kind], KIND_CLS[r.kind]), value: (r) => KIND[r.kind] }] });
    $('#kY').onchange = (e) => { kyear = e.target.value; NK.app.refresh(); };
    $$('.az [data-l]').forEach((x) => (x.onclick = () => { letter = x.dataset.l; NK.app.refresh(); }));
  }

  function letterhead(title) {
    const o = DB.get('SELECT * FROM office WHERE id=1') || {};
    return `<div style="text-align:center;border-bottom:3px double var(--ink);padding-bottom:10px;margin-bottom:16px"><b style="font-size:16px">${esc(o.notary_name || '')}${o.notary_title ? ', ' + esc(o.notary_title) : ''}</b>
      <div class="small">${esc(o.roles || 'Notaris')} · ${esc(o.wilayah || o.city || '')} · SK ${esc(o.sk_no || '-')}</div><div class="small">${esc([o.address, o.city, o.phone].filter(Boolean).join(' · '))}</div></div>
      <h2 style="text-align:center">${esc(title)}</h2><div class="small" style="text-align:center;margin-bottom:14px">Bulan ${F.bulanTahun(month + '-01')}</div>`;
  }
  function sectionTable(title, headers, rows) {
    return `<h3 style="margin:16px 0 6px">${esc(title)}</h3><div class="tbl-wrap"><table class="tbl"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
      ${rows.length ? rows.map((r) => `<tr>${r.map((c, i) => `<td class="${typeof c === 'number' && i > 0 ? 'num' : ''}">${esc(typeof c === 'number' && c > 999 ? F.num(c) : c ?? '')}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" style="text-align:center;font-weight:800;letter-spacing:4px">NIHIL</td></tr>`}</tbody></table></div>`;
  }
  function reportStatus(type) {
    const r = reported(type, month); const due = reportDue(type, month); const ended = month < F.today().slice(0, 7);
    return `<div class="row no-print" style="margin-bottom:12px">${r ? tag('Terkirim ' + F.tgl(r), 'g') : ended ? tag((F.today() > due ? 'Terlambat — batas ' : 'Belum dikirim — batas ') + F.tgl(due), F.today() > due ? 'r' : 'a') : tag('Bulan berjalan · batas ' + F.tgl(due), '')}
      <span class="spacer"></span><button class="btn sm" data-rx="xlsx">⬇ Excel</button><button class="btn sm" data-rx="pdf">⬇ PDF</button><button class="btn sm" onclick="window.print()">Cetak</button>
      ${r ? `<button class="btn sm" data-mark="">Batalkan tanda</button>` : `<button class="btn sm primary" data-mark="1" ${ended ? '' : 'disabled title="Tunggu bulan berakhir"'}>Tandai sudah dikirim</button>`}</div>`;
  }
  function bindReport(b, type, sections) {
    b.querySelectorAll('[data-rx]').forEach((x) => (x.onclick = () => {
      const fmt = x.dataset.rx; const hdr = sections[0][1]; const name = REPORTS[type][0] + ' ' + month;
      const rows = []; sections.forEach(([t, h, rs]) => { rows.push(['— ' + t + ' —']); if (!rs.length) rows.push(['NIHIL']); else rs.forEach((r) => rows.push(r)); });
      NK.exp.download(fmt, name, sections.length === 1 ? hdr : ['Bagian / No.', ...hdr.slice(1)], sections.length === 1 ? (sections[0][2].length ? sections[0][2] : [['NIHIL']]) : rows, { title: REPORTS[type][0] + ' — ' + F.bulanTahun(month + '-01') });
    }));
    const mk = b.querySelector('[data-mark]');
    if (mk) mk.onclick = async () => { await DB.write(REPORTS[type][0] + (mk.dataset.mark ? ' ditandai terkirim' : ' dibatalkan'), () => { DB.setSetting(repKey(type, month), mk.dataset.mark ? F.today() : ''); DB.log(mk.dataset.mark ? 'menandai laporan terkirim' : 'membatalkan tanda laporan', 'settings', null, REPORTS[type][0] + ' ' + month); }); NK.app.refresh(); };
  }
  function reportTab(b, type, all) {
    if (type === 'notaris') {
      const H = ['No. urut', 'No. akta', 'Tanggal', 'Sifat akta', 'Nama penghadap'];
      const r = (k, f) => all.filter((d) => d.kind === k && (!f || f(d))).map((d) => [d.rep_no, d.number, F.tgl(d.deed_date), d.nature, d.parties]);
      const secs = [['I. Salinan repertorium (akta notaris)', H, r('notaris')], ['II. Surat di bawah tangan yang disahkan (legalisasi)', H, r('legalisasi')], ['III. Surat di bawah tangan yang dibukukan (waarmerking)', H, r('waarmerking')], ['IV. Daftar akta protes', H, r('notaris', (d) => /protes/i.test(d.nature))], ['V. Daftar akta wasiat', H, r('notaris', isWasiat)]];
      b.innerHTML = `<div class="card">${reportStatus('notaris')}<div class="letter">${letterhead('Laporan Bulanan Notaris kepada Majelis Pengawas Daerah')}${secs.map((s) => sectionTable(...s)).join('')}
        <p class="small" style="margin-top:16px">Disampaikan paling lambat tanggal 15 bulan berikutnya (UUJN Pasal 61). Bagian tanpa akta dilaporkan NIHIL.</p></div></div>`;
      bindReport(b, 'notaris', secs);
    } else {
      const ds = all.filter((d) => d.kind === 'ppat');
      const H = ['No. urut', 'No. akta', 'Tanggal', 'Perbuatan hukum', 'Pihak mengalihkan', 'Pihak menerima', 'Jenis & no. hak', 'Letak', 'Luas T/B (m²)', 'Harga transaksi', 'NOP / NJOP', 'SSP (PPh)', 'SSB (BPHTB)'];
      const rows = ds.map((d) => [d.rep_no, d.number, F.tgl(d.deed_date), d.nature, d.from_party || '', d.to_party || '', d.hak || '', d.location || '', `${d.land_area ?? '-'} / ${d.building_area ?? '-'}`, d.transaction_value || 0, `${d.nop || '-'} / ${d.njop ? F.num(d.njop) : '-'}`, d.pph ? `${F.num(d.pph)} (${d.ssp_date ? F.tgl(d.ssp_date, 'dm') : '-'})` : '-', d.bphtb ? `${F.num(d.bphtb)} (${d.ssb_date ? F.tgl(d.ssb_date, 'dm') : '-'})` : '-']);
      const secs = [['Daftar akta PPAT', H, rows]];
      b.innerHTML = `<div class="card">${reportStatus('ppat')}<div class="letter">${letterhead('Laporan Bulanan Pejabat Pembuat Akta Tanah')}${sectionTable(...secs[0])}
        <p class="small" style="margin-top:16px">Disampaikan ke Kantor Pertanahan, Kanwil BPN, KPP Pratama, dan Bapenda paling lambat tanggal 10 bulan berikutnya. Bila tidak ada akta, dilaporkan NIHIL.</p></div></div>`;
      bindReport(b, 'ppat', secs);
    }
  }

  function wasiatTab(b) {
    const months = []; for (let i = 0; i < 12; i++) months.push(F.addMonths(F.today().slice(0, 7) + '-01', -i).slice(0, 7));
    const cur = F.today().slice(0, 7);
    const rows = months.map((m) => { const ds = deedsOf(m).filter(isWasiat); const r = reported('wasiat', m); const due = reportDue('wasiat', m); return { m, n: ds.length, list: ds.map((d) => `${d.number} · ${d.parties}`).join('; '), r, due, st: m === cur ? 'berjalan' : r ? 'terkirim' : F.today() > due ? 'terlambat' : 'belum' }; });
    b.innerHTML = `<div class="notice info" style="margin-bottom:12px">Notaris wajib mengirim daftar akta wasiat — atau laporan <b>NIHIL</b> bila tidak ada — ke Daftar Pusat Wasiat (AHU Online) paling lambat tanggal 5 bulan berikutnya (UUJN Pasal 16 ayat (1) huruf i–j). Isi laporannya di AHU, lalu tandai di sini.</div><div class="card"><div id="wT"></div></div>`;
    NK.ui.dataTable($('#wT'), { rows, exportName: 'Register laporan wasiat', noSearch: true, pageSize: 12,
      columns: [{ key: 'm', label: 'Bulan', render: (r) => `<b>${F.bulanTahun(r.m + '-01')}</b>` }, { key: 'n', label: 'Akta wasiat', render: (r) => (r.n ? `${r.n} <div class="sub">${esc(r.list)}</div>` : '<b style="letter-spacing:2px">NIHIL</b>'), value: (r) => r.n || 'NIHIL' },
        { key: 'due', label: 'Batas lapor', render: (r) => F.tgl(r.due), value: (r) => r.due },
        { key: 'st', label: 'Status', render: (r) => tag(r.st === 'terkirim' ? 'terkirim ' + F.tgl(r.r, 'dm') : r.st, { terkirim: 'g', terlambat: 'r', belum: 'a', berjalan: '' }[r.st]) },
        { key: 'act', label: '', hideExport: true, sortable: false, render: (r) => (r.st === 'berjalan' ? '' : `<button class="btn sm" data-w="${r.m}" data-v="${r.r ? '' : '1'}">${r.r ? 'Batalkan' : 'Tandai terkirim'}</button>`) }] });
    b.addEventListener('click', async (e) => { const x = e.target.closest('[data-w]'); if (!x) return; await DB.write('laporan wasiat ' + x.dataset.w, () => { DB.setSetting(repKey('wasiat', x.dataset.w), x.dataset.v ? F.today() : ''); DB.log(x.dataset.v ? 'menandai laporan wasiat terkirim' : 'membatalkan tanda laporan wasiat', 'settings', null, x.dataset.w); }); NK.app.refresh(); });
  }

  // ---------- add / edit a deed ----------
  function deedDrawer(d) {
    const isNew = !d; d = d || { kind: 'notaris', deed_date: F.today() };
    const pp = !isNew ? DB.get('SELECT * FROM ppat_details WHERE deed_id=?', [d.id]) || {} : {};
    const parties = !isNew ? DB.all('SELECT name FROM deed_parties WHERE deed_id=? ORDER BY id', [d.id]).map((p) => p.name).join('\n') : '';
    const fields = [{ name: 'kind', label: 'Jenis', type: 'select', options: Object.entries(KIND), readonly: !isNew }, { name: 'deed_date', label: 'Tanggal', type: 'date', required: true, readonly: !isNew },
      { name: 'nature', label: 'Sifat akta / perbuatan hukum', required: true, full: true },
      { name: 'parties_txt', label: 'Penghadap / pihak (satu per baris)', type: 'textarea', rows: 3, full: true, required: true },
      { name: 'client_id', label: 'Klien', type: 'select', placeholder: '—', options: DB.all('SELECT id,name FROM clients ORDER BY name').map((c) => [c.id, c.name]) },
      { name: 'job_id', label: 'Pekerjaan', type: 'select', placeholder: '—', options: DB.all("SELECT id, no || ' · ' || title t FROM jobs WHERE stage<>'batal' ORDER BY id DESC").map((j) => [j.id, j.t]) },
      { name: 'value', label: 'Nilai (opsional)', type: 'money' }, { name: 'notes', label: 'Catatan', full: true }];
    const ppf = [{ section: 'Detail PPAT' }, { name: 'hak', label: 'Jenis & nomor hak' }, { name: 'nop', label: 'NOP' }, { name: 'location', label: 'Letak', full: true },
      { name: 'land_area', label: 'Luas tanah (m²)', type: 'number' }, { name: 'building_area', label: 'Luas bangunan (m²)', type: 'number' },
      { name: 'from_party', label: 'Pihak yang mengalihkan' }, { name: 'to_party', label: 'Pihak yang menerima' },
      { name: 'transaction_value', label: 'Harga transaksi', type: 'money' }, { name: 'njop', label: 'NJOP', type: 'money' },
      { name: 'pph', label: 'PPh final', type: 'money' }, { name: 'ssp_date', label: 'Tanggal SSP', type: 'date' }, { name: 'bphtb', label: 'BPHTB', type: 'money' }, { name: 'ssb_date', label: 'Tanggal SSB', type: 'date' }];
    const preview = () => { const f = NK.ui.readForm(document.querySelector('#df'), fields); return isNew ? NK.num.peek(NUMTYPE[f.kind], f.deed_date || F.today()) : d.number; };
    NK.ui.drawer.open({ title: isNew ? 'Catat akta' : 'Akta ' + d.number, wide: true,
      body: `<div class="notice info" style="margin-bottom:12px" id="dNo"></div><div id="df">${NK.ui.formHTML(fields, Object.assign({}, d, { parties_txt: parties }))}</div><div id="ppf" style="margin-top:14px">${NK.ui.formHTML(ppf, pp)}</div>`,
      footer: `${!isNew ? `<button class="btn" id="dArc">Arsipkan minuta</button>` : ''}<span class="spacer"></span><button class="btn primary" id="dSave">${isNew ? 'Catat & beri nomor' : 'Simpan'}</button>`,
      onMount(b, dr) {
        NK.ui.bindMoney(b);
        const sync = () => { const k = b.querySelector('[name=kind]').value; b.querySelector('#ppf').style.display = k === 'ppat' ? '' : 'none'; b.querySelector('#dNo').innerHTML = isNew ? `Nomor yang akan diberikan: <b class="mono">${esc(preview())}</b> · nomor urut repertorium berikutnya` : `Nomor akta <b class="mono">${esc(d.number)}</b> · urut ${d.rep_no} — nomor & tanggal tidak dapat diubah.`; };
        b.querySelector('[name=kind]').onchange = sync; b.querySelector('[name=deed_date]').onchange = sync; sync();
        b.addEventListener('input', () => (NK.ui.drawer.dirty = true));
        dr.querySelector('#dSave').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#df'), fields); if (!v) return;
          const p = NK.ui.readForm(b.querySelector('#ppf'), ppf);
          const names = v.parties_txt.split('\n').map((s) => s.trim()).filter(Boolean); delete v.parties_txt;
          ['client_id', 'job_id'].forEach((k) => (v[k] = v[k] ? Number(v[k]) : null)); v.value = v.value ? F.parseNum(v.value) : null;
          const no = await DB.write(isNew ? 'akta dicatat ke repertorium' : 'data akta diperbarui', () => {
            let id = d.id, no = d.number;
            if (isNew) { const n = NK.num.next(NUMTYPE[v.kind], v.deed_date); no = n.no; id = DB.insert('deeds', Object.assign(v, { number: n.no, rep_no: NK.num.next('REP', v.deed_date).seq, created_at: F.nowStamp() })); }
            else { delete v.kind; delete v.deed_date; DB.update('deeds', id, v); DB.run('DELETE FROM deed_parties WHERE deed_id=?', [id]); }
            names.forEach((n) => DB.insert('deed_parties', { deed_id: id, name: n, role: 'penghadap' }));
            const kind = isNew ? v.kind : d.kind;
            if (kind === 'ppat') { ['transaction_value', 'njop', 'pph', 'bphtb'].forEach((k) => (p[k] = p[k] ? F.parseNum(p[k]) : null)); const ex = DB.val('SELECT id FROM ppat_details WHERE deed_id=?', [id]); if (ex) DB.update('ppat_details', ex, p); else DB.insert('ppat_details', Object.assign(p, { deed_id: id })); }
            DB.log(isNew ? 'mencatat akta ' + no : 'mengubah akta ' + no, 'deeds', id, (v.nature || d.nature) + ' · ' + names.join(', '));
            return no;
          });
          NK.ui.drawer.close(); toast((isNew ? 'Dicatat dengan nomor ' : 'Akta disimpan ') + no, 'ok'); NK.app.refresh();
        };
        const arc = dr.querySelector('#dArc');
        if (arc) arc.onclick = () => { NK.ui.drawer.close(); if (NK.archiveFromDeed) NK.archiveFromDeed(d.id); };
      } });
  }

  NK.deedDrawer = deedDrawer;
  NK.app.register('repertorium', { label: 'Repertorium & Laporan', icon: 'rep', perm: 'repertorium', section: 'Kantor', render,
    badge: () => { const pm = prevMonth(); return ['notaris', 'ppat', 'wasiat'].filter((t) => !reported(t, pm) && F.today() >= reportDue(t, pm).slice(0, 8) + '01').length; } });
})();
