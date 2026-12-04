/* NotaKris — Klien & PMPJ (know-your-client per Permenkum 10/2026):
   client records, risk assessment (profile/business/country/service), PEP, sanctions screening,
   identity documents, enhanced due diligence, LTKM drafts (3 working days to PPATK), portal access. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $ } = NK.ui; const DB = NK.db;

  const RISK_TAG = { rendah: 'g', menengah: 'a', tinggi: 'r' };
  const KYC = ['belum lengkap', 'lengkap', 'perlu EDD', 'EDD selesai', 'ditolak'];
  const FACTOR = { 1: 'Rendah', 2: 'Sedang', 3: 'Tinggi' };

  function riskLevel(c) {
    const f = [c.risk_profile, c.risk_business, c.risk_country, c.risk_service].map(Number);
    if (Number(c.pep) || f.some((x) => x >= 3)) return 'tinggi';
    return f.reduce((a, b) => a + b, 0) >= 6 ? 'menengah' : 'rendah';
  }
  const norm = (s) => String(s || '').toLowerCase().replace(/^(bpk|ibu|sdr|sdri|dr|h|hj|ir|drs|prof)\.?\s+/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // Returns sanction list rows that match the client by NIK or by name tokens.
  function screen(c) {
    const n = norm(c.name).split(' ').filter((t) => t.length > 2);
    return DB.all('SELECT * FROM sanctions').filter((s) => {
      if (c.nik && s.nik && c.nik === s.nik) return true;
      const sn = norm(s.name.replace(/^contoh\s*[—-]\s*/i, ''));
      return n.length >= 2 && n.every((t) => sn.includes(t));
    });
  }
  NK.pmpj = { riskLevel, screen };

  // ---------- list ----------
  function render(el, param) {
    if (param && /^\d+$/.test(param)) return renderDetail(el, Number(param));
    const rows = DB.all(`SELECT c.*, (SELECT COUNT(*) FROM jobs j WHERE j.client_id=c.id AND j.stage NOT IN ('selesai','batal')) jobs,
      (SELECT COUNT(*) FROM documents d WHERE d.client_id=c.id) docs FROM clients c ORDER BY c.name`);
    const k = DB.get("SELECT COUNT(*) n, SUM(risk_level='tinggi') hi, SUM(pep=1) pep, SUM(kyc_status='perlu EDD') edd, SUM(screening_status='cocok') hit FROM clients");
    const ltkm = DB.val("SELECT COUNT(*) FROM ltkm WHERE status='draft'");
    el.innerHTML = NK.app.pageHead('Klien & PMPJ', 'Identifikasi, verifikasi, dan pemantauan pengguna jasa (Permenkum 10/2026)',
      `<button class="btn" id="kScreen">Skrining ulang semua</button><button class="btn" id="kSanc">Daftar sanksi</button><button class="btn primary" id="kAdd">+ Klien</button>`) +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Klien</div><div class="n">${k.n}</div></div>
        <div class="card kpi"><div class="l">Risiko tinggi</div><div class="n">${k.hi || 0}</div><div class="d">PEP ${k.pep || 0}</div></div>
        <div class="card kpi"><div class="l">Perlu identifikasi mendalam (EDD)</div><div class="n">${k.edd || 0}</div></div>
        <div class="card kpi"><div class="l">Draf LTKM</div><div class="n" style="${ltkm ? 'color:var(--red)' : ''}">${ltkm}</div><div class="d">${k.hit ? k.hit + ' cocok daftar sanksi' : 'Batas lapor PPATK 3 hari kerja'}</div></div></div>
      <div class="card"><div id="kTbl"></div></div>`;
    NK.ui.dataTable($('#kTbl'), {
      rows, exportName: 'Daftar klien', searchKeys: ['name', 'nik', 'email', 'phone', 'representative', 'npwp'],
      filters: [{ key: 'kind', label: 'Jenis', options: [['perorangan', 'Perorangan'], ['badan', 'Badan']] },
        { key: 'risk_level', label: 'Risiko', options: [['rendah', 'Rendah'], ['menengah', 'Menengah'], ['tinggi', 'Tinggi']] },
        { key: 'kyc_status', label: 'Status PMPJ', options: KYC.map((x) => [x, x]) }],
      columns: [
        { key: 'name', label: 'Pengguna jasa', render: (r) => `<b>${esc(r.name)}</b><div class="sub">${esc(r.kind === 'badan' ? r.representative || '' : r.nik || r.nationality || '')}${r.email ? ' · ' + esc(r.email) : ''}</div>` },
        { key: 'kind', label: 'Jenis', render: (r) => (r.kind === 'badan' ? tag('Badan', 'b') : tag('Perorangan')), value: (r) => r.kind },
        { key: 'risk_level', label: 'Risiko', render: (r) => tag(r.risk_level, RISK_TAG[r.risk_level]) + (r.pep ? ' ' + tag('PEP', 'r') : '') },
        { key: 'screening_status', label: 'Skrining', render: (r) => (r.screening_status === 'bersih' ? tag('bersih', 'g') : r.screening_status === 'cocok' ? tag('COCOK — periksa', 'r') : tag('belum')) },
        { key: 'kyc_status', label: 'PMPJ', render: (r) => tag(r.kyc_status, r.kyc_status === 'lengkap' || r.kyc_status === 'EDD selesai' ? 'g' : r.kyc_status === 'perlu EDD' || r.kyc_status === 'ditolak' ? 'r' : 'a') },
        { key: 'jobs', label: 'Pekerjaan aktif', num: true },
        { key: 'docs', label: 'Dokumen', num: true }
      ],
      onRow: (r) => (location.hash = '#/klien/' + r.id)
    });
    $('#kAdd').onclick = () => clientDrawer(null);
    $('#kSanc').onclick = sanctionsDrawer;
    $('#kScreen').onclick = async () => {
      let hits = 0;
      await DB.write('skrining ulang semua klien', () => {
        DB.all('SELECT * FROM clients').forEach((c) => { const m = screen(c); if (m.length) hits++; DB.run('UPDATE clients SET screening_status=?, screening_date=? WHERE id=?', [m.length ? 'cocok' : 'bersih', F.today(), c.id]); });
        DB.log('skrining ulang semua klien', 'clients', null, hits + ' kecocokan');
      });
      toast(hits ? hits + ' klien cocok dengan daftar sanksi — periksa!' : 'Semua klien bersih', hits ? 'err' : 'ok'); NK.app.refresh();
    };
  }

  // ---------- add / edit ----------
  function fieldsFor(kind) {
    const common = [{ name: 'kind', label: 'Jenis pengguna jasa', type: 'select', options: [['perorangan', 'Perorangan'], ['badan', 'Badan / korporasi']] }];
    const person = [{ section: 'Identitas' }, { name: 'name', label: 'Nama lengkap', required: true }, { name: 'nik', label: 'NIK / nomor paspor' },
      { name: 'npwp', label: 'NPWP' }, { name: 'nationality', label: 'Kewarganegaraan', default: 'WNI' }, { name: 'birth_place', label: 'Tempat lahir' }, { name: 'birth_date', label: 'Tanggal lahir', type: 'date' },
      { name: 'gender', label: 'Jenis kelamin', type: 'select', options: [['', '-'], ['L', 'Laki-laki'], ['P', 'Perempuan']] }, { name: 'occupation', label: 'Pekerjaan' }];
    const corp = [{ section: 'Identitas badan' }, { name: 'name', label: 'Nama badan', required: true }, { name: 'company_form', label: 'Bentuk', type: 'select', options: ['PT', 'CV', 'Yayasan', 'Koperasi', 'Bank', 'Lainnya'].map((x) => [x, x]) },
      { name: 'sk_no', label: 'Nomor SK pengesahan' }, { name: 'nib', label: 'NIB' }, { name: 'npwp', label: 'NPWP' }, { name: 'business_field', label: 'Bidang usaha' },
      { name: 'representative', label: 'Pihak yang mewakili (nama & jabatan)', full: true }];
    const contact = [{ section: 'Kontak' }, { name: 'address', label: 'Alamat', full: true }, { name: 'city', label: 'Kota' }, { name: 'phone', label: 'Telepon' },
      { name: 'email', label: 'Email (dipakai untuk Portal Klien)', type: 'email' }, { name: 'portal_enabled', label: 'Boleh masuk Portal Klien', type: 'checkbox', default: 1 },
      { section: 'Profil transaksi' }, { name: 'source_of_funds', label: 'Sumber dana' }, { name: 'purpose', label: 'Maksud & tujuan hubungan usaha' }, { name: 'notes', label: 'Catatan', type: 'textarea', full: true }];
    return common.concat(kind === 'badan' ? corp : person, contact);
  }
  function clientDrawer(c, onSaved) {
    const isNew = !c; c = c || { kind: 'perorangan', nationality: 'WNI', portal_enabled: 1, city: (DB.get('SELECT city FROM office WHERE id=1') || {}).city };
    let kind = c.kind;
    const draw = (vals) => {
      const fields = fieldsFor(kind);
      NK.ui.drawer.open({ title: isNew ? 'Klien baru' : 'Ubah data klien', wide: true, body: `<div id="cf">${NK.ui.formHTML(fields, vals)}</div>`,
        footer: '<button class="btn primary" id="cSave">Simpan</button>',
        onMount(b, d) {
          b.querySelector('[name=kind]').onchange = (e) => { const cur = NK.ui.readForm(b, fields); kind = e.target.value; draw(Object.assign({}, vals, cur, { kind })); };
          d.querySelector('#cSave').onclick = async () => {
            const v = NK.ui.validate(b.querySelector('#cf'), fields, (v, fail) => {
              if (v.email && DB.val('SELECT 1 FROM clients WHERE lower(email)=lower(?) AND id<>?', [v.email, c.id || 0])) fail('email', 'Email sudah dipakai klien lain');
            });
            if (!v) return;
            const row = Object.assign({}, v, { updated_at: F.nowStamp() });
            const id = await DB.write(isNew ? 'klien baru' : 'data klien diperbarui', () => {
              let id = c.id;
              if (isNew) { row.created_at = F.nowStamp(); row.risk_level = 'rendah'; id = DB.insert('clients', row); }
              else DB.update('clients', id, row);
              const m = screen(Object.assign({}, c, row));
              DB.run('UPDATE clients SET screening_status=?, screening_date=? WHERE id=?', [m.length ? 'cocok' : 'bersih', F.today(), id]);
              DB.log(isNew ? 'menambah klien' : 'mengubah data klien', 'clients', id, v.name + (m.length ? ' — COCOK daftar sanksi' : ''));
              return id;
            });
            NK.ui.drawer.close(); toast('Data klien disimpan', 'ok');
            if (onSaved) onSaved(id); else location.hash = '#/klien/' + id;
            NK.app.refresh();
          };
        } });
    };
    draw(c);
  }
  NK.clientDrawer = clientDrawer;

  // ---------- detail ----------
  let detailTab = 'pmpj';
  function renderDetail(el, id) {
    const c = DB.get('SELECT * FROM clients WHERE id=?', [id]);
    if (!c) { el.innerHTML = NK.ui.empty('Klien tidak ditemukan', '<a href="#/klien">Kembali ke daftar</a>'); return; }
    const jobs = DB.all('SELECT j.*, u.short pic FROM jobs j LEFT JOIN users u ON u.id=j.pic_user_id WHERE j.client_id=? ORDER BY j.id DESC', [id]);
    const docs = DB.all('SELECT id,name,filename,mime,size,uploaded_by,uploaded_at,status,job_id,ocr_json,(data IS NOT NULL) has FROM documents WHERE client_id=? ORDER BY id DESC', [id]);
    const comps = DB.all('SELECT * FROM companies WHERE client_id=?', [id]);
    const ltkm = DB.all('SELECT * FROM ltkm WHERE client_id=? ORDER BY id DESC', [id]);
    const unread = DB.val("SELECT COUNT(*) FROM messages WHERE client_id=? AND sender='klien' AND read_at IS NULL", [id]);
    el.innerHTML = `<div class="small"><a href="#/klien">← Klien & PMPJ</a></div>` +
      NK.app.pageHead(c.name, `${c.kind === 'badan' ? 'Badan · ' + esc(c.company_form || '') : 'Perorangan · ' + esc(c.nationality || '')} · ${tag('Risiko ' + c.risk_level, RISK_TAG[c.risk_level])} ${c.pep ? tag('PEP', 'r') : ''} ${tag('PMPJ: ' + c.kyc_status, c.kyc_status === 'lengkap' ? 'g' : 'a')}`,
        `<a class="btn" href="#/pesan/${id}">Pesan${unread ? ' ' + tag(unread, 'r') : ''}</a><button class="btn" id="cEdit">Ubah data</button><button class="btn primary" id="cJob">+ Pekerjaan</button>`) +
      `<div class="tabs" id="cTabs"></div><div id="cBody"></div>`;
    NK.ui.tabs($('#cTabs'), [{ id: 'pmpj', label: 'PMPJ & risiko' }, { id: 'profil', label: 'Profil' }, { id: 'dok', label: 'Dokumen', count: docs.length }, { id: 'kerja', label: 'Pekerjaan', count: jobs.length },
      ...(comps.length ? [{ id: 'pt', label: 'Perseroan', count: comps.length }] : []), { id: 'portal', label: 'Portal' }], detailTab, (t) => { detailTab = t; body(); });
    $('#cEdit').onclick = () => clientDrawer(c);
    $('#cJob').onclick = () => NK.jobDrawer && NK.jobDrawer(null, { client_id: id });
    const body = () => {
      const b = $('#cBody');
      if (detailTab === 'profil') b.innerHTML = profileHTML(c);
      else if (detailTab === 'pmpj') pmpjTab(b, c, docs, ltkm);
      else if (detailTab === 'dok') docsTab(b, c, docs);
      else if (detailTab === 'kerja') {
        b.innerHTML = '<div class="card"><div id="cjT"></div></div>';
        NK.ui.dataTable($('#cjT'), { rows: jobs, noSearch: true, exportName: 'Pekerjaan ' + c.name, columns: [
          { key: 'no', label: 'No.', render: (r) => `<span class="mono">${esc(r.no)}</span>` }, { key: 'title', label: 'Pekerjaan', render: (r) => `<b>${esc(r.title)}</b><div class="sub">${esc(r.subtitle || '')}</div>` },
          { key: 'stage', label: 'Tahap', render: (r) => tag(NK.jobs.STAGE_LABEL[r.stage], r.stage === 'selesai' ? 'g' : r.stage === 'batal' ? '' : 'b') }, { key: 'pic', label: 'PIC' },
          { key: 'due_date', label: 'Tenggat', render: (r) => (r.stage === 'selesai' ? F.tgl(r.completed_at) : NK.ui.dueTag(r.due_date)) }],
          onRow: (r) => (location.hash = '#/pekerjaan/' + r.id) });
      } else if (detailTab === 'pt') {
        b.innerHTML = `<div class="card"><div class="list">${comps.map((p) => `<a class="it" href="#/kepatuhan/${p.id}" style="text-decoration:none;color:inherit"><b>${esc(p.name)}</b><span class="spacer"></span>${tag('KBLI ' + p.kbli_version, p.kbli_version === '2025' ? 'g' : 'a')}</a>`).join('')}</div></div>`;
      } else portalTab(b, c);
    };
    body();
  }

  function profileHTML(c) {
    const rows = c.kind === 'badan'
      ? [['Nama', c.name], ['Bentuk', c.company_form], ['SK pengesahan', c.sk_no], ['NIB', c.nib], ['NPWP', c.npwp], ['Bidang usaha', c.business_field], ['Diwakili oleh', c.representative]]
      : [['Nama', c.name], ['NIK / paspor', c.nik], ['NPWP', c.npwp], ['Kewarganegaraan', c.nationality], ['Tempat, tanggal lahir', [c.birth_place, c.birth_date ? F.tgl(c.birth_date, 'long') : ''].filter(Boolean).join(', ')], ['Jenis kelamin', c.gender === 'L' ? 'Laki-laki' : c.gender === 'P' ? 'Perempuan' : ''], ['Pekerjaan', c.occupation]];
    rows.push(['Alamat', [c.address, c.city].filter(Boolean).join(', ')], ['Telepon', c.phone], ['Email', c.email], ['Sumber dana', c.source_of_funds], ['Tujuan hubungan usaha', c.purpose], ['Catatan', c.notes], ['Dibuat', c.created_at]);
    return `<div class="card" style="max-width:820px"><div class="kv">${rows.map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v || '—')}</span>`).join('')}</div></div>`;
  }

  const ID_DOCS = { perorangan: ['KTP / paspor', 'NPWP', 'Spesimen tanda tangan'], badan: ['Akta pendirian & SK', 'NIB / izin usaha', 'NPWP badan', 'KTP pihak yang mewakili', 'Data pemilik manfaat'] };
  function pmpjTab(b, c, docs, ltkm) {
    const need = ID_DOCS[c.kind] || ID_DOCS.perorangan;
    const has = (n) => docs.find((d) => d.name.toLowerCase().startsWith(n.toLowerCase().split(' ')[0]));
    const hits = c.screening_status === 'cocok' ? screen(c) : [];
    const lvl = riskLevel(c);
    b.innerHTML = `<div class="grid g2">
      <div class="card"><h3>Penilaian risiko (Pasal 4)</h3>
        <div class="form" id="rf">
          ${[['risk_profile', 'Profil'], ['risk_business', 'Bisnis'], ['risk_country', 'Negara'], ['risk_service', 'Produk / jasa']].map(([k, l]) => `<div class="f"><label>${l}</label><select class="input" name="${k}">${[1, 2, 3].map((x) => `<option value="${x}" ${Number(c[k]) === x ? 'selected' : ''}>${FACTOR[x]}</option>`).join('')}</select></div>`).join('')}
          <div class="f full"><label class="check-row" style="color:var(--ink);font-weight:500"><input type="checkbox" name="pep" ${c.pep ? 'checked' : ''}> Politically exposed person (PEP), keluarga, atau pihak terkait PEP</label></div>
          <div class="f full"><label>Keterangan PEP / dasar penilaian</label><input class="input" name="pep_note" value="${esc(c.pep_note || '')}"></div>
          <div class="f"><label>Bertemu langsung (Pasal 10)</label><input class="input" type="date" name="met_in_person" value="${esc(c.met_in_person || '')}"></div>
          <div class="f"><label>Status PMPJ</label><select class="input" name="kyc_status">${KYC.map((x) => `<option ${x === c.kyc_status ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        </div>
        <div class="row" style="margin-top:12px"><span>Tingkat risiko:</span><b id="rLvl">${tag(lvl, RISK_TAG[lvl])}</b><span class="spacer"></span><button class="btn primary" id="rSave">Simpan penilaian</button></div>
        ${lvl === 'tinggi' ? `<div class="notice warn" style="margin-top:12px"><b>Identifikasi lebih mendalam (EDD) wajib:</b> minta & verifikasi tambahan informasi sumber dana, sumber kekayaan, tujuan transaksi, dan tingkatkan frekuensi pemantauan. Notaris memutuskan menerima atau menolak hubungan usaha.</div>` : ''}</div>
      <div>
        <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>Skrining daftar sanksi</h3><button class="btn sm" id="sNow" style="margin-left:auto">Skrining sekarang</button></div>
          ${c.screening_status === 'cocok' ? `<div class="notice err"><b>Cocok dengan daftar:</b> ${hits.map((h) => esc(h.name + ' (' + h.list_name + ')')).join(', ') || 'periksa manual'}.<br>Wajib menolak/memutus hubungan usaha dan melapor ke PPATK (Pasal 24–25).</div>`
            : c.screening_status === 'bersih' ? `<div class="notice ok">Tidak ada kecocokan per ${F.tgl(c.screening_date)}.</div>` : '<div class="notice warn">Belum diskrining.</div>'}
          <p class="tiny muted" style="margin-top:8px">Dicocokkan dengan daftar lokal (DTTOT, pendanaan proliferasi, sanksi lain). Perbarui daftar dari sumber resmi secara berkala.</p></div>
        <div class="card" style="margin-bottom:16px"><h3>Dokumen identitas (Pasal 11–12)</h3><div class="list">${need.map((n) => { const d = has(n); return `<div class="it"><div class="ic" style="background:var(--${d ? 'green' : 'amber'}-soft);color:var(--${d ? 'green' : 'amber'})">${d ? '✓' : '!'}</div><div style="flex:1">${esc(n)}${d ? `<div class="tiny muted">${esc(d.filename || '')} · ${esc(d.uploaded_at)}</div>` : ''}</div>${d ? (d.has ? `<button class="btn sm" data-open="${d.id}">Lihat</button>` : tag('data demo')) : `<button class="btn sm" data-upn="${esc(n)}">Unggah</button>`}</div>`; }).join('')}</div></div>
        <div class="card"><div class="card-h"><h3>Laporan transaksi keuangan mencurigakan</h3><button class="btn sm" id="ltNew" style="margin-left:auto">Buat draf LTKM</button></div>
          ${ltkm.length ? `<div class="list">${ltkm.map((l) => `<div class="it"><div style="flex:1"><b>${esc(l.reason)}</b><div class="small muted">Dibuat ${esc(l.created_at)} · batas ${F.tgl(l.deadline, 'day')}</div></div>${l.status === 'draft' ? NK.ui.dueTag(l.deadline) + ` <button class="btn sm" data-lt="${l.id}">Tandai dilaporkan</button>` : tag('dilaporkan ' + F.tgl(l.reported_at), 'g')}</div>`).join('')}</div>` : '<p class="small muted">Tidak ada. LTKM wajib dilaporkan ke PPATK paling lama 3 hari kerja setelah diketahui (Pasal 27). Jangan memberi tahu klien (anti tipping-off).</p>'}</div>
      </div></div>`;
    const recompute = () => { const v = readRisk(); $('#rLvl').innerHTML = tag(riskLevel(v), RISK_TAG[riskLevel(v)]); };
    const readRisk = () => { const f = $('#rf'); const o = {}; ['risk_profile', 'risk_business', 'risk_country', 'risk_service'].forEach((k) => (o[k] = Number(f.querySelector(`[name=${k}]`).value))); o.pep = f.querySelector('[name=pep]').checked ? 1 : 0; return o; };
    $('#rf').onchange = recompute;
    $('#rSave').onclick = async () => {
      const f = $('#rf'); const v = readRisk(); v.pep_note = f.querySelector('[name=pep_note]').value; v.met_in_person = f.querySelector('[name=met_in_person]').value || null;
      v.kyc_status = f.querySelector('[name=kyc_status]').value; v.risk_level = riskLevel(v);
      if (v.risk_level === 'tinggi' && v.kyc_status === 'lengkap') v.kyc_status = 'perlu EDD';
      await DB.write('penilaian risiko diperbarui', () => { DB.update('clients', c.id, Object.assign(v, { updated_at: F.nowStamp() })); DB.log('menilai risiko klien', 'clients', c.id, c.name + ' → ' + v.risk_level); });
      toast('Penilaian disimpan', 'ok'); NK.app.refresh();
    };
    $('#sNow').onclick = async () => {
      const m = screen(c);
      await DB.write('skrining klien', () => { DB.run('UPDATE clients SET screening_status=?, screening_date=? WHERE id=?', [m.length ? 'cocok' : 'bersih', F.today(), c.id]); DB.log('skrining daftar sanksi', 'clients', c.id, c.name + (m.length ? ' — COCOK' : ' — bersih')); });
      toast(m.length ? 'COCOK dengan daftar sanksi!' : 'Tidak ada kecocokan', m.length ? 'err' : 'ok'); NK.app.refresh();
    };
    b.querySelectorAll('[data-upn]').forEach((x) => (x.onclick = () => uploadDoc(c, x.dataset.upn)));
    b.querySelectorAll('[data-open]').forEach((x) => (x.onclick = () => NK.files.open(Number(x.dataset.open))));
    $('#ltNew').onclick = () => {
      const fields = [{ name: 'reason', label: 'Indikasi / alasan (rahasia, jangan diberitahukan ke klien)', type: 'textarea', required: true, full: true }];
      NK.ui.drawer.open({ title: 'Draf LTKM — ' + c.name, body: `<div class="notice warn" style="margin-bottom:12px">Batas penyampaian ke PPATK: <b>${F.tgl(F.addWorkdays(F.today(), 3), 'day')}</b> (3 hari kerja). Pelaporan melalui aplikasi goAML PPATK — di luar NotaKris.</div><div id="lf">${NK.ui.formHTML(fields)}</div>`,
        footer: '<button class="btn primary" id="lSave">Simpan draf</button>',
        onMount(bd, d) { d.querySelector('#lSave').onclick = async () => {
          const v = NK.ui.validate(bd.querySelector('#lf'), fields); if (!v) return;
          await DB.write('draf LTKM dibuat', () => { const lid = DB.insert('ltkm', { client_id: c.id, created_at: F.today(), deadline: F.addWorkdays(F.today(), 3), reason: v.reason, status: 'draft' }); DB.log('membuat draf LTKM', 'ltkm', lid, c.name); });
          NK.ui.drawer.close(); toast('Draf LTKM disimpan', 'ok'); NK.app.refresh(); }; } });
    };
    b.querySelectorAll('[data-lt]').forEach((x) => (x.onclick = async () => {
      await DB.write('LTKM dilaporkan', () => { DB.run("UPDATE ltkm SET status='dilaporkan', reported_at=? WHERE id=?", [F.today(), Number(x.dataset.lt)]); DB.log('menandai LTKM dilaporkan ke PPATK', 'ltkm', Number(x.dataset.lt), c.name); });
      NK.app.refresh();
    }));
  }

  async function uploadDoc(c, name, jobId) {
    const file = await NK.files.pick(); if (!file) return;
    try {
      const prep = await NK.files.prepare(file);
      await DB.write('dokumen diunggah', () => { const id = NK.files.store(prep, { name: name || prep.filename, client_id: c.id, job_id: jobId || null }); DB.log('mengunggah dokumen', 'documents', id, (name || prep.filename) + ' — ' + c.name); });
      toast('Dokumen tersimpan (' + NK.files.sizeTxt(prep.size) + ')', 'ok'); NK.app.refresh();
    } catch (e) { toast(e.message, 'err'); }
  }

  function docsTab(b, c, docs) {
    b.innerHTML = '<div class="card"><div id="dT"></div></div>';
    NK.ui.dataTable($('#dT'), {
      rows: docs, exportName: 'Dokumen ' + c.name, toolbar: '<button class="btn primary sm" id="dUp">+ Unggah dokumen</button>',
      columns: [{ key: 'name', label: 'Dokumen', render: (r) => { let o = null; try { o = r.ocr_json && JSON.parse(r.ocr_json); } catch (e) { /* ignore */ } return `<b>${esc(r.name)}</b><div class="sub">${esc(r.filename || '')} ${NK.files.sizeTxt(r.size)}</div>${o ? `<div class="tiny" style="color:var(--blue)">Data KTP (OCR, dicek klien): ${esc([o.nik, o.name, [o.birth_place, o.birth_date].filter(Boolean).join(', '), o.address].filter(Boolean).join(' · '))}</div>` : ''}`; } },
        { key: 'uploaded_by', label: 'Diunggah oleh', render: (r) => (r.uploaded_by === 'klien' ? tag('klien (portal)', 'p') : tag('kantor')) },
        { key: 'uploaded_at', label: 'Waktu', render: (r) => `<span class="small">${esc(r.uploaded_at)}</span>` },
        { key: 'status', label: 'Status', render: (r) => tag(r.status, r.status === 'diterima' ? 'g' : r.status === 'ditolak' ? 'r' : 'a') },
        { key: 'act', label: '', sortable: false, hideExport: true, render: (r) => `<div class="row nw">${r.has ? `<button class="btn sm" data-o="${r.id}">Lihat</button>` : tag('tanpa file')}${r.status === 'menunggu verifikasi' ? `<button class="btn sm primary" data-ok="${r.id}">Terima</button><button class="btn sm" data-no="${r.id}">Tolak</button>` : ''}${NK.auth.can('hapus') ? `<button class="btn sm" data-del="${r.id}">Hapus</button>` : ''}</div>` }]
    });
    $('#dUp').onclick = async () => { const n = prompt('Nama dokumen (mis. KTP, NPWP, Sertipikat):', ''); if (n !== null) uploadDoc(c, n.trim() || null); };
    b.onclick = async (e) => {
      const o = e.target.closest('[data-o]'); if (o) return NK.files.open(Number(o.dataset.o));
      const ok = e.target.closest('[data-ok],[data-no]');
      if (ok) {
        const id = Number(ok.dataset.ok || ok.dataset.no); const st = ok.dataset.ok ? 'diterima' : 'ditolak';
        await DB.write('dokumen ' + st, () => {
          DB.run('UPDATE documents SET status=? WHERE id=?', [st, id]);
          const d = DB.get('SELECT * FROM documents WHERE id=?', [id]);
          if (d.checklist_id) DB.run('UPDATE job_checklist SET done=?, document_id=? WHERE id=?', [st === 'diterima' ? 1 : 0, id, d.checklist_id]);
          DB.notify('klien', 'Dokumen ' + st + ': ' + d.name, st === 'ditolak' ? 'Mohon unggah ulang dokumen yang jelas.' : 'Terima kasih.', { client_id: c.id });
          DB.log('memverifikasi dokumen', 'documents', id, d.name + ' — ' + st);
        });
        return NK.app.refresh();
      }
      const del = e.target.closest('[data-del]');
      if (del && (await NK.ui.confirm('Hapus dokumen?', 'File akan dihapus permanen dari database.', { danger: true, ok: 'Hapus' }))) {
        await DB.write('dokumen dihapus', () => { DB.run('UPDATE job_checklist SET document_id=NULL, done=0 WHERE document_id=?', [Number(del.dataset.del)]); DB.run('DELETE FROM documents WHERE id=?', [Number(del.dataset.del)]); DB.log('menghapus dokumen', 'documents', Number(del.dataset.del), c.name); });
        NK.app.refresh();
      }
    };
  }

  function portalTab(b, c) {
    const last = DB.get('SELECT * FROM portal_codes WHERE client_id=? ORDER BY id DESC LIMIT 1', [c.id]);
    b.innerHTML = `<div class="card" style="max-width:720px"><h3>Akses Portal Klien</h3>
      <div class="kv" style="margin:8px 0 14px"><span>Email masuk</span><span>${esc(c.email || '— belum ada email')}</span><span>Status</span><span>${c.portal_enabled ? tag('aktif', 'g') : tag('nonaktif')}</span>
      <span>Kode terakhir</span><span>${last ? esc(last.created_at) + (last.used ? ' · sudah dipakai' : '') : 'belum pernah masuk'}</span></div>
      <div class="row"><button class="btn" id="pTgl">${c.portal_enabled ? 'Nonaktifkan akses' : 'Aktifkan akses'}</button><button class="btn primary" id="pInv" ${c.email && c.portal_enabled ? '' : 'disabled'}>Kirim undangan portal</button></div>
      <p class="small muted" style="margin-top:12px">Klien masuk di <b>klien/index.html</b> dengan email ini. Kode masuk dikirim lewat email (disimulasikan di Outbox).</p></div>`;
    $('#pTgl').onclick = async () => { await DB.write('akses portal diubah', () => { DB.run('UPDATE clients SET portal_enabled=? WHERE id=?', [c.portal_enabled ? 0 : 1, c.id]); DB.log((c.portal_enabled ? 'menonaktifkan' : 'mengaktifkan') + ' akses portal', 'clients', c.id, c.name); }); NK.app.refresh(); };
    $('#pInv').onclick = async () => {
      const off = DB.get('SELECT * FROM office WHERE id=1');
      await DB.write('undangan portal dikirim', () => { DB.email(c.email, c.name, 'Undangan Portal Klien — ' + off.name, `Yth. ${c.name},\n\nAnda dapat memantau pekerjaan, mengunggah dokumen, membuat janji temu, dan melihat tagihan melalui Portal Klien.\nMasuk dengan email ${c.email}; kode masuk dikirim setiap kali Anda login.\n\nSalam,\n${off.name}`, 'undangan', c.id); DB.log('mengirim undangan portal', 'clients', c.id, c.email); });
      toast('Undangan masuk ke Outbox', 'ok'); NK.app.refreshChrome();
    };
  }

  // ---------- sanctions list ----------
  function sanctionsDrawer() {
    const rows = DB.all('SELECT * FROM sanctions ORDER BY id DESC');
    NK.ui.drawer.open({ title: 'Daftar sanksi & DTTOT (lokal)', wide: true,
      body: `<p class="small muted" style="margin-bottom:10px">Isi dengan daftar resmi terbaru (DTTOT, pendanaan proliferasi senjata pemusnah massal, sanksi lain). Bisa diimpor dari Excel/CSV dengan kolom <b>Nama</b>, <b>NIK</b>, <b>Daftar</b>.</p>
        <div class="row" style="margin-bottom:12px"><input class="input" id="snName" placeholder="Nama" style="flex:2"><input class="input" id="snNik" placeholder="NIK (opsional)" style="flex:1"><input class="input" id="snList" placeholder="Nama daftar" style="flex:1"><button class="btn primary" id="snAdd">Tambah</button><button class="btn" id="snImp">Impor Excel/CSV</button></div><div id="snT"></div>`,
      onMount(b) {
        NK.ui.dataTable(b.querySelector('#snT'), { rows, pageSize: 10, exportName: 'Daftar sanksi', columns: [{ key: 'name', label: 'Nama' }, { key: 'nik', label: 'NIK' }, { key: 'list_name', label: 'Daftar' }, { key: 'added_at', label: 'Ditambahkan' },
          ...(NK.auth.can('hapus') ? [{ key: 'x', label: '', hideExport: true, sortable: false, render: (r) => `<button class="btn sm" data-sdel="${r.id}">Hapus</button>` }] : [])] });
        b.querySelector('#snAdd').onclick = async () => {
          const name = b.querySelector('#snName').value.trim(); if (!name) return;
          await DB.write('daftar sanksi ditambah', () => { DB.insert('sanctions', { name, nik: b.querySelector('#snNik').value.trim() || null, list_name: b.querySelector('#snList').value.trim() || 'Manual', added_at: F.today() }); DB.log('menambah daftar sanksi', 'sanctions', null, name); });
          sanctionsDrawer();
        };
        b.querySelector('#snImp').onclick = async () => {
          const f = await NK.files.pick('.xlsx,.xls,.csv'); if (!f) return;
          const wb = XLSX.read(await f.arrayBuffer()); const data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
          let n = 0;
          await DB.write('daftar sanksi diimpor', () => { data.forEach((r) => { const name = String(r.Nama || r.nama || r.NAME || r.Name || '').trim(); if (!name) return; n++; DB.insert('sanctions', { name, nik: String(r.NIK || r.nik || '').trim() || null, list_name: String(r.Daftar || r.daftar || r.List || 'Impor').trim(), added_at: F.today() }); }); DB.log('mengimpor daftar sanksi', 'sanctions', null, n + ' nama'); });
          toast(n + ' nama diimpor', 'ok'); sanctionsDrawer();
        };
        b.onclick = async (e) => { const d = e.target.closest('[data-sdel]'); if (!d) return; await DB.write('daftar sanksi dihapus', () => DB.run('DELETE FROM sanctions WHERE id=?', [Number(d.dataset.sdel)])); sanctionsDrawer(); };
      } });
  }

  NK.app.register('klien', { label: 'Klien & PMPJ', icon: 'klien', perm: 'klien', section: 'Kepatuhan', render,
    badge: () => DB.val("SELECT COUNT(*) FROM ltkm WHERE status='draft'") + DB.val("SELECT COUNT(*) FROM documents WHERE status='menunggu verifikasi'") || 0 });
  NK.uploadClientDoc = uploadDoc;
})();
