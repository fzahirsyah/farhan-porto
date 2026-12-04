/* NotaKris — Arsip Protokol: index of minuta (physical location, scan), received protocols, search, import from the
   repertorium, handover package export, and the 25-year rule (UUJN Pasal 63 ayat (5): protocols ≥ 25 years old go to the MPD). */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $ } = NK.ui; const DB = NK.db;
  const age = (d) => (d ? Math.floor(F.daysBetween(d, F.today()) / 365.25) : 0);

  function render(el, param) {
    if (param && /^\d+$/.test(param)) setTimeout(() => arcDrawer(DB.get('SELECT * FROM archive WHERE id=?', [Number(param)])), 0);
    const rows = DB.all(`SELECT a.*, d.kind, doc.size scan_size FROM archive a LEFT JOIN deeds d ON d.id=a.deed_id LEFT JOIN documents doc ON doc.id=a.scan_document_id ORDER BY a.deed_date DESC, a.id DESC`);
    rows.forEach((r) => { r.age = age(r.deed_date); r.own = !r.source_protocol || /sendiri/i.test(r.source_protocol); });
    const missing = DB.all(`SELECT d.* FROM deeds d WHERE d.kind IN ('notaris','ppat') AND NOT EXISTS (SELECT 1 FROM archive a WHERE a.deed_id=d.id) ORDER BY d.deed_date`);
    const old = rows.filter((r) => r.age >= 25);
    el.innerHTML = NK.app.pageHead('Arsip Protokol', 'Indeks minuta & protokol yang disimpan — lokasi fisik, pindaian, dan asal protokol.',
      `<button class="btn" id="aImp" ${missing.length ? '' : 'disabled'}>Impor dari repertorium (${missing.length})</button><button class="btn" id="aPkg">⬇ Paket serah terima</button><button class="btn primary" id="aAdd">+ Minuta</button>`) +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Minuta terindeks</div><div class="n">${F.num(rows.length)}</div><div class="d">${missing.length ? missing.length + ' akta belum diarsipkan' : 'repertorium lengkap terindeks'}</div></div>
        <div class="card kpi"><div class="l">Sudah dipindai</div><div class="n">${rows.filter((r) => r.scan_document_id).length}</div><div class="bar" style="margin-top:8px"><i style="width:${rows.length ? (rows.filter((r) => r.scan_document_id).length / rows.length) * 100 : 0}%"></i></div></div>
        <div class="card kpi"><div class="l">Protokol diterima dari notaris lain</div><div class="n">${rows.filter((r) => !r.own).length}</div></div>
        <div class="card kpi"><div class="l">Berumur ≥ 25 tahun</div><div class="n" style="color:${old.length ? 'var(--amber)' : 'inherit'}">${old.length}</div><div class="d">diserahkan ke MPD</div></div></div>
      ${old.length ? `<div class="notice warn" style="margin-bottom:14px">${old.length} minuta berumur 25 tahun atau lebih. Menurut UUJN Pasal 63 ayat (5), protokol tersebut diserahkan oleh penerima protokol kepada Majelis Pengawas Daerah.</div>` : ''}
      <div class="card"><div id="arT"></div></div>`;
    const srcs = [...new Set(rows.map((r) => r.source_protocol || 'Protokol sendiri'))];
    NK.ui.dataTable($('#arT'), { rows, exportName: 'Indeks arsip protokol', searchKeys: ['number', 'nature', 'parties', 'cabinet', 'box', 'folder', 'source_protocol', 'notes'], pageSize: 25,
      filters: [{ key: 'source_protocol', label: 'Asal protokol', options: srcs.map((s) => [s, s]), test: (r, v) => (r.source_protocol || 'Protokol sendiri') === v },
        { key: 'scan', label: 'Pindaian', options: [['ya', 'Sudah dipindai'], ['tidak', 'Belum dipindai']], test: (r, v) => (v === 'ya') === !!r.scan_document_id },
        { key: 'old', label: 'Umur', options: [['25', '≥ 25 tahun'], ['muda', '< 25 tahun']], test: (r, v) => (v === '25') === r.age >= 25 }],
      columns: [
        { key: 'number', label: 'No. akta', render: (r) => `<b class="mono">${esc(r.number)}</b>` },
        { key: 'deed_date', label: 'Tanggal', render: (r) => F.tgl(r.deed_date) + (r.age >= 25 ? ' ' + tag(r.age + ' th', 'a') : ''), value: (r) => r.deed_date },
        { key: 'nature', label: 'Sifat akta', render: (r) => `${esc(r.nature)}<div class="sub">${esc(r.parties || '')}</div>` },
        { key: 'loc', label: 'Lokasi fisik', render: (r) => `<span class="small">${esc([r.cabinet, r.box, r.folder].filter((x) => x && x !== '-').join(' · '))}</span>`, value: (r) => [r.cabinet, r.box, r.folder].filter(Boolean).join(' / ') },
        { key: 'source_protocol', label: 'Asal', render: (r) => (r.own ? '<span class="small muted">sendiri</span>' : tag(r.source_protocol, 'p')), value: (r) => r.source_protocol || 'Protokol sendiri' },
        { key: 'scan', label: 'Pindaian', render: (r) => (r.scan_document_id ? `<button class="btn sm" data-open="${r.scan_document_id}">Lihat</button>` : '<span class="small muted">—</span>'), value: (r) => (r.scan_document_id ? 'ya' : 'tidak') }],
      onRow: (r) => arcDrawer(r) });
    $('#arT').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) { e.stopPropagation(); NK.files.open(Number(b.dataset.open)); } }, true);
    $('#aAdd').onclick = () => arcDrawer(null);
    $('#aImp').onclick = async () => {
      if (!(await NK.ui.confirm('Impor dari repertorium?', `${missing.length} akta notaris/PPAT akan ditambahkan ke indeks arsip. Lokasi fisik bisa dilengkapi setelahnya.`, { ok: 'Impor' }))) return;
      const loc = DB.setting('arsip_lokasi_default', 'Lemari 1') || 'Lemari 1';
      await DB.write('impor arsip dari repertorium', () => {
        missing.forEach((d) => { const parties = DB.all('SELECT name FROM deed_parties WHERE deed_id=?', [d.id]).map((p) => p.name).join(', '); DB.insert('archive', { deed_id: d.id, number: d.number, deed_date: d.deed_date, nature: d.nature, parties, cabinet: loc, box: 'Boks ' + d.deed_date.slice(0, 7), folder: 'Map ' + d.number, source_protocol: 'Protokol sendiri' }); });
        DB.log('mengimpor arsip dari repertorium', 'archive', null, missing.length + ' akta');
      });
      toast(missing.length + ' minuta diindeks', 'ok'); NK.app.refresh();
    };
    $('#aPkg').onclick = () => pkgDrawer(rows, srcs);
  }

  function pkgDrawer(rows, srcs) {
    const years = [...new Set(rows.map((r) => (r.deed_date || '').slice(0, 4)).filter(Boolean))].sort();
    NK.ui.drawer.open({ title: 'Paket serah terima protokol',
      body: `<p class="small muted" style="margin-bottom:12px">Daftar minuta untuk berita acara serah terima protokol (pensiun, pindah wilayah, cuti, atau penyerahan protokol ≥ 25 tahun ke MPD).</p>
        <div class="form"><div class="f"><label>Cakupan</label><select class="input" id="pScope"><option value="all">Semua minuta</option><option value="25">Hanya yang berumur ≥ 25 tahun</option><option value="year">Tahun tertentu</option><option value="src">Asal protokol tertentu</option></select></div>
        <div class="f"><label>Tahun</label><select class="input" id="pYear">${years.map((y) => `<option>${y}</option>`).join('')}</select></div>
        <div class="f full"><label>Asal protokol</label><select class="input" id="pSrc">${srcs.map((s) => `<option>${esc(s)}</option>`).join('')}</select></div>
        <div class="f"><label>Diserahkan kepada</label><input class="input" id="pTo" placeholder="mis. Majelis Pengawas Daerah Kota …"></div><div class="f"><label>Tanggal serah terima</label><input class="input" type="date" id="pDate" value="${F.today()}"></div></div>
        <div class="notice info" style="margin-top:12px" id="pN"></div>`,
      footer: `<span class="spacer"></span><button class="btn" data-f="xlsx">⬇ Excel</button><button class="btn primary" data-f="pdf">⬇ PDF berita acara</button>`,
      onMount(b, d) {
        const pick = () => { const s = b.querySelector('#pScope').value; return rows.filter((r) => s === 'all' || (s === '25' && r.age >= 25) || (s === 'year' && (r.deed_date || '').startsWith(b.querySelector('#pYear').value)) || (s === 'src' && (r.source_protocol || 'Protokol sendiri') === b.querySelector('#pSrc').value)); };
        const upd = () => (b.querySelector('#pN').textContent = pick().length + ' minuta masuk paket.');
        b.addEventListener('change', upd); upd();
        d.querySelectorAll('[data-f]').forEach((x) => (x.onclick = async () => {
          const list = pick(); if (!list.length) return toast('Tidak ada minuta pada cakupan ini', 'err');
          const to = b.querySelector('#pTo').value || '-'; const dt = b.querySelector('#pDate').value;
          NK.exp.download(x.dataset.f, 'Serah terima protokol', ['No.', 'No. akta', 'Tanggal', 'Sifat akta', 'Penghadap', 'Lokasi fisik', 'Asal protokol', 'Pindaian'],
            list.map((r, i) => [i + 1, r.number, F.tgl(r.deed_date), r.nature, r.parties, [r.cabinet, r.box, r.folder].filter(Boolean).join(' / '), r.source_protocol || 'Protokol sendiri', r.scan_document_id ? 'ada' : '-']),
            { title: `Daftar serah terima protokol — ${list.length} minuta — kepada ${to}, ${F.tgl(dt, 'long')}` });
          await DB.write('paket serah terima diekspor', () => DB.log('mengekspor paket serah terima protokol', 'archive', null, list.length + ' minuta → ' + to));
        }));
      } });
  }

  function arcDrawer(a, preset) {
    const isNew = !a || !a.id; a = Object.assign({ source_protocol: 'Protokol sendiri' }, a || {}, preset || {});
    const fields = [{ name: 'number', label: 'Nomor akta', required: true }, { name: 'deed_date', label: 'Tanggal akta', type: 'date', required: true },
      { name: 'nature', label: 'Sifat akta', required: true, full: true }, { name: 'parties', label: 'Penghadap', full: true },
      { section: 'Lokasi fisik' }, { name: 'cabinet', label: 'Lemari / ruang' }, { name: 'box', label: 'Boks / rak' }, { name: 'folder', label: 'Map' },
      { name: 'source_protocol', label: 'Asal protokol', help: 'mis. "Protokol sendiri" atau "Notaris (alm.) …"' }, { name: 'notes', label: 'Catatan', type: 'textarea', rows: 2, full: true }];
    let scan = a.scan_document_id ? DB.get('SELECT id, filename, size FROM documents WHERE id=?', [a.scan_document_id]) : null; let prep = null;
    NK.ui.drawer.open({ title: isNew ? 'Minuta baru' : 'Minuta ' + a.number,
      body: `<div id="af">${NK.ui.formHTML(fields, a)}</div><div class="card" style="padding:12px;margin-top:14px"><div class="row"><b>Pindaian minuta</b><span class="spacer"></span><span class="small muted" id="scN">${scan ? esc(scan.filename) + ' · ' + NK.files.sizeTxt(scan.size) : 'belum ada'}</span>
        ${scan ? `<button class="btn sm" id="scO">Lihat</button>` : ''}<button class="btn sm" id="scU">${scan ? 'Ganti' : 'Unggah'} (PDF/JPG ≤ 2 MB)</button></div></div>
        ${a.deed_date && age(a.deed_date) >= 25 ? `<div class="notice warn" style="margin-top:12px">Berumur ${age(a.deed_date)} tahun — diserahkan ke MPD (UUJN Pasal 63 ayat (5)).</div>` : ''}`,
      footer: `${!isNew && NK.auth.can('hapus') ? '<button class="btn" id="arDel">Hapus dari indeks</button>' : ''}<span class="spacer"></span><button class="btn primary" id="arSave">Simpan</button>`,
      onMount(b, d) {
        b.querySelector('#scU').onclick = async () => { const f = await NK.files.pick('application/pdf,image/*'); if (!f) return; try { prep = await NK.files.prepare(f); b.querySelector('#scN').textContent = prep.filename + ' · ' + NK.files.sizeTxt(prep.size) + ' (belum disimpan)'; NK.ui.drawer.dirty = true; } catch (e) { toast(e.message, 'err'); } };
        const so = b.querySelector('#scO'); if (so) so.onclick = () => NK.files.open(scan.id);
        d.querySelector('#arSave').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#af'), fields); if (!v) return;
          await DB.write(isNew ? 'minuta diindeks' : 'data arsip diperbarui', () => {
            if (prep) v.scan_document_id = NK.files.store(prep, { name: 'Pindaian minuta ' + v.number, note: 'arsip protokol' });
            if (isNew) { const id = DB.insert('archive', Object.assign(v, { deed_id: a.deed_id || null })); DB.log('mengindeks minuta', 'archive', id, v.number + ' · ' + v.nature); }
            else { DB.update('archive', a.id, v); DB.log('mengubah data arsip', 'archive', a.id, v.number + (prep ? ' · pindaian diunggah' : '')); }
          });
          NK.ui.drawer.close(); toast('Disimpan', 'ok'); NK.app.refresh();
        };
        const del = d.querySelector('#arDel');
        if (del) del.onclick = async () => { if (!(await NK.ui.confirm('Hapus dari indeks?', 'Hanya catatan indeks yang dihapus; akta di repertorium tetap ada.', { danger: true }))) return; await DB.write('arsip dihapus', () => { DB.run('DELETE FROM archive WHERE id=?', [a.id]); DB.log('menghapus indeks arsip', 'archive', a.id, a.number); }); NK.ui.drawer.close(); NK.app.refresh(); };
      } });
  }

  NK.archiveFromDeed = (deedId) => {
    const ex = DB.get('SELECT * FROM archive WHERE deed_id=?', [deedId]);
    if (ex) return arcDrawer(ex);
    const d = DB.get('SELECT * FROM deeds WHERE id=?', [deedId]); if (!d) return;
    arcDrawer(null, { deed_id: d.id, number: d.number, deed_date: d.deed_date, nature: d.nature, parties: DB.all('SELECT name FROM deed_parties WHERE deed_id=?', [d.id]).map((p) => p.name).join(', '), folder: 'Map ' + d.number });
  };
  NK.app.register('arsip', { label: 'Arsip Protokol', icon: 'arch', perm: 'arsip', section: 'Kantor', render,
    badge: () => DB.val("SELECT COUNT(*) FROM deeds d WHERE d.kind IN ('notaris','ppat') AND d.deed_date < date('now','-7 day') AND NOT EXISTS (SELECT 1 FROM archive a WHERE a.deed_id=d.id)") || 0 });
})();
