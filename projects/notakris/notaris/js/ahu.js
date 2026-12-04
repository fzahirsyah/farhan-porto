/* NotaKris — Persiapan AHU: side-by-side deed data vs. what is typed into AHU Online (no API — the notary
   types it in manually), with copy buttons, mismatch detection, and UUPT sanity checks before submission. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db;
  const CODES = ['PT-DIRI', 'PT-UBAH', 'PT-RUPST', 'PT-PRG', 'CV', 'FIRMA', 'YYS'];
  const SET_PT = [
    ['nama', 'Nama badan'], ['no_akta', 'Nomor akta'], ['tgl_akta', 'Tanggal akta', 'date'], ['notaris', 'Notaris'], ['kedudukan', 'Kedudukan'],
    ['alamat', 'Alamat lengkap'], ['kbli', 'Kode KBLI'], ['modal_dasar', 'Modal dasar (Rp)', 'money'], ['modal_ditempatkan', 'Modal ditempatkan (Rp)', 'money'],
    ['modal_disetor', 'Modal disetor (Rp)', 'money'], ['nominal_saham', 'Nilai nominal per saham (Rp)', 'money'], ['jumlah_saham', 'Jumlah saham ditempatkan (lembar)', 'money'],
    ['direktur', 'Direktur'], ['komisaris', 'Komisaris'], ['pemegang_saham', 'Pemegang saham (nama: lembar; …)'], ['pemilik_manfaat', 'Pemilik manfaat (nama: %; …)']];
  const SET_PRG = [['nama', 'Nama PT Perorangan'], ['tgl_akta', 'Tanggal pernyataan', 'date'], ['pendiri', 'Pendiri'], ['nik_pendiri', 'NIK pendiri'], ['kedudukan', 'Kedudukan'], ['alamat', 'Alamat lengkap'],
    ['kbli', 'Kode KBLI'], ['modal_dasar', 'Modal dasar (Rp)', 'money'], ['modal_disetor', 'Modal ditempatkan & disetor (Rp)', 'money'], ['pemilik_manfaat', 'Pemilik manfaat (nama: %)']];
  const SET_SABU = [['nama', 'Nama persekutuan'], ['no_akta', 'Nomor akta'], ['tgl_akta', 'Tanggal akta', 'date'], ['notaris', 'Notaris'], ['kedudukan', 'Kedudukan'], ['alamat', 'Alamat lengkap'],
    ['kbli', 'Kode KBLI / bidang usaha'], ['sekutu_aktif', 'Sekutu aktif / pengurus (nama; …)'], ['sekutu_pasif', 'Sekutu komanditer (nama; …)'], ['modal', 'Total pemasukan (Rp)', 'money'], ['pemilik_manfaat', 'Pemilik manfaat (nama: %; …)']];
  const setFor = (code) => (code === 'PT-PRG' ? SET_PRG : code === 'CV' || code === 'FIRMA' ? SET_SABU : SET_PT);
  let FIELDS = SET_PT;
  const useSet = (code) => (FIELDS = setFor(code));
  const STATUS = { draft: ['Draft', ''], dicek: ['Sudah dicek', 'b'], diinput: ['Sudah diinput ke AHU', 'g'] };
  const norm = (k, v) => { v = String(v ?? '').trim(); if (!v) return ''; const f = FIELDS.find((x) => x[0] === k); if (f && f[2] === 'money') return String(F.parseNum(v)); return v.toLowerCase().replace(/\s+/g, ' ').replace(/[.,]\s*$/, ''); };
  const show = (k, v) => { const f = FIELDS.find((x) => x[0] === k); if (v === '' || v == null) return ''; return f && f[2] === 'money' ? F.num(F.parseNum(v)) : String(v); };

  function prefill(job) {
    const co = job.company_id ? DB.get('SELECT * FROM companies WHERE id=?', [job.company_id]) : null;
    const deed = DB.get("SELECT * FROM deeds WHERE job_id=? AND kind='notaris' ORDER BY id DESC LIMIT 1", [job.id]);
    const off = DB.get('SELECT * FROM office WHERE id=1') || {};
    const bos = co ? DB.all('SELECT * FROM beneficial_owners WHERE company_id=? ORDER BY ownership_pct DESC', [co.id]) : [];
    const d = { notaris: [off.notary_name, off.notary_title].filter(Boolean).join(', '), kedudukan: off.city ? 'Kota ' + off.city : '' };
    if (co) Object.assign(d, { nama: co.name, alamat: co.address || '', kbli: co.kbli_codes || '', modal_dasar: co.modal_dasar || '', modal_ditempatkan: co.modal_disetor || '', modal_disetor: co.modal_disetor || '', direktur: co.director || '' });
    else d.nama = job.subtitle || '';
    if (deed) Object.assign(d, { no_akta: deed.number, tgl_akta: deed.deed_date });
    if (co && co.modal_disetor) { d.nominal_saham = 1000000; d.jumlah_saham = Math.round(co.modal_disetor / 1000000); }
    if (bos.length) d.pemilik_manfaat = bos.map((b) => `${b.name}: ${b.ownership_pct ?? ''}%`).join('; ');
    let det = {}; try { det = JSON.parse((co && co.details) || '{}'); } catch (e) { /* ignore */ }
    const ang = det.anggota || [];
    if (det.kedudukan) d.kedudukan = det.kedudukan;
    if (job.code === 'PT-PRG') { const p0 = ang[0] || {}; Object.assign(d, { pendiri: p0.nama || (co && co.director) || '', nik_pendiri: p0.nik || '', tgl_akta: d.tgl_akta || F.today() }); }
    if (job.code === 'CV' || job.code === 'FIRMA') { Object.assign(d, { sekutu_aktif: ang.filter((a) => job.code === 'FIRMA' || a.peran !== 'komanditer').map((a) => a.nama).join('; '), sekutu_pasif: job.code === 'CV' ? ang.filter((a) => a.peran === 'komanditer').map((a) => a.nama).join('; ') : '-', modal: ang.reduce((x, a) => x + (Number(a.inbreng) || 0), 0) || '' }); }
    else if (ang.some((a) => a.lembar)) { d.pemegang_saham = ang.filter((a) => a.lembar).map((a) => `${a.nama}: ${a.lembar}`).join('; '); d.komisaris = det.komisaris || ''; const nom = det.nominal || 1000000; d.nominal_saham = nom; d.jumlah_saham = ang.reduce((x, a) => x + (Number(a.lembar) || 0), 0); d.modal_ditempatkan = d.jumlah_saham * nom; }
    return d;
  }
  function getPrep(job) {
    let p = DB.get('SELECT * FROM ahu_prep WHERE job_id=?', [job.id]);
    return p ? { id: p.id, status: p.status, checked_at: p.checked_at, entered_at: p.entered_at, deed: JSON.parse(p.deed_data || '{}'), entry: JSON.parse(p.entry_data || '{}') } : { id: null, status: 'draft', deed: prefill(job), entry: {} };
  }
  function compare(p) {
    const out = {}; let filled = 0, bad = 0;
    FIELDS.forEach(([k]) => { const a = norm(k, p.deed[k]), b = norm(k, p.entry[k]); if (!b) { out[k] = 'empty'; return; } filled++; if (a !== b) { out[k] = 'bad'; bad++; } else out[k] = 'ok'; });
    return { out, filled, bad };
  }
  function checks(job, d) {
    const r = []; const n = (k) => F.parseNum(d[k] || 0);
    const pt = /^PT-(DIRI|UBAH|RUPST)$/.test(job.code);
    const names = (k) => String(d[k] || '').split(';').map((x) => x.trim()).filter((x) => x && x !== '-');
    if (job.code === 'PT-PRG') {
      r.push([names('pendiri').length === 1, 'Satu orang pendiri', 'PP 8/2021']);
      r.push([/^\d{16}$/.test(String(d.nik_pendiri || '').replace(/\s/g, '')), 'NIK pendiri 16 digit (WNI)', 'PP 8/2021']);
      if (n('modal_dasar')) { r.push([n('modal_dasar') <= 5e9, `Modal usaha dalam batas Usaha Mikro & Kecil (≤ Rp 5 M di luar tanah & bangunan)`, 'PP 7/2021']); r.push([n('modal_disetor') >= 0.25 * n('modal_dasar') && n('modal_disetor') <= n('modal_dasar'), 'Modal disetor ≥ 25% dan ≤ modal dasar', 'PP 8/2021']); }
    }
    if (job.code === 'CV') r.push([names('sekutu_aktif').length >= 1 && names('sekutu_pasif').length >= 1, 'Minimal 1 sekutu aktif dan 1 sekutu komanditer', 'KUHD Pasal 19']);
    if (job.code === 'FIRMA') r.push([names('sekutu_aktif').length >= 2, 'Minimal 2 sekutu firma', 'KUHD Pasal 16']);
    if ((job.code === 'CV' || job.code === 'FIRMA') && d.tgl_akta) { const age = F.daysBetween(d.tgl_akta, F.today()); r.push([age <= 60, `Pendaftaran SABU ≤ 60 hari sejak akta (${age} hari)`, 'Permenkum 25/2025']); }
    if (pt && n('modal_dasar')) r.push([n('modal_ditempatkan') >= 0.25 * n('modal_dasar'), `Modal ditempatkan ≥ 25% modal dasar (${F.rpShort(0.25 * n('modal_dasar'))})`, 'UUPT Pasal 33']);
    if (pt && n('nominal_saham') && n('jumlah_saham')) r.push([n('nominal_saham') * n('jumlah_saham') === n('modal_ditempatkan'), `Nominal × jumlah saham = modal ditempatkan (${F.rpShort(n('nominal_saham') * n('jumlah_saham'))})`, 'konsistensi']);
    if (pt && n('modal_ditempatkan')) r.push([n('modal_disetor') >= n('modal_ditempatkan'), 'Modal ditempatkan disetor penuh', 'UUPT Pasal 33 ayat (2)']);
    if (d.kbli) r.push([String(d.kbli).split(/[,;\s]+/).filter(Boolean).every((x) => /^\d{5}$/.test(x)), 'Kode KBLI 5 digit (KBLI 2025)', 'PP 28/2025']);
    const bos = String(d.pemilik_manfaat || '').split(';').map((s) => s.trim()).filter(Boolean);
    if (bos.length) { const tot = bos.reduce((s, x) => s + (parseFloat((x.match(/([\d.,]+)\s*%/) || [])[1]?.replace(',', '.')) || 0), 0); r.push([tot <= 100, `Total persentase pemilik manfaat ≤ 100% (${tot}%)`, 'Perpres 13/2018']); }
    else r.push([false, 'Pemilik manfaat diisi', 'Perpres 13/2018']);
    if (d.tgl_akta) {
      const age = F.daysBetween(d.tgl_akta, F.today());
      if (job.code === 'PT-DIRI') r.push([age <= 60, `Permohonan pengesahan ≤ 60 hari sejak akta (${age} hari)`, 'UUPT Pasal 10']);
      if (job.code === 'PT-UBAH') r.push([age <= 30, `Pemberitahuan/permohonan perubahan ≤ 30 hari sejak akta (${age} hari)`, 'UUPT Pasal 21']);
      if (job.code === 'PT-RUPST') r.push([age <= 30, `Laporan tahunan disampaikan ke SABH ≤ 30 hari sejak akta (${age} hari)`, 'Permenkum 49/2025']);
    } else if (job.code !== 'PT-PRG') r.push([false, 'Nomor & tanggal akta tersedia (catat akta di Repertorium)', '']);
    return r;
  }

  function jobsList() {
    return DB.all(`SELECT j.*, s.code, c.name client, co.name company, a.status ahu_status, a.entry_data, a.deed_data FROM jobs j JOIN services s ON s.id=j.service_id
      LEFT JOIN clients c ON c.id=j.client_id LEFT JOIN companies co ON co.id=j.company_id LEFT JOIN ahu_prep a ON a.job_id=j.id
      WHERE s.code IN (${CODES.map(() => '?').join(',')}) AND j.stage<>'batal' ORDER BY (j.stage='selesai'), j.due_date`, CODES);
  }

  function render(el, param) {
    if (param && /^\d+$/.test(param)) return detail(el, Number(param));
    const rows = jobsList().map((j) => { const p = j.ahu_status ? { deed: JSON.parse(j.deed_data || '{}'), entry: JSON.parse(j.entry_data || '{}') } : null; useSet(j.code); j.cmp = p ? compare(p) : null; j.nf = FIELDS.length; j.st = j.ahu_status || 'belum'; return j; });
    const active = rows.filter((r) => r.stage !== 'selesai');
    el.innerHTML = NK.app.pageHead('Persiapan AHU', 'AHU Online (SABH untuk PT & PT Perorangan, SABU untuk CV & Firma) tidak punya API publik — siapkan data dan cocokkan sebelum mengetik di AHU, agar tidak salah input.') +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Pekerjaan badan aktif</div><div class="n">${active.length}</div></div>
        <div class="card kpi"><div class="l">Belum disiapkan</div><div class="n">${active.filter((r) => r.st === 'belum').length}</div></div>
        <div class="card kpi"><div class="l">Ada selisih data</div><div class="n" style="color:var(--red)">${rows.filter((r) => r.cmp && r.cmp.bad).length}</div></div>
        <div class="card kpi"><div class="l">Sudah diinput ke AHU</div><div class="n">${rows.filter((r) => r.st === 'diinput').length}</div></div></div>
      <div class="card"><div id="aT"></div></div>`;
    NK.ui.dataTable($('#aT'), { rows, exportName: 'Persiapan AHU', searchKeys: ['no', 'title', 'company', 'client', 'subtitle'],
      filters: [{ key: 'st', label: 'Status', options: [['belum', 'Belum disiapkan'], ['draft', 'Draft'], ['dicek', 'Sudah dicek'], ['diinput', 'Sudah diinput']] }],
      columns: [
        { key: 'no', label: 'No.', render: (r) => `<span class="mono">${esc(r.no)}</span>` },
        { key: 'title', label: 'Pekerjaan', render: (r) => `<b>${esc(r.title)}</b><div class="sub">${esc(r.company || r.subtitle || r.client || '')}</div>` },
        { key: 'stage', label: 'Tahap', render: (r) => tag(NK.jobs.STAGE_LABEL[r.stage], r.stage === 'selesai' ? 'g' : ''), value: (r) => NK.jobs.STAGE_LABEL[r.stage] },
        { key: 'due_date', label: 'Tenggat', render: (r) => (r.stage === 'selesai' ? '—' : NK.ui.dueTag(r.due_date)) },
        { key: 'st', label: 'Status AHU', render: (r) => (r.st === 'belum' ? tag('belum disiapkan', 'a') : tag(STATUS[r.st][0], STATUS[r.st][1])), value: (r) => (r.st === 'belum' ? 'belum disiapkan' : STATUS[r.st][0]) },
        { key: 'cmp', label: 'Pencocokan', render: (r) => (!r.cmp ? '—' : r.cmp.bad ? tag(r.cmp.bad + ' selisih', 'r') : r.cmp.filled ? tag(`${r.cmp.filled}/${r.nf} cocok`, 'g') : '<span class="small muted">belum diisi</span>'), value: (r) => (r.cmp ? r.cmp.bad + ' selisih' : '') }],
      onRow: (r) => NK.app.go('ahu/' + r.id) });
  }

  function detail(el, jobId) {
    const job = DB.get('SELECT j.*, s.code, s.name service, c.name client, co.name company FROM jobs j JOIN services s ON s.id=j.service_id LEFT JOIN clients c ON c.id=j.client_id LEFT JOIN companies co ON co.id=j.company_id WHERE j.id=?', [jobId]);
    if (!job) { el.innerHTML = NK.ui.empty('Pekerjaan tidak ditemukan', ''); return; }
    useSet(job.code);
    const p = getPrep(job);
    const bos = job.company_id ? DB.all('SELECT * FROM beneficial_owners WHERE company_id=?', [job.company_id]) : [];
    el.innerHTML = `<a href="#/ahu" class="small">← Persiapan AHU</a>` + NK.app.pageHead(job.title + (job.company ? ' — ' + job.company : ''), `<span class="mono">${esc(job.no)}</span> · ${esc(job.service)} · ${tag(STATUS[p.status][0], STATUS[p.status][1])}${p.entered_at ? ' · diinput ' + esc(p.entered_at) : ''}`,
      `<button class="btn" id="aPre">Isi ulang dari data kantor</button><button class="btn" id="aCopyAll">Salin semua</button><button class="btn" id="aPdf">⬇ PDF</button><button class="btn primary" id="aSave">Simpan</button>`) +
      `<div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(280px,1fr);align-items:start">
        <div class="card"><div class="card-h"><h3>Data akta vs. input AHU</h3><span class="hint" id="aSum"></span></div>
          <p class="small muted" style="margin-bottom:10px">Kolom kiri = data dari akta (sumber kebenaran). Klik ⧉ untuk menyalin lalu tempel di AHU Online; ketik/tempel kembali apa yang benar-benar diinput di kolom kanan untuk dicocokkan.</p>
          <div class="ahu-grid" id="aGrid"><div class="h">Isian</div><div class="h">Data akta</div><div class="h">Diinput di AHU</div><div class="h"></div>
          ${FIELDS.map(([k, l]) => `<div class="lbl">${esc(l)}</div><div class="val"><input data-d="${k}" value="${esc(show(k, p.deed[k]))}"></div><div class="val"><input data-e="${k}" value="${esc(show(k, p.entry[k]))}" placeholder="—"></div><div class="row nw" style="gap:2px"><button class="icon-btn" data-cp="${k}" title="Salin">⧉</button><span data-m="${k}"></span></div>`).join('')}</div>
          <div class="row" style="margin-top:10px"><button class="btn sm" id="aMirror">Salin semua data akta ke kolom AHU</button><span class="small muted">gunakan setelah input selesai jika isian identik</span></div></div>
        <div class="stack"><div class="card"><h3>Pemeriksaan otomatis</h3><div class="list small" id="aChk" style="margin-top:8px"></div></div>
          ${job.company_id ? `<div class="card"><h3>Dokumen pemilik manfaat</h3><div class="list small" style="margin-top:8px">${bos.map((b) => { const ok = b.doc_poa && b.doc_statement && b.doc_consent; return `<div class="it">${tag(ok ? '✓' : '!', ok ? 'g' : 'r')}<div><b>${esc(b.name)}</b> · ${b.ownership_pct ?? '?'}%<div class="tiny muted">kuasa ${b.doc_poa ? '✓' : '✗'} · pernyataan ${b.doc_statement ? '✓' : '✗'} · persetujuan ${b.doc_consent ? '✓' : '✗'} · unggah SABH ${b.consent_uploaded_sabh ? '✓' : '✗'}</div></div></div>`; }).join('') || '<div class="muted">Belum ada data BO. ' + (job.company_id ? `<a href="#/kepatuhan/${job.company_id}">Lengkapi</a>` : '') + '</div>'}</div></div>` : ''}
          <div class="card"><h3>Status</h3><div class="stack" style="margin-top:10px">
            <button class="btn" id="aCheck" ${p.status !== 'draft' ? 'disabled' : ''}>Tandai sudah dicek</button>
            <button class="btn primary" id="aEnter" ${p.status === 'diinput' ? 'disabled' : ''}>Tandai sudah diinput ke AHU</button>
            ${p.status !== 'draft' ? '<button class="btn sm" id="aReopen">Buka kembali (draft)</button>' : ''}
            <a class="btn sm" href="#/pekerjaan/${job.id}">Buka pekerjaan</a></div></div></div></div>`;
    const raw = (k, v) => { v = v.trim(); return v && (FIELDS.find((x) => x[0] === k) || [])[2] === 'money' ? F.parseNum(v) : v; };
    const read = () => { const d = {}, e = {}; $$('[data-d]').forEach((x) => (d[x.dataset.d] = raw(x.dataset.d, x.value))); $$('[data-e]').forEach((x) => (e[x.dataset.e] = raw(x.dataset.e, x.value))); return { deed: d, entry: e }; };
    const refreshChecks = () => {
      const cur = read(); const c = compare(cur);
      FIELDS.forEach(([k]) => { const m = $(`[data-m="${k}"]`); const st = c.out[k]; m.innerHTML = st === 'ok' ? '<span style="color:var(--green)">✓</span>' : st === 'bad' ? '<span style="color:var(--red);font-weight:800">≠</span>' : ''; $(`[data-e="${k}"]`).parentElement.className = 'val ' + (st === 'bad' ? 'bad' : st === 'ok' ? 'good' : ''); });
      $('#aSum').innerHTML = c.bad ? tag(c.bad + ' isian berbeda', 'r') : c.filled ? tag(`${c.filled}/${FIELDS.length} cocok`, 'g') : 'kolom AHU belum diisi';
      $('#aChk').innerHTML = checks(job, cur.deed).map(([ok, t, ref]) => `<div class="it">${tag(ok ? '✓' : '!', ok ? 'g' : 'r')}<div>${esc(t)}${ref ? `<div class="tiny muted">${esc(ref)}</div>` : ''}</div></div>`).join('');
      return c;
    };
    $('#aGrid').addEventListener('input', () => { refreshChecks(); NK.app.pageDirty = true; });
    $('#aGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-cp]'); if (!b) return; const v = $(`[data-d="${b.dataset.cp}"]`).value; const k = b.dataset.cp; const raw = FIELDS.find((x) => x[0] === k)[2] === 'money' ? String(F.parseNum(v)) : v; copy(raw); });
    refreshChecks();
    const save = async (extra, label) => {
      const cur = read(); const c = compare(cur);
      await DB.write(label || 'persiapan AHU disimpan', () => {
        const row = Object.assign({ deed_data: JSON.stringify(cur.deed), entry_data: JSON.stringify(cur.entry) }, extra || {});
        const id = DB.val('SELECT id FROM ahu_prep WHERE job_id=?', [jobId]);
        if (id) DB.update('ahu_prep', id, row); else DB.insert('ahu_prep', Object.assign({ job_id: jobId, status: 'draft' }, row));
        DB.log(label || 'menyimpan persiapan AHU', 'jobs', jobId, job.title + (c.bad ? ' · ' + c.bad + ' selisih' : ''));
      });
      return c;
    };
    $('#aSave').onclick = async () => { await save(); toast('Disimpan', 'ok'); NK.app.refresh(); };
    $('#aPre').onclick = async () => { if (!(await NK.ui.confirm('Isi ulang data akta?', 'Kolom data akta akan ditimpa dari data perseroan, akta di repertorium, dan pemilik manfaat.'))) return; const d = prefill(job); $$('[data-d]').forEach((x) => (x.value = show(x.dataset.d, d[x.dataset.d]))); refreshChecks(); };
    $('#aMirror').onclick = () => { $$('[data-d]').forEach((x) => ($(`[data-e="${x.dataset.d}"]`).value = x.value)); refreshChecks(); };
    $('#aCopyAll').onclick = () => { const d = read().deed; copy(FIELDS.map(([k, l]) => `${l}: ${show(k, d[k])}`).join('\n')); };
    $('#aPdf').onclick = () => { const cur = read(); NK.exp.download('pdf', 'Persiapan AHU ' + job.no, ['Isian', 'Data akta', 'Diinput di AHU', 'Cocok'], FIELDS.map(([k, l]) => { const s = compare(cur).out[k]; return [l, show(k, cur.deed[k]), show(k, cur.entry[k]), s === 'ok' ? 'ya' : s === 'bad' ? 'TIDAK' : '-']; }), { title: 'Persiapan AHU — ' + job.title + (job.company ? ' ' + job.company : '') }); };
    $('#aCheck').onclick = async () => { const c = compare(read()); if (checks(job, read().deed).some((x) => !x[0]) && !(await NK.ui.confirm('Ada pemeriksaan yang belum lolos', 'Tetap tandai sudah dicek?'))) return; await save({ status: 'dicek', checked_at: F.nowStamp() }, 'menandai data AHU sudah dicek'); toast('Ditandai sudah dicek' + (c.bad ? ' (masih ada selisih)' : ''), 'ok'); NK.app.refresh(); };
    $('#aEnter').onclick = async () => {
      const c = compare(read());
      if (c.bad && !(await NK.ui.confirm('Masih ada selisih', `${c.bad} isian AHU berbeda dengan akta. Yakin data di AHU sudah benar?`, { danger: true, ok: 'Tetap tandai' }))) return;
      await save({ status: 'diinput', entered_at: F.nowStamp() }, 'menandai data sudah diinput ke AHU');
      toast('Ditandai sudah diinput ke AHU', 'ok'); NK.app.refresh();
    };
    const ro = $('#aReopen'); if (ro) ro.onclick = async () => { await save({ status: 'draft' }, 'membuka kembali persiapan AHU'); NK.app.refresh(); };
  }
  function copy(text) {
    const done = () => toast('Disalin ke clipboard', 'ok');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Gagal menyalin', 'err'); } t.remove(); }
  }

  NK.app.register('ahu', { label: 'Persiapan AHU', icon: 'ahu', perm: 'ahu', section: 'Kepatuhan', render,
    badge: () => { const sql = `SELECT COUNT(*) FROM jobs j JOIN services s ON s.id=j.service_id LEFT JOIN ahu_prep a ON a.job_id=j.id WHERE s.code IN ('PT-DIRI','PT-UBAH','PT-PRG','CV','FIRMA','YYS') AND j.stage='instansi' AND COALESCE(a.status,'draft')<>'diinput'`; return DB.val(sql) || 0; } });
})();
