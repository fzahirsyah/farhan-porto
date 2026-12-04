/* NotaKris — Register Kepatuhan PT: annual report cycle (RUPS ≤ 6 months after FY end → notarial deed →
   SABH ≤ 30 days, Permenkum 49/2025), beneficial-owner documents, KBLI 2025, Excel import, batch RUPS jobs. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db;
  let fy = null, chip = 'all'; const selected = new Set();

  const deadlineOf = (c, year) => NK.rupsDeadline(c.fy_end, year);
  const RUPS_FORMS = ['PT', 'PT PMA']; const LK_FORMS = ['PT Perorangan'];
  const reports = (c) => RUPS_FORMS.includes(c.form || 'PT') || LK_FORMS.includes(c.form);
  const isPrg = (c) => LK_FORMS.includes(c.form);
  function boStatus(companyId) {
    const bos = DB.all('SELECT * FROM beneficial_owners WHERE company_id=?', [companyId]);
    if (!bos.length) return ['belum ada data BO', 'r', 0];
    const missing = bos.some((b) => !(b.doc_poa && b.doc_statement && b.doc_consent && b.consent_uploaded_sabh));
    if (missing) return ['dokumen BO belum lengkap', 'r', 0];
    if (bos.some((b) => b.updated_at && F.daysBetween(b.updated_at, F.today()) > 365)) return ['perlu pembaruan', 'a', 1];
    return ['lengkap', 'g', 1];
  }
  // Display status for the annual report of a company in a fiscal year
  function arStatus(c, ar, year) {
    if (!reports(c)) return { txt: 'tidak wajib (lapor perubahan di SABU)', cls: '', key: 'na' };
    if (!ar) return { txt: 'belum wajib', cls: '', key: 'na' };
    if (isPrg(c) && ar.status !== 'dilaporkan') { const dl = deadlineOf(c, year); return { txt: (dl < F.today() ? 'Lewat batas LK ' : 'Batas lapor LK ') + F.tgl(dl, dl < F.today() ? 'dm' : undefined), cls: dl < F.today() ? 'r' : 'a', key: 'late' }; }
    if (ar.status === 'dilaporkan') return { txt: 'Dilaporkan ' + F.tgl(ar.sabh_date), cls: 'g', key: 'ok' };
    if (ar.deed_date) { const due = F.addDays(ar.deed_date, 30); const n = F.daysFromToday(due); return { txt: n < 0 ? `SABH lewat ${-n} hari` : `Akta ${F.tgl(ar.deed_date, 'dm')} · lapor ≤ ${F.tgl(due, 'dm')}`, cls: n <= 5 ? 'r' : 'a', key: 'late', due }; }
    const dl = deadlineOf(c, year);
    if (ar.rups_date) return { txt: 'RUPS ' + F.tgl(ar.rups_date, 'dm') + (dl < F.today() ? ' (lewat batas)' : ''), cls: dl < F.today() ? 'r' : 'b', key: 'late' };
    return { txt: dl < F.today() ? 'Lewat batas RUPS ' + F.tgl(dl, 'dm') : 'Batas RUPS ' + F.tgl(dl), cls: dl < F.today() ? 'r' : 'a', key: 'late' };
  }
  NK.companyBo = boStatus;

  // Create missing annual-report rows for the fiscal year (companies founded before the FY end). Inside DB.write.
  function pendingFY(year) {
    return DB.all('SELECT * FROM companies').filter(reports).filter((c) => {
      const [m, d] = (c.fy_end || '12-31').split('-'); const fyEnd = (m === '12' ? year : year + 1) + '-' + m + '-' + d;
      if (c.founded_date && c.founded_date > fyEnd) return false;
      if (!c.founded_date && DB.val("SELECT 1 FROM jobs j JOIN services s ON s.id=j.service_id WHERE j.company_id=? AND s.code IN ('PT-DIRI','PT-PRG','CV','FIRMA') AND j.stage NOT IN ('selesai','batal')", [c.id])) return false;
      return !DB.val('SELECT 1 FROM annual_reports WHERE company_id=? AND fiscal_year=?', [c.id, year]);
    });
  }
  function ensureFY(year) {
    const list = pendingFY(year);
    list.forEach((c) => DB.insert('annual_reports', { company_id: c.id, fiscal_year: year, status: 'belum' }));
    return list.length;
  }

  function render(el, param) {
    if (param && /^\d+$/.test(param)) setTimeout(() => companyDrawer(Number(param)), 0);
    fy = fy || Number(F.today().slice(0, 4)) - 1;
    const comps = DB.all(`SELECT co.*, cl.name client_name, ar.id ar_id, ar.status ar_status, ar.rups_date, ar.deed_date, ar.sabh_date, ar.job_id,
      (SELECT j.stage FROM jobs j WHERE j.id=ar.job_id) job_stage FROM companies co LEFT JOIN clients cl ON cl.id=co.client_id
      LEFT JOIN annual_reports ar ON ar.company_id=co.id AND ar.fiscal_year=? ORDER BY co.name`, [fy]);
    comps.forEach((c) => { c.ar = c.ar_id ? { status: c.ar_status, rups_date: c.rups_date, deed_date: c.deed_date, sabh_date: c.sabh_date } : null; c.st = arStatus(c, c.ar, fy); c.bo = boStatus(c.id); });
    const subject = comps.filter((c) => c.ar);
    const reported = subject.filter((c) => c.st.key === 'ok').length;
    const pending = subject.filter((c) => c.st.key === 'late');
    const boOk = comps.filter((c) => c.bo[2]).length;
    const kbliOld = comps.filter((c) => c.kbli_version !== '2025');
    const missing = pendingFY(fy).length;
    const years = [...new Set([fy, Number(F.today().slice(0, 4)) - 1, ...DB.all('SELECT DISTINCT fiscal_year y FROM annual_reports').map((r) => r.y)])].sort().reverse();
    const fee = NK.auth.can('biaya') ? DB.val("SELECT default_fee FROM services WHERE code='PT-RUPST'") || 0 : 0;
    const noJob = pending.filter((c) => !c.job_id).length;

    el.innerHTML = NK.app.pageHead('Register Kepatuhan PT', `Laporan tahunan (Permenkum 49/2025), dokumen pemilik manfaat, dan KBLI 2025 · ${comps.length} perseroan`,
      `<select class="input" id="fySel" style="width:auto">${years.map((y) => `<option value="${y}" ${y === fy ? 'selected' : ''}>Tahun buku ${y}</option>`).join('')}</select>
       <button class="btn" id="kImp">Impor Excel</button><button class="btn" id="kAdd">+ Perseroan lama</button><button class="btn primary" id="kNew">+ Buat badan usaha</button>`) +
      (missing ? `<div class="notice info" style="margin-bottom:14px">${missing} perseroan belum punya catatan laporan tahunan TB ${fy}. <button class="btn sm" id="kEnsure">Siapkan TB ${fy}</button></div>` : '') +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Laporan tahunan TB ${fy}</div><div class="n">${reported}/${subject.length}</div><div class="bar" style="margin-top:8px"><i style="width:${subject.length ? (reported / subject.length) * 100 : 0}%"></i></div></div>
        <div class="card kpi"><div class="l">Dokumen BO lengkap</div><div class="n">${boOk}/${comps.length}</div><div class="bar" style="margin-top:8px"><i style="width:${comps.length ? (boOk / comps.length) * 100 : 0}%"></i></div></div>
        <div class="card kpi"><div class="l">Masih KBLI lama</div><div class="n">${kbliOld.length}</div><div class="d">${kbliOld.filter((c) => c.purpose_change_needed).length} perlu ubah maksud & tujuan</div></div>
        <div class="card kpi"><div class="l">Potensi akta RUPS tahunan</div><div class="n">${noJob}</div><div class="d">${fee ? '± ' + F.rpShort(fee * noJob) + ' honorarium' : 'belum ada pekerjaannya'}</div></div></div>
      <div class="card"><div class="toolbar row">
        ${[['all', 'Semua', comps.length], ['late', 'Belum lapor', pending.length], ['bo', 'BO belum lengkap', comps.length - boOk], ['kbli', 'KBLI lama', kbliOld.length]].map(([k, l, n]) => `<button class="chip ${chip === k ? 'on' : ''}" data-chip="${k}">${l} <span style="opacity:.7">${n}</span></button>`).join('')}
        <span class="spacer"></span><span class="small muted" id="selN">${selected.size} dipilih</span>
        <button class="btn sm" id="bMail" ${selected.size ? '' : 'disabled'}>Kirim pengingat email</button>
        <button class="btn sm gold" id="bJob" ${selected.size ? '' : 'disabled'}>Buat pekerjaan RUPS (batch)</button></div><div id="kT"></div></div>`;
    const rows = comps.filter((c) => chip === 'all' || (chip === 'late' && c.st.key === 'late') || (chip === 'bo' && !c.bo[2]) || (chip === 'kbli' && c.kbli_version !== '2025'));
    NK.ui.dataTable($('#kT'), {
      rows, exportName: 'Register kepatuhan PT TB ' + fy, searchKeys: ['name', 'director', 'client_name', 'kbli_codes'],
      columns: [
        { key: 'sel', label: '', sortable: false, hideExport: true, width: '30px', render: (r) => `<input type="checkbox" data-sel="${r.id}" ${selected.has(r.id) ? 'checked' : ''} ${r.st.key === 'late' ? '' : 'disabled'} style="accent-color:var(--plum)">` },
        { key: 'name', label: 'Badan usaha', render: (r) => `<b>${esc(r.name)}</b> ${(r.form || 'PT') !== 'PT' ? tag(r.form, r.form === 'PT Perorangan' ? 'b' : 'p') : ''}<div class="sub">${r.form === 'CV' || r.form === 'Firma' ? 'Pengurus' : 'Direktur'}: ${esc(r.director || '—')}</div>` },
        { key: 'fy_end', label: 'Akhir tahun buku', render: (r) => `<span class="small">${esc(r.fy_end.split('-').reverse().join('/'))}</span>` },
        { key: 'st', label: 'Laporan tahunan TB ' + fy, render: (r) => tag(r.st.txt, r.st.cls), value: (r) => r.st.txt },
        { key: 'job', label: 'Pekerjaan', render: (r) => (r.job_id ? `<a href="#/pekerjaan/${r.job_id}">${tag(NK.jobs.STAGE_LABEL[r.job_stage] || 'ada', 'b')}</a>` : '—'), value: (r) => (r.job_id ? NK.jobs.STAGE_LABEL[r.job_stage] : '') },
        { key: 'bo', label: 'Pemilik manfaat', render: (r) => tag(r.bo[0], r.bo[1]), value: (r) => r.bo[0] },
        { key: 'kbli_version', label: 'KBLI', render: (r) => tag('KBLI ' + r.kbli_version, r.kbli_version === '2025' ? 'g' : 'a') + (r.purpose_change_needed ? ' ' + tag('ubah AD', 'r') : '') }
      ],
      onRow: (r) => companyDrawer(r.id)
    });
    $('#fySel').onchange = (e) => { fy = Number(e.target.value); selected.clear(); NK.app.refresh(); };
    $$('[data-chip]').forEach((b) => (b.onclick = () => { chip = b.dataset.chip; NK.app.refresh(); }));
    $('#kAdd').onclick = () => companyDrawer(null);
    $('#kNew').onclick = () => NK.badanWizard();
    $('#kImp').onclick = importDrawer;
    const en = $('#kEnsure'); if (en) en.onclick = async () => { const n = await DB.write('menyiapkan laporan tahunan TB ' + fy, () => { const n = ensureFY(fy); DB.log('menyiapkan laporan tahunan', 'annual_reports', null, 'TB ' + fy + ': ' + n + ' perseroan'); return n; }); toast(n + ' catatan dibuat', 'ok'); NK.app.refresh(); };
    $('#kT').addEventListener('change', (e) => { const s = e.target.closest('[data-sel]'); if (!s) return; const id = Number(s.dataset.sel); s.checked ? selected.add(id) : selected.delete(id); $('#selN').textContent = selected.size + ' dipilih'; $('#bMail').disabled = $('#bJob').disabled = !selected.size; });
    $('#bJob').onclick = () => batchJobs([...selected]);
    $('#bMail').onclick = () => batchMail([...selected]);
  }

  async function batchJobs(ids) {
    const svc = DB.get("SELECT * FROM services WHERE code='PT-RUPST'");
    if (!svc) return toast('Layanan "Akta RUPS Tahunan" (PT-RUPST) tidak ditemukan di Pengaturan → Layanan', 'err');
    const res = await DB.write('pekerjaan RUPS tahunan dibuat (batch)', () => {
      let made = 0, skip = 0;
      ids.forEach((id) => {
        const c = DB.get('SELECT * FROM companies WHERE id=?', [id]);
        if (!RUPS_FORMS.includes(c.form || 'PT')) { skip++; return; }
        let ar = DB.get('SELECT * FROM annual_reports WHERE company_id=? AND fiscal_year=?', [id, fy]);
        if (!ar) { DB.insert('annual_reports', { company_id: id, fiscal_year: fy, status: 'belum' }); ar = DB.get('SELECT * FROM annual_reports WHERE company_id=? AND fiscal_year=?', [id, fy]); }
        if (ar.job_id && DB.val("SELECT 1 FROM jobs WHERE id=? AND stage<>'batal'", [ar.job_id])) { skip++; return; }
        const due = [deadlineOf(c, fy), F.addDays(F.today(), 14)].filter((x) => x >= F.today()).sort()[0] || F.addDays(F.today(), 7);
        const jid = NK.jobs.create({ service_id: svc.id, client_id: c.client_id, company_id: id, title: 'Akta RUPS Tahunan', subtitle: c.name + ' · TB ' + fy, due_date: due, value: svc.default_fee, pic_user_id: (NK.jobs.suggest('N') || {}).id || null });
        DB.run("UPDATE annual_reports SET job_id=?, status=CASE WHEN status='belum' THEN 'dijadwalkan' ELSE status END WHERE id=?", [jid, ar.id]);
        made++;
      });
      return { made, skip };
    });
    selected.clear(); toast(`${res.made} pekerjaan dibuat${res.skip ? ', ' + res.skip + ' sudah punya pekerjaan' : ''}`, 'ok'); NK.app.refresh();
  }
  async function batchMail(ids) {
    const off = DB.get('SELECT * FROM office WHERE id=1');
    const n = await DB.write('pengingat laporan tahunan dikirim', () => {
      let n = 0;
      ids.forEach((id) => {
        const c = DB.get('SELECT * FROM companies WHERE id=?', [id]); const to = c.director_email || DB.val('SELECT email FROM clients WHERE id=?', [c.client_id]);
        if (!to) return; n++;
        DB.email(to, c.director, 'Pengingat laporan tahunan ' + c.name + ' TB ' + fy, `Yth. Bapak/Ibu ${c.director || 'Direksi'} ${c.name},\n\nSesuai Permenkum 49/2025, persetujuan laporan tahunan TB ${fy} wajib diputuskan dalam RUPS paling lambat ${F.tgl(deadlineOf(c, fy), 'long')}, dituangkan dalam akta notaris, dan disampaikan melalui SABH paling lambat 30 hari sejak akta. Perseroan yang tidak melapor dapat dikenai teguran dan pemblokiran akses SABH.\n\nMohon kirimkan laporan tahunan & laporan keuangan agar kami dapat menyiapkan aktanya.\n\nSalam,\n${off.name}`, 'pengingat', c.client_id);
        if (c.client_id) DB.notify('klien', 'Pengingat laporan tahunan TB ' + fy, c.name, { client_id: c.client_id });
      });
      DB.log('mengirim pengingat laporan tahunan', 'companies', null, n + ' perseroan');
      return n;
    });
    selected.clear(); toast(n + ' email masuk Outbox', 'ok'); NK.app.refresh();
  }

  // ---------- company drawer ----------
  function companyDrawer(id) {
    const isNew = !id;
    const c = isNew ? { form: 'PT', fy_end: '12-31', kbli_version: '2025' } : DB.get('SELECT * FROM companies WHERE id=?', [id]);
    if (!c) return;
    const ar = isNew ? null : DB.get('SELECT * FROM annual_reports WHERE company_id=? AND fiscal_year=?', [id, fy]);
    const hist = isNew ? [] : DB.all('SELECT * FROM annual_reports WHERE company_id=? ORDER BY fiscal_year DESC', [id]);
    const bos = isNew ? [] : DB.all('SELECT * FROM beneficial_owners WHERE company_id=? ORDER BY ownership_pct DESC', [id]);
    const jobs = isNew ? [] : DB.all("SELECT id,no,title,stage FROM jobs WHERE company_id=? ORDER BY id DESC", [id]);
    const fields = [
      { name: 'name', label: 'Nama perseroan', required: true }, { name: 'form', label: 'Bentuk', type: 'select', options: ['PT', 'PT Perorangan', 'PT PMA', 'CV', 'Firma', 'Yayasan', 'Koperasi'].map((x) => [x, x]) },
      { name: 'client_id', label: 'Klien terkait', type: 'select', placeholder: '— otomatis buat klien badan —', options: DB.all('SELECT id,name FROM clients ORDER BY name').map((x) => [x.id, x.name]) },
      { name: 'sk_no', label: 'Nomor SK pengesahan' }, { name: 'founded_date', label: 'Tanggal pendirian', type: 'date' },
      { name: 'director', label: 'Direktur' }, { name: 'director_email', label: 'Email direktur', type: 'email' },
      { name: 'fy_end', label: 'Akhir tahun buku (BB-HH)', required: true, pattern: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, patternMsg: 'Format BB-HH, mis. 12-31' },
      { name: 'kbli_version', label: 'Versi KBLI', type: 'select', options: [['2025', 'KBLI 2025'], ['2020', 'KBLI 2020'], ['2017', 'KBLI 2017 / lebih lama']] }, { name: 'kbli_codes', label: 'Kode KBLI' },
      { name: 'purpose_change_needed', label: 'Penyesuaian KBLI mengubah maksud & tujuan (perlu akta perubahan AD)', type: 'checkbox', full: true },
      { name: 'modal_dasar', label: 'Modal dasar', type: 'money' }, { name: 'modal_disetor', label: 'Modal ditempatkan/disetor', type: 'money' },
      { name: 'address', label: 'Alamat', full: true }, { name: 'notes', label: 'Catatan', type: 'textarea', full: true, rows: 2 }];
    const arFields = [{ name: 'rups_date', label: 'Tanggal RUPS tahunan', type: 'date' }, { name: 'deed_date', label: 'Tanggal akta persetujuan', type: 'date' }, { name: 'sabh_date', label: 'Tanggal lapor SABH', type: 'date' }];
    const st = !isNew ? arStatus(c, ar, fy) : null;
    NK.ui.drawer.open({ title: isNew ? 'Perseroan baru' : c.name, wide: true,
      body: `<div id="cof">${NK.ui.formHTML(fields, c)}</div>
        ${isNew ? '' : `<div class="card" style="padding:14px;margin-top:16px"><div class="card-h"><h3>Laporan tahunan TB ${fy}</h3>${st ? tag(st.txt, st.cls) : ''}</div>
          ${!reports(c) ? `<div class="notice info small">${esc(c.form)} tidak wajib menyampaikan laporan tahunan ke Kemenkum. Perubahan nama, kegiatan, kedudukan, sekutu, atau pengurus wajib didaftarkan di SABU paling lambat 30 hari sejak akta perubahan (Permenkum 25/2025).</div>`
            : isPrg(c) ? `<p class="small muted" style="margin-bottom:8px">PT Perorangan: laporan keuangan disampaikan lewat SABH paling lambat <b>${F.tgl(deadlineOf(c, fy), 'long')}</b> (6 bulan setelah akhir tahun buku, PP 8/2021). Tanpa RUPS dan akta.</p><div id="arf">${NK.ui.formHTML(arFields.filter((f) => f.name === 'sabh_date').map((f) => Object.assign({}, f, { label: 'Tanggal lapor laporan keuangan di SABH' })), ar || {})}</div>`
            : `<p class="small muted" style="margin-bottom:8px">Batas RUPS: <b>${F.tgl(deadlineOf(c, fy), 'long')}</b> · lapor SABH maks. 30 hari sejak akta.</p><div id="arf">${NK.ui.formHTML(arFields, ar || {})}</div>`}
          ${hist.length > 1 ? `<div class="small muted" style="margin-top:10px">Riwayat: ${hist.map((h) => `TB ${h.fiscal_year}: ${h.status}`).join(' · ')}</div>` : ''}</div>
        <div class="card" style="padding:14px;margin-top:16px"><div class="card-h"><h3>Pemilik manfaat (BO)</h3><button class="btn sm" id="boAdd" style="margin-left:auto">+ Pemilik manfaat</button></div>
          <p class="small muted" style="margin-bottom:8px">Notaris menyimpan surat kuasa direksi, surat pernyataan BO, dan surat persetujuan BO; persetujuan BO wajib diunggah ke SABH.</p>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nama</th><th>%</th><th>Dasar</th><th>Kuasa direksi</th><th>Pernyataan</th><th>Persetujuan</th><th>Unggah SABH</th><th></th></tr></thead><tbody>
          ${bos.map((b) => `<tr data-bo="${b.id}"><td><b>${esc(b.name)}</b><div class="sub">${esc(b.nik || '')}</div></td><td>${b.ownership_pct ?? ''}</td><td class="small">${esc(b.control_basis || '')}</td>
            ${['doc_poa', 'doc_statement', 'doc_consent', 'consent_uploaded_sabh'].map((k) => `<td><input type="checkbox" data-bof="${k}" ${b[k] ? 'checked' : ''} style="accent-color:var(--plum)"></td>`).join('')}
            <td><button class="btn sm" data-boe="${b.id}">Ubah</button></td></tr>`).join('') || '<tr><td colspan="8" class="small muted">Belum ada data pemilik manfaat.</td></tr>'}</tbody></table></div></div>
        ${jobs.length ? `<div class="card" style="padding:14px;margin-top:16px"><h3>Pekerjaan</h3><div class="list small">${jobs.map((j) => `<a class="it" href="#/pekerjaan/${j.id}" style="text-decoration:none;color:inherit"><span class="mono">${esc(j.no)}</span> ${esc(j.title)}<span class="spacer"></span>${tag(NK.jobs.STAGE_LABEL[j.stage])}</a>`).join('')}</div></div>` : ''}`}`,
      footer: '<button class="btn primary" id="coSave">Simpan</button>',
      onMount(b, d) {
        NK.ui.bindMoney(b);
        d.querySelector('#coSave').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#cof'), fields); if (!v) return;
          const a = isNew || !b.querySelector('#arf') ? null : NK.ui.readForm(b.querySelector('#arf'), arFields);
          v.client_id = v.client_id ? Number(v.client_id) : null;
          const newId = await DB.write(isNew ? 'perseroan baru' : 'data perseroan diperbarui', () => {
            if (!v.client_id) v.client_id = DB.insert('clients', { kind: 'badan', name: v.name, company_form: v.form, sk_no: v.sk_no, representative: v.director ? v.director + ' (Direktur)' : null, email: v.director_email || null, created_at: F.nowStamp(), updated_at: F.nowStamp(), screening_status: 'belum' });
            let cid = id;
            if (isNew) { cid = DB.insert('companies', Object.assign(v, { created_at: F.nowStamp() })); ensureFY(fy); }
            else DB.update('companies', id, v);
            if (a) {
              const status = a.sabh_date ? 'dilaporkan' : a.deed_date ? 'akta' : a.rups_date ? 'dijadwalkan' : 'belum';
              if (ar) DB.update('annual_reports', ar.id, Object.assign(a, { status })); else DB.insert('annual_reports', Object.assign(a, { company_id: id, fiscal_year: fy, status }));
              if (a.sabh_date && (!ar || !ar.sabh_date) && c.client_id) DB.notify('klien', 'Laporan tahunan TB ' + fy + ' telah disampaikan ke SABH', c.name, { client_id: c.client_id });
            }
            DB.log(isNew ? 'menambah perseroan' : 'mengubah data perseroan', 'companies', cid, v.name);
            return cid;
          });
          NK.ui.drawer.close(); toast('Disimpan', 'ok'); NK.app.refresh(); if (isNew) companyDrawer(newId);
        };
        if (isNew) return;
        b.querySelectorAll('[data-bof]').forEach((x) => (x.onchange = async () => {
          const bid = Number(x.closest('[data-bo]').dataset.bo);
          await DB.write('dokumen BO diperbarui', () => { DB.run(`UPDATE beneficial_owners SET ${x.dataset.bof}=?, updated_at=? WHERE id=?`, [x.checked ? 1 : 0, F.today(), bid]); DB.log('memperbarui dokumen pemilik manfaat', 'companies', id, c.name); });
          NK.app.refresh();
        }));
        b.querySelector('#boAdd').onclick = () => boDrawer(id, null);
        b.querySelectorAll('[data-boe]').forEach((x) => (x.onclick = () => boDrawer(id, DB.get('SELECT * FROM beneficial_owners WHERE id=?', [Number(x.dataset.boe)]))));
      } });
  }
  function boDrawer(companyId, bo) {
    const isNew = !bo; bo = bo || { control_basis: 'Kepemilikan saham > 25%' };
    const fields = [{ name: 'name', label: 'Nama', required: true }, { name: 'nik', label: 'NIK / paspor' }, { name: 'ownership_pct', label: 'Kepemilikan (%)', type: 'number', step: '0.01' },
      { name: 'control_basis', label: 'Dasar sebagai pemilik manfaat', type: 'select', options: ['Kepemilikan saham > 25%', 'Hak suara > 25%', 'Menerima keuntungan > 25%', 'Pengendali (menunjuk direksi/komisaris)', 'Kewenangan mempengaruhi tanpa otorisasi', 'Penerima manfaat'].map((x) => [x, x]) },
      { name: 'doc_poa', label: 'Surat kuasa direksi kepada notaris', type: 'checkbox', full: true }, { name: 'doc_statement', label: 'Surat pernyataan pemilik manfaat', type: 'checkbox', full: true },
      { name: 'doc_consent', label: 'Surat persetujuan pemilik manfaat', type: 'checkbox', full: true }, { name: 'consent_uploaded_sabh', label: 'Persetujuan sudah diunggah ke SABH', type: 'checkbox', full: true }];
    NK.ui.drawer.open({ title: isNew ? 'Pemilik manfaat baru' : bo.name, body: `<div id="bf">${NK.ui.formHTML(fields, bo)}</div>`,
      footer: `${!isNew && NK.auth.can('hapus') ? '<button class="btn" id="bDel">Hapus</button>' : ''}<span class="spacer"></span><button class="btn" id="bBack">Kembali</button><button class="btn primary" id="bSave">Simpan</button>`,
      onMount(b, d) {
        d.querySelector('#bBack').onclick = () => companyDrawer(companyId);
        d.querySelector('#bSave').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#bf'), fields); if (!v) return;
          await DB.write('pemilik manfaat disimpan', () => { v.updated_at = F.today(); if (isNew) DB.insert('beneficial_owners', Object.assign(v, { company_id: companyId })); else DB.update('beneficial_owners', bo.id, v); DB.log((isNew ? 'menambah' : 'mengubah') + ' pemilik manfaat', 'companies', companyId, v.name); });
          NK.app.refresh(); companyDrawer(companyId);
        };
        const del = d.querySelector('#bDel');
        if (del) del.onclick = async () => { await DB.write('pemilik manfaat dihapus', () => DB.run('DELETE FROM beneficial_owners WHERE id=?', [bo.id])); NK.app.refresh(); companyDrawer(companyId); };
      } });
  }

  // ---------- Excel import ----------
  const COLS = ['Nama PT', 'Direktur', 'Email direktur', 'Akhir tahun buku (BB-HH)', 'Versi KBLI', 'Kode KBLI', 'Nomor SK', 'Tanggal pendirian (YYYY-MM-DD)'];
  function importDrawer() {
    NK.ui.drawer.open({ title: 'Impor perseroan dari Excel', body: `<p class="small muted">Gunakan templat dengan kolom: ${COLS.map((c) => '<b>' + esc(c) + '</b>').join(', ')}. Perseroan dengan nama yang sudah ada akan dilewati. Klien badan dibuat otomatis.</p>
      <div class="row" style="margin-top:14px"><button class="btn" id="tpl">⬇ Unduh templat</button><button class="btn primary" id="pick">Pilih file Excel/CSV</button></div><div id="impRes" style="margin-top:14px"></div>`,
      onMount(b) {
        b.querySelector('#tpl').onclick = () => { const ws = XLSX.utils.aoa_to_sheet([COLS, ['PT Contoh Sejahtera', 'Budi', 'budi@contoh.id', '12-31', '2025', '46100', 'AHU-0001234.AH.01.01.Tahun 2020', '2020-01-15']]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Perseroan'); XLSX.writeFile(wb, 'templat_impor_perseroan.xlsx'); };
        b.querySelector('#pick').onclick = async () => {
          const f = await NK.files.pick('.xlsx,.xls,.csv'); if (!f) return;
          const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true }); const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
          const g = (r, i) => String(r[COLS[i]] ?? '').trim();
          const res = await DB.write('impor perseroan dari Excel', () => {
            let added = 0, skipped = 0;
            rows.forEach((r) => {
              const name = g(r, 0); if (!name) return;
              if (DB.val('SELECT 1 FROM companies WHERE lower(name)=lower(?)', [name])) { skipped++; return; }
              const fd = r[COLS[7]] instanceof Date ? F.iso(r[COLS[7]]) : g(r, 7) || null;
              const cl = DB.val('SELECT id FROM clients WHERE lower(name)=lower(?)', [name]) || DB.insert('clients', { kind: 'badan', name, company_form: 'PT', sk_no: g(r, 6) || null, representative: g(r, 1) ? g(r, 1) + ' (Direktur)' : null, email: g(r, 2) || null, created_at: F.nowStamp(), updated_at: F.nowStamp(), screening_status: 'belum' });
              DB.insert('companies', { client_id: cl, name, director: g(r, 1) || null, director_email: g(r, 2) || null, fy_end: /^\d{2}-\d{2}$/.test(g(r, 3)) ? g(r, 3) : '12-31', kbli_version: ['2025', '2020', '2017'].includes(g(r, 4)) ? g(r, 4) : '2020', kbli_codes: g(r, 5) || null, sk_no: g(r, 6) || null, founded_date: fd, created_at: F.nowStamp() });
              added++;
            });
            ensureFY(fy);
            DB.log('mengimpor perseroan dari Excel', 'companies', null, added + ' ditambah, ' + skipped + ' dilewati');
            return { added, skipped };
          });
          b.querySelector('#impRes').innerHTML = `<div class="notice ok">${res.added} perseroan ditambahkan, ${res.skipped} dilewati (sudah ada).</div>`;
          NK.app.refresh();
        };
      } });
  }

  NK.companyDrawer = companyDrawer;
  NK.app.register('kepatuhan', { label: 'Register Kepatuhan PT', icon: 'pt', perm: 'kepatuhan', section: 'Kepatuhan', render,
    badge: () => { const y = Number(F.today().slice(0, 4)) - 1; return DB.val("SELECT COUNT(*) FROM annual_reports WHERE fiscal_year=? AND status<>'dilaporkan'", [y]) || 0; } });
})();
