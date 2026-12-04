/* NotaKris — Studio Akta. Deeds are drafted from templates stored in the database (built-in ones are editable and
   can be restored). Preview is shown as real F4/A4 pages; PDF and Word are produced from the same page layout.
   Tabs: "Buat akta" (draft from a template, prefilled from a job/company) and "Templat" (manage custom templates). */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db; const P = NK.paper;
  const TYPES = [['text', 'Teks'], ['textarea', 'Teks panjang'], ['date', 'Tanggal'], ['time', 'Jam'], ['money', 'Rupiah'], ['number', 'Angka'], ['select', 'Pilihan'], ['perseroan', 'Perseroan (dari register)'], ['list', 'Daftar baris (tabel)']];
  const ACTIONS = [['', '— tidak ada —'], ['rups', 'Perbarui laporan tahunan PT (RUPS)'], ['direksi', 'Perbarui direktur perseroan']];
  const safe = async (p, ok) => { try { const r = await p; if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'err'); throw e; } };
  const office = () => DB.get('SELECT * FROM office WHERE id=1') || {};
  const templates = (all) => DB.all(`SELECT * FROM akta_templates ${all ? '' : 'WHERE active=1'} ORDER BY builtin DESC, name`).map(NK.tpl.load);
  const dmy = (s) => (s ? s.split('-').reverse().join('-') : '');
  const jamTeks = (t) => { const [h, m] = (t || '10:00').split(':').map(Number); return `${F.pad(h)}.${F.pad(m)} WIB (${F.terbilang(h) || 'nol'}${m ? ' lewat ' + F.terbilang(m) + ' menit' : ''} Waktu Indonesia Barat)`; };

  // ---------- parties ----------
  function identity(p) {
    const c = p.client_id ? DB.get('SELECT * FROM clients WHERE id=?', [p.client_id]) : null;
    if (!c) return `${p.name || '[nama penghadap]'}${p.capacity ? ', ' + p.capacity : ''};`;
    if (c.kind === 'badan') return `${c.representative || '[nama wakil]'}, dalam hal ini bertindak dalam kedudukannya selaku wakil dari ${c.name}${p.capacity ? ', ' + p.capacity : ''};`;
    const sal = c.gender === 'P' ? 'Nyonya' : 'Tuan';
    const lahir = c.birth_date ? `lahir di ${c.birth_place || '[tempat lahir]'}, pada tanggal ${F.tanggalTerbilang(c.birth_date)} (${dmy(c.birth_date)})` : 'lahir di [tempat & tanggal lahir]';
    const wn = c.nationality && c.nationality !== 'WNI' ? 'Warga Negara ' + c.nationality.replace(/^WNA\s*/, '') : 'Warga Negara Indonesia';
    const id = c.nik ? `pemegang Kartu Tanda Penduduk dengan Nomor Induk Kependudukan ${c.nik}` : 'pemegang Paspor Nomor [nomor paspor]';
    return `${sal} ${c.name.toUpperCase()}, ${lahir}, ${wn}, ${c.occupation || '[pekerjaan]'}, bertempat tinggal di ${c.address || '[alamat]'}${c.city ? ', ' + c.city : ''}, ${id}${p.capacity ? ';\n' + p.capacity : ''};`;
  }

  // ---------- context ----------
  function context(t, st) {
    const o = office(); const v = st.v;
    const ctx = Object.assign({}, v, {
      nomor: t.kind === 'akta' ? v.nomor || NK.num.peek('AKTA', v.tanggal || F.today()) : '', tanggal: v.tanggal || F.today(), jam: v.jam || '10:00', jam_teks: jamTeks(v.jam),
      notaris: [o.notary_name, o.notary_title].filter(Boolean).join(', ') || '[nama notaris]', kota: o.city || '[kota]', wilayah: o.wilayah || '', kantor: o.name || '',
      saksi1: v.saksi1, saksi2: v.saksi2,
      penghadap: st.parties.map((p) => ({ nama: p.name, kapasitas: p.capacity || '', client_id: p.client_id || null, identitas: identity(p) }))
    });
    if (v.company_id) {
      const co = DB.get('SELECT co.*, cl.sk_no client_sk FROM companies co LEFT JOIN clients cl ON cl.id=co.client_id WHERE co.id=?', [Number(v.company_id)]) || {};
      let det = {}; try { det = JSON.parse(co.details || '{}'); } catch (e) { /* ignore */ }
      ctx.perseroan = Object.assign({}, co, { sk_no: co.sk_no || co.client_sk || '[nomor SK]', kedudukan: det.kedudukan || (co.address ? co.address : '[kedudukan]') });
      if (v.tahun_buku && co.fy_end) ctx.akhir_tahun_buku = (co.fy_end.slice(0, 2) === '12' ? v.tahun_buku : Number(v.tahun_buku) + 1) + '-' + co.fy_end;
    }
    return ctx;
  }
  function renderLayout(t, st) {
    const paras = NK.tpl.render(t.body, context(t, st));
    return P.layoutDeed(paras, t.paper);
  }
  function natureOf(t, st) { try { return NK.tpl.render(t.nature || t.name, context(t, st)).join(' ').replace(/^@/, '').trim(); } catch (e) { return t.name; } }

  // ---------- prefill from job / company ----------
  function prefill(t, jobId) {
    const v = { tanggal: F.today(), jam: '10:00' };
    const staff = DB.all("SELECT name FROM users WHERE active=1 AND role<>'notaris' ORDER BY id LIMIT 2").map((u) => u.name); v.saksi1 = staff[0] || ''; v.saksi2 = staff[1] || '';
    t.fields.forEach((f) => { if (f.default !== undefined && f.default !== '') v[f.name] = f.type === 'money' || f.type === 'number' ? Number(f.default) : f.default; if (f.type === 'list' && v[f.name] === undefined) v[f.name] = []; });
    const parties = [];
    const job = jobId ? DB.get('SELECT * FROM jobs WHERE id=?', [jobId]) : null;
    if (job) {
      const cl = job.client_id ? DB.get('SELECT * FROM clients WHERE id=?', [job.client_id]) : null;
      const co = job.company_id ? DB.get('SELECT * FROM companies WHERE id=?', [job.company_id]) : null;
      if (cl && cl.kind === 'perorangan') parties.push({ client_id: cl.id, name: cl.name, capacity: '' });
      if (co) {
        let det = {}; try { det = JSON.parse(co.details || '{}'); } catch (e) { /* ignore */ }
        const known = { company_id: co.id, nama_pt: co.name, nama_badan: co.name, kedudukan: det.kedudukan || ((office().city && 'Kota ' + office().city) || ''), alamat: co.address || '',
          maksud: (det.kegiatan || (co.kbli_codes || '').split(/[,;]\s*/).filter(Boolean).map((k) => 'KBLI ' + k)).map((k) => ({ kegiatan: k })),
          modal_dasar: co.modal_dasar, modal_ditempatkan: co.modal_disetor, modal_disetor: co.modal_disetor, direktur: co.director, direktur_lama: co.director, komisaris: det.komisaris || '',
          pemegang_saham: (det.anggota || []).filter((a) => a.lembar).map((a) => ({ nama: a.nama, lembar: a.lembar })),
          sekutu: (det.anggota || []).map((a) => ({ nama: a.nama, peran: a.peran || 'aktif', jabatan: a.jabatan || 'sekutu', inbreng: a.inbreng || 0 })),
          pendiri: (det.anggota || [])[0] ? det.anggota[0].nama : co.director, nik_pendiri: (det.anggota || [])[0] ? det.anggota[0].nik || '' : '', kategori: det.kategori || 'Usaha Mikro' };
        t.fields.forEach((f) => { if (known[f.name] !== undefined && known[f.name] !== null && !(Array.isArray(known[f.name]) && !known[f.name].length)) v[f.name] = known[f.name]; });
        (det.anggota || []).forEach((a) => { if (a.client_id && !parties.some((p) => p.client_id === a.client_id)) parties.push({ client_id: a.client_id, name: a.nama, capacity: '' }); });
        if (!parties.length && co.director) { const d = DB.get("SELECT id,name FROM clients WHERE kind='perorangan' AND name=?", [co.director]); parties.push(d ? { client_id: d.id, name: d.name, capacity: '' } : { client_id: null, name: co.director, capacity: '' }); }
        if (t.action === 'rups') { const ar = DB.get("SELECT * FROM annual_reports WHERE job_id=? OR (company_id=? AND status<>'dilaporkan') ORDER BY (job_id=?) DESC, fiscal_year DESC LIMIT 1", [job.id, co.id, job.id]); if (ar) Object.assign(v, { tahun_buku: ar.fiscal_year, tgl_rups: ar.rups_date || F.today() }); }
      }
    }
    if (t.action === 'rups' && !v.tahun_buku) v.tahun_buku = Number(F.today().slice(0, 4)) - 1;
    if (t.fields.some((f) => f.name === 'pemberi') && parties[0]) v.pemberi = v.pemberi || parties[0].name;
    if (t.fields.some((f) => f.name === 'penerima') && parties[1]) v.penerima = v.penerima || parties[1].name;
    return { v, parties };
  }

  // ---------- generic field form ----------
  function fieldHTML(f, v) {
    const val = v[f.name] ?? '';
    const req = f.required ? ' <span style="color:var(--red)">*</span>' : '';
    if (f.type === 'list') {
      const cols = NK.tpl.columns(f.columns); const rows = Array.isArray(val) ? val : [];
      return `<div class="f full"><label>${esc(f.label)}${req}</label><table class="tbl items-ed" data-list="${esc(f.name)}"><thead><tr>${cols.map((c) => `<th>${esc(c.name)}</th>`).join('')}<th></th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr>${cols.map((c) => `<td>${c.type === 'select' ? `<select class="input" data-r="${i}" data-c="${c.name}">${c.options.map((o) => `<option ${o === r[c.name] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input class="input" data-r="${i}" data-c="${c.name}" ${c.type === 'money' ? 'data-money' : ''} ${c.type === 'number' ? 'type="number"' : ''} value="${esc(c.type === 'money' ? F.num(r[c.name] || 0) : r[c.name] ?? '')}">`}</td>`).join('')}<td><button class="del" data-ldel="${i}">✕</button></td></tr>`).join('')}</tbody></table>
        <button class="btn sm" data-ladd="${esc(f.name)}" style="margin-top:4px">+ Baris</button></div>`;
    }
    let input;
    if (f.type === 'textarea') input = `<textarea class="input" name="${f.name}" rows="3">${esc(val)}</textarea>`;
    else if (f.type === 'select') input = `<select class="input" name="${f.name}">${String(f.options || '').split('|').map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    else if (f.type === 'perseroan') input = `<select class="input" name="${f.name}"><option value="">— pilih —</option>${DB.all('SELECT id,name FROM companies ORDER BY name').map((c) => `<option value="${c.id}" ${String(c.id) === String(val) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
    else if (f.type === 'money') input = `<input class="input" name="${f.name}" data-money value="${val === '' ? '' : F.num(val)}">`;
    else input = `<input class="input" name="${f.name}" type="${f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : 'text'}" value="${esc(val)}">`;
    return `<div class="f ${f.type === 'textarea' ? 'full' : ''}"><label>${esc(f.label)}${req}</label>${input}${f.help ? `<div class="help">${esc(f.help)}</div>` : ''}</div>`;
  }
  function readFields(root, fields, v) {
    fields.forEach((f) => {
      if (f.type === 'list') {
        const cols = NK.tpl.columns(f.columns); const rows = [];
        root.querySelectorAll(`[data-list="${f.name}"] tbody tr`).forEach((tr) => { const r = {}; cols.forEach((c) => { const el = tr.querySelector(`[data-c="${c.name}"]`); r[c.name] = c.type === 'money' ? F.parseNum(el.value) : c.type === 'number' ? Number(el.value) || 0 : el.value; }); rows.push(r); });
        v[f.name] = rows; return;
      }
      const el = root.querySelector(`[name="${f.name}"]`); if (!el) return;
      v[f.name] = f.type === 'money' ? F.parseNum(el.value) : f.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : f.type === 'perseroan' ? (el.value ? Number(el.value) : '') : el.value;
    });
    return v;
  }
  function bindFields(root, fields, v, onChange) {
    NK.ui.bindMoney(root);
    root.addEventListener('input', onChange); root.addEventListener('change', onChange);
    root.addEventListener('click', (e) => {
      const add = e.target.closest('[data-ladd]'), del = e.target.closest('[data-ldel]'); if (!add && !del) return;
      e.preventDefault(); readFields(root, fields, v);
      if (add) { const f = fields.find((x) => x.name === add.dataset.ladd); const r = {}; NK.tpl.columns(f.columns).forEach((c) => (r[c.name] = c.type === 'select' ? c.options[0] : c.type === 'money' || c.type === 'number' ? 0 : '')); v[f.name] = (v[f.name] || []).concat([r]); }
      if (del) { const tbl = del.closest('[data-list]'); const name = tbl.dataset.list; v[name].splice(Number(del.dataset.ldel), 1); }
      onChange(true);
    });
  }

  // ---------- page ----------
  let tab = 'buat', state = null, timer = null;
  function render(el, param) {
    clearTimeout(timer);
    param = String(param || '');
    if (param === 'templat') tab = 'templat'; else if (param.startsWith('templat-')) return editor(el, param.slice(8));
    else if (param) tab = 'buat';
    el.innerHTML = NK.app.pageHead('Studio Akta', 'Draf akta dan dokumen dari templat — pratinjau per halaman sesuai ukuran kertas; PDF dan Word mengikuti halaman yang sama.', '') + '<div class="tabs" id="akTabs"></div><div id="akBody" style="margin-top:14px"></div>';
    NK.ui.tabs($('#akTabs'), [{ id: 'buat', label: 'Buat akta' }, { id: 'templat', label: 'Templat', count: DB.val('SELECT COUNT(*) FROM akta_templates') }], tab, (t) => { tab = t; NK.app.go('akta/' + (t === 'templat' ? 'templat' : '')); });
    if (tab === 'templat') return listTemplates($('#akBody'));
    studio($('#akBody'), param);
  }

  function studio(b, param) {
    const ts = templates(false);
    if (!ts.length) { b.innerHTML = NK.ui.empty('Belum ada templat aktif', 'Buka tab Templat untuk membuat atau mengaktifkan templat.'); return; }
    const [a, c] = param.split('-'); const jobId = /^\d+$/.test(a) ? Number(a) : null;
    let code = c && ts.find((t) => t.code === param.slice(a.length + 1)) ? param.slice(a.length + 1) : !jobId && ts.find((t) => t.code === param) ? param : null;
    if (jobId && !code) { const svc = DB.val('SELECT s.code FROM jobs j JOIN services s ON s.id=j.service_id WHERE j.id=?', [jobId]); code = (ts.find((t) => String(t.services || '').split(/[,\s]+/).includes(svc)) || {}).code; }
    code = code || (state && state.code) || ts[0].code;
    const t = ts.find((x) => x.code === code) || ts[0];
    if (!state || state.code !== t.code || state.jobId !== jobId) {
      state = Object.assign({ code: t.code, jobId }, prefill(t, jobId));
      const saved = DB.setting('akta_draft.' + t.code + '.' + (jobId || 0), null); if (saved) { try { const s = JSON.parse(saved); Object.assign(state.v, s.v); state.parties = s.parties || state.parties; } catch (e) { /* ignore */ } }
    }
    const st = state; const isAkta = t.kind === 'akta';
    const jobs = DB.all("SELECT id, no, title, subtitle FROM jobs WHERE stage IN ('draft','ttd') ORDER BY due_date");
    const people = DB.all('SELECT id,name,kind FROM clients ORDER BY kind DESC, name');
    const recorded = st.jobId ? DB.all("SELECT number, deed_date FROM deeds WHERE job_id=? AND kind='notaris'", [st.jobId]) : [];
    const base = isAkta ? [{ name: 'nomor', label: 'Nomor akta', type: 'text', help: 'Diisi otomatis saat dicatat ke repertorium' }, { name: 'tanggal', label: 'Tanggal akta', type: 'date', required: 1 }, { name: 'jam', label: 'Pukul', type: 'time' }, { name: 'saksi1', label: 'Saksi 1', type: 'text' }, { name: 'saksi2', label: 'Saksi 2', type: 'text' }] : [{ name: 'tanggal', label: 'Tanggal dokumen', type: 'date', required: 1 }];
    const fields = base.concat(t.fields);
    b.innerHTML = `<div class="deed-wrap"><div class="stack">
        <div class="card"><div class="form"><div class="f"><label>Templat</label><select class="input" id="sTpl">${ts.map((x) => `<option value="${esc(x.code)}" ${x.code === t.code ? 'selected' : ''}>${esc(x.name)}${x.kind === 'dokumen' ? ' (dokumen)' : ''}</option>`).join('')}</select></div>
          <div class="f"><label>Dari pekerjaan</label><select class="input" id="sJob"><option value="">— tanpa pekerjaan —</option>${jobs.map((j) => `<option value="${j.id}" ${j.id === st.jobId ? 'selected' : ''}>${esc(j.no + ' · ' + j.title + (j.subtitle ? ' · ' + j.subtitle : ''))}</option>`).join('')}</select></div></div>
          ${recorded.length ? `<div class="notice ok" style="margin-top:10px">Sudah tercatat: akta nomor ${recorded.map((r) => esc(r.number) + ' (' + F.tgl(r.deed_date, 'dm') + ')').join(', ')}</div>` : ''}
          ${t.kind === 'dokumen' ? '<div class="notice info" style="margin-top:10px">Templat jenis <b>dokumen</b> (bukan akta): tidak diberi nomor dan tidak dicatat ke repertorium.</div>' : ''}</div>
        ${isAkta ? `<div class="card"><div class="card-h"><h3>Penghadap</h3></div><div class="list" id="sParties"></div>
          <div class="row nw" style="margin-top:8px"><select class="input" id="sPick"><option value="">+ tambah dari data klien…</option>${people.map((p) => `<option value="${p.id}">${esc(p.name)}${p.kind === 'badan' ? ' (badan)' : ''}</option>`).join('')}</select><button class="btn sm" id="sManual">+ Manual</button></div></div>` : ''}
        <div class="card"><div class="form" id="sForm">${fields.map((f) => fieldHTML(f, st.v)).join('')}</div></div></div>
        <div class="card" style="padding:12px"><div id="sView"></div></div></div>`;
    const form = $('#sForm');
    let layout = null, sheets = [];
    const draw = () => {
      if (!document.body.contains(form) || !$('#sView')) return;
      readFields(form, fields, st.v);
      try { layout = renderLayout(t, st); sheets = P.deedSheets(layout); }
      catch (e) { $('#sView').innerHTML = `<div class="notice err">Templat tidak dapat dirender: ${esc(e.message)}</div>`; return; }
      P.viewer($('#sView'), sheets, { label: `${P.SIZE_LABEL[layout.m.paper] || layout.m.paper} · ${layout.m.cols} karakter × ${layout.m.rows} baris`,
        toolbar: `<button class="btn sm" id="sDraft">Simpan draf</button><button class="btn sm" id="sCopy">Salin teks</button><button class="btn sm" id="sDoc">⬇ Word</button><button class="btn sm" id="sPdf">⬇ PDF</button>${isAkta ? '<button class="btn sm primary" id="sRec">Catat ke repertorium</button>' : ''}` });
      bindButtons();
    };
    const schedule = (now) => { NK.app.pageDirty = true; clearTimeout(timer); if (now === true) { const keep = fields.map((f) => f.name); form.innerHTML = fields.map((f) => fieldHTML(f, st.v)).join(''); NK.ui.bindMoney(form); draw(); return keep; } timer = setTimeout(draw, 220); };
    bindFields(form, fields, st.v, schedule);
    const drawParties = () => {
      const box = $('#sParties'); if (!box) return;
      box.innerHTML = st.parties.map((p, i) => `<div class="it"><b style="width:18px">${i + 1}.</b><div style="flex:1;min-width:0">${p.client_id ? `<b>${esc(p.name)}</b>` : `<input class="input" data-pn="${i}" value="${esc(p.name)}" placeholder="Nama penghadap">`}
        <input class="input" data-pc="${i}" value="${esc(p.capacity || '')}" placeholder="Kapasitas (mis. selaku Direktur PT …) — opsional" style="margin-top:4px;padding:5px 8px;font-size:12.5px"></div>
        <button class="icon-btn" data-up="${i}" title="Naik">↑</button><button class="icon-btn" data-rm="${i}" title="Hapus">✕</button></div>`).join('') || '<div class="small muted">Belum ada penghadap.</div>';
    };
    if (isAkta) {
      drawParties();
      $('#sParties').addEventListener('input', (e) => { const n = e.target.dataset.pn, c = e.target.dataset.pc; if (n !== undefined) st.parties[n].name = e.target.value; if (c !== undefined) st.parties[c].capacity = e.target.value; schedule(); });
      $('#sParties').addEventListener('click', (e) => { const r = e.target.closest('[data-rm]'), u = e.target.closest('[data-up]'); if (r) st.parties.splice(Number(r.dataset.rm), 1); else if (u && Number(u.dataset.up) > 0) { const i = Number(u.dataset.up); [st.parties[i - 1], st.parties[i]] = [st.parties[i], st.parties[i - 1]]; } else return; drawParties(); schedule(); });
      $('#sPick').onchange = (e) => { const c = people.find((p) => p.id === Number(e.target.value)); if (c) { st.parties.push({ client_id: c.id, name: c.name, capacity: '' }); drawParties(); schedule(); } e.target.value = ''; };
      $('#sManual').onclick = () => { st.parties.push({ client_id: null, name: '', capacity: '' }); drawParties(); schedule(); };
    }
    $('#sTpl').onchange = (e) => { state = null; NK.app.go('akta/' + (st.jobId ? st.jobId + '-' : '') + e.target.value); };
    $('#sJob').onchange = (e) => { state = null; NK.app.go('akta/' + (e.target.value ? e.target.value + '-' : '') + t.code); };
    draw(); NK.app.pageDirty = false;

    function bindButtons() {
      const draftKey = 'akta_draft.' + t.code + '.' + (st.jobId || 0);
      const title = natureOf(t, st);
      $('#sDraft').onclick = async () => { readFields(form, fields, st.v); await DB.write('draf akta disimpan', () => { DB.setSetting(draftKey, JSON.stringify({ v: st.v, parties: st.parties })); DB.log('menyimpan draf akta', 'jobs', st.jobId, t.name); }); NK.app.pageDirty = false; toast('Draf disimpan (bisa dibuka dari tab lain)', 'ok'); };
      $('#sCopy').onclick = () => { const txt = P.deedText(layout); navigator.clipboard ? navigator.clipboard.writeText(txt).then(() => toast('Teks disalin', 'ok')) : toast('Clipboard tidak tersedia', 'err'); };
      $('#sDoc').onclick = () => NK.exp.saveBlob(new Blob(['﻿' + P.deedDoc(layout, title)], { type: 'application/msword' }), NK.exp.fileName(title, 'doc'));
      $('#sPdf').onclick = () => P.toPdf(sheets, NK.exp.fileName(title, 'pdf'));
      const rec = $('#sRec');
      if (rec) rec.onclick = async () => {
        readFields(form, fields, st.v);
        const miss = fields.filter((f) => f.required && (st.v[f.name] === '' || st.v[f.name] === undefined || (Array.isArray(st.v[f.name]) && !st.v[f.name].length)));
        if (miss.length) return toast('Lengkapi: ' + miss.map((f) => f.label).join(', '), 'err');
        if (!st.parties.length || st.parties.some((p) => !p.name)) return toast('Lengkapi data penghadap', 'err');
        if (!(await NK.ui.confirm('Catat akta ke repertorium?', `<b>${esc(title)}</b>, tanggal ${F.tgl(st.v.tanggal)}, akan mendapat nomor akta & nomor urut repertorium berikutnya. Nomor tidak dapat dipakai ulang.`, { ok: 'Catat' }))) return;
        const job = st.jobId ? DB.get('SELECT * FROM jobs WHERE id=?', [st.jobId]) : null; const v = st.v;
        const no = await safe(DB.write('akta dicatat ke repertorium', () => {
          const n = NK.num.next('AKTA', v.tanggal); const rep = NK.num.next('REP', v.tanggal).seq;
          const id = DB.insert('deeds', { kind: 'notaris', number: n.no, rep_no: rep, deed_date: v.tanggal, nature: title, job_id: st.jobId, client_id: job ? job.client_id : st.parties[0].client_id || null, value: null, created_at: F.nowStamp() });
          st.parties.forEach((p) => DB.insert('deed_parties', { deed_id: id, name: p.name, client_id: p.client_id || null, role: p.capacity || 'penghadap' }));
          if (t.action === 'rups' && v.company_id) {
            const ar = DB.get('SELECT * FROM annual_reports WHERE company_id=? AND fiscal_year=?', [Number(v.company_id), Number(v.tahun_buku)]);
            const row = { deed_id: id, deed_date: v.tanggal, rups_date: v.tgl_rups, status: 'akta', job_id: st.jobId || (ar && ar.job_id) || null };
            if (ar) DB.update('annual_reports', ar.id, row); else DB.insert('annual_reports', Object.assign(row, { company_id: Number(v.company_id), fiscal_year: Number(v.tahun_buku) }));
          }
          if (t.action === 'direksi' && v.company_id && v.direktur_baru) DB.run('UPDATE companies SET director=? WHERE id=?', [v.direktur_baru, Number(v.company_id)]);
          DB.setSetting(draftKey, '');
          DB.log('mencatat akta ' + n.no, 'deeds', id, title + ' · ' + st.parties.map((p) => p.name).join(', '));
          return n.no;
        }));
        NK.app.pageDirty = false; state = null; toast('Akta nomor ' + no + ' dicatat', 'ok'); NK.app.go('repertorium');
      };
    }
  }

  // ---------- template list ----------
  function listTemplates(b) {
    const rows = templates(true).map((t) => Object.assign(t, { nf: t.fields.length }));
    b.innerHTML = `<div class="card"><div id="tT"></div></div>`;
    NK.ui.dataTable($('#tT'), { rows, exportName: 'Templat akta', searchKeys: ['name', 'code', 'services'], hideExport: true,
      toolbar: '<button class="btn sm" id="tImp">Impor JSON</button><button class="btn sm primary" id="tNew">+ Templat baru</button>',
      columns: [{ key: 'name', label: 'Templat', render: (r) => `<b>${esc(r.name)}</b><div class="sub mono">${esc(r.code)}</div>` },
        { key: 'kind', label: 'Jenis', render: (r) => tag(r.kind === 'akta' ? 'akta' : 'dokumen', r.kind === 'akta' ? 'p' : 'b') }, { key: 'services', label: 'Layanan', render: (r) => `<span class="small">${esc(r.services || '—')}</span>` },
        { key: 'paper', label: 'Kertas', render: (r) => esc(r.paper.paper || 'F4'), value: (r) => r.paper.paper }, { key: 'nf', label: 'Kolom isian', num: true },
        { key: 'builtin', label: 'Asal', render: (r) => (r.builtin ? tag('bawaan', '') : tag('kustom', 'g')) }, { key: 'active', label: 'Status', render: (r) => (r.active ? tag('aktif', 'g') : tag('nonaktif', '')) }],
      onRow: (r) => NK.app.go('akta/templat-' + r.id) });
    $('#tNew').onclick = () => NK.app.go('akta/templat-baru');
    $('#tImp').onclick = async () => {
      const f = await NK.files.pick('.json,application/json'); if (!f) return;
      let data; try { data = JSON.parse(await f.text()); } catch (e) { return toast('File bukan JSON yang valid', 'err'); }
      const list = Array.isArray(data) ? data : [data];
      const n = await safe(DB.write('impor templat akta', () => { let n = 0; list.forEach((t) => { if (!t.name || !t.body) return; let code = String(t.code || t.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'); while (DB.val('SELECT 1 FROM akta_templates WHERE code=?', [code])) code += '-1';
        DB.insert('akta_templates', { code, name: t.name, kind: t.kind === 'dokumen' ? 'dokumen' : 'akta', nature: t.nature || t.name, services: t.services || '', action: t.action || '', paper: JSON.stringify(t.paper || {}), fields: JSON.stringify(t.fields || []), body: t.body, builtin: 0, active: 1, updated_at: F.nowStamp(), updated_by: NK.session.name }); n++; });
        DB.log('mengimpor templat akta', 'akta_templates', null, n + ' templat'); return n; }));
      toast(n + ' templat diimpor', 'ok'); NK.app.refresh();
    };
  }

  // ---------- template editor ----------
  function sampleState(t) {
    const v = { tanggal: F.today(), jam: '10:00', saksi1: 'Saksi Pertama', saksi2: 'Saksi Kedua', nomor: '…' };
    t.fields.forEach((f) => {
      if (f.type === 'list') { const cols = NK.tpl.columns(f.columns); v[f.name] = [1, 2].map((i) => Object.fromEntries(cols.map((c) => [c.name, c.type === 'money' ? 50000000 * i : c.type === 'number' ? 100 * i : c.type === 'select' ? c.options[0] : 'Contoh ' + c.name + ' ' + i]))); }
      else if (f.default !== undefined && f.default !== '') v[f.name] = f.default;
      else v[f.name] = { money: 500000000, number: 10, date: F.today(), time: '10:00', perseroan: DB.val('SELECT id FROM companies ORDER BY id LIMIT 1') || '', select: String(f.options || '').split('|')[0] }[f.type] ?? '[' + f.label + ']';
    });
    const ps = DB.all("SELECT id, name FROM clients WHERE kind='perorangan' ORDER BY id LIMIT 2");
    return { v, parties: ps.map((p) => ({ client_id: p.id, name: p.name, capacity: '' })) };
  }
  function editor(el, id) {
    const isNew = id === 'baru';
    const row = isNew ? null : DB.get('SELECT * FROM akta_templates WHERE id=?', [Number(id)]);
    if (!isNew && !row) { el.innerHTML = NK.ui.empty('Templat tidak ditemukan', ''); return; }
    const t = isNew ? { code: '', name: '', kind: 'akta', nature: '', services: '', action: '', paper: Object.assign({}, P.DEFAULT_DEED), fields: [{ name: 'nama', label: 'Nama', type: 'text' }], body: '# AKTA …\n# Nomor: {{nomor}}\n\n{{>pembuka}}\n{{>penghadap}}\nIsi akta di sini, gunakan {{nama}}.\n{{>penutup}}', builtin: 0, active: 1 } : NK.tpl.load(row);
    const services = DB.all('SELECT code, name FROM services ORDER BY code');
    el.innerHTML = `<a href="#/akta/templat" class="small">← Daftar templat</a>` + NK.app.pageHead(isNew ? 'Templat baru' : t.name, isNew ? 'Tulis isi akta dengan kolom isian {{…}}' : `<span class="mono">${esc(t.code)}</span> · ${t.builtin ? 'templat bawaan (bisa diubah & dikembalikan)' : 'templat kustom'}${t.updated_by ? ' · diubah ' + esc(t.updated_by) : ''}`,
      `${!isNew && t.builtin ? '<button class="btn" id="eReset">Kembalikan bawaan</button>' : ''}${!isNew && !t.builtin && NK.auth.can('hapus') ? '<button class="btn" id="eDel">Hapus</button>' : ''}${!isNew ? '<button class="btn" id="eDup">Duplikat</button><button class="btn" id="eExp">Ekspor JSON</button>' : ''}<button class="btn primary" id="eSave">Simpan</button>`) +
      `<div class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start">
        <div class="stack">
          <div class="card"><h3>Pengaturan</h3><div class="form" id="eSet" style="margin-top:10px">
            <div class="f full"><label>Nama templat *</label><input class="input" name="name" value="${esc(t.name)}"></div>
            <div class="f"><label>Kode</label><input class="input mono" name="code" value="${esc(t.code)}" ${t.builtin ? 'readonly' : ''} placeholder="otomatis dari nama"></div>
            <div class="f"><label>Jenis</label><select class="input" name="kind"><option value="akta" ${t.kind === 'akta' ? 'selected' : ''}>Akta (bernomor, masuk repertorium)</option><option value="dokumen" ${t.kind === 'dokumen' ? 'selected' : ''}>Dokumen (bukan akta)</option></select></div>
            <div class="f full"><label>Sifat akta di repertorium</label><input class="input" name="nature" value="${esc(t.nature || '')}" placeholder="mis. Pendirian {{nama_pt}}"></div>
            <div class="f"><label>Layanan terkait (kode, pisahkan koma)</label><input class="input" name="services" value="${esc(t.services || '')}" list="svcList"><datalist id="svcList">${services.map((s) => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join('')}</datalist></div>
            <div class="f"><label>Tindakan saat dicatat</label><select class="input" name="action">${ACTIONS.map(([k, l]) => `<option value="${k}" ${k === (t.action || '') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="f"><label>Kertas</label><select class="input" name="paper">${Object.keys(P.SIZES).filter((k) => k !== 'A5L').map((k) => `<option value="${k}" ${k === t.paper.paper ? 'selected' : ''}>${P.SIZE_LABEL[k]}</option>`).join('')}</select></div>
            <div class="f"><label>Huruf (pt) / spasi</label><div class="row nw"><input class="input" type="number" name="fontPt" min="8" max="14" step="0.5" value="${t.paper.fontPt}"><input class="input" type="number" name="spacing" min="1" max="2.5" step="0.1" value="${t.paper.spacing}"></div></div>
            <div class="f full"><label>Margin mm (atas, kanan, bawah, kiri)</label><div class="row nw">${['top', 'right', 'bottom', 'left'].map((k) => `<input class="input" type="number" name="m_${k}" value="${t.paper.margins[k]}" min="5" max="60">`).join('')}</div></div>
            <div class="f"><label class="check-row"><input type="checkbox" name="dashes" ${t.paper.dashes ? 'checked' : ''}> Isi sisa baris dengan garis (–)</label></div>
            <div class="f"><label class="check-row"><input type="checkbox" name="pageNumbers" ${t.paper.pageNumbers ? 'checked' : ''}> Nomor halaman</label></div>
            <div class="f"><label class="check-row"><input type="checkbox" name="active" ${t.active ? 'checked' : ''}> Aktif (muncul di Buat akta)</label></div></div></div>
          <div class="card"><div class="card-h"><h3>Kolom isian</h3><button class="btn sm" id="fAdd" style="margin-left:auto">+ Kolom</button></div><div id="eFields"></div>
            <p class="tiny muted" style="margin-top:6px">Jenis <b>Pilihan</b>: opsi dipisah |. Jenis <b>Daftar baris</b>: kolom ditulis <span class="mono">nama:text;lembar:number;inbreng:money;peran:select(aktif|komanditer)</span>.</p></div>
          <div class="card"><div class="card-h"><h3>Isi templat</h3></div><div class="row" id="eChips" style="gap:4px;margin-bottom:8px"></div>
            <textarea class="input mono" id="eBody" rows="22" style="font-size:12.5px;line-height:1.55;white-space:pre">${esc(t.body)}</textarea>
            <details style="margin-top:8px" class="small"><summary><b>Panduan sintaks</b></summary><div class="muted" style="margin-top:6px;line-height:1.7">
              Satu baris = satu paragraf; baris kosong = baris kosong di akta. <span class="mono"># JUDUL</span> = judul rata tengah tebal.<br>
              <span class="mono">{{kolom}}</span> · <span class="mono">{{kolom|filter}}</span> — filter: rupiah, angka, terbilang, tanggal, tanggal_terbilang, dmy, hari, besar, kecil, persen.<br>
              <span class="mono">{{= modal_dasar / nominal | angka}}</span> hitungan (+ − × ÷), <span class="mono">total(daftar.kolom)</span>, <span class="mono">count(daftar)</span>.<br>
              <span class="mono">{{#each daftar}}{{@huruf}}. {{nama}};{{/each}}</span> — juga {{@no}}. <span class="mono">{{#if laba > 0}} … {{else}} … {{/if}}</span>.<br>
              Bagian standar: <span class="mono">{{>pembuka}}</span> (hari, tanggal, pukul, notaris), <span class="mono">{{>penghadap}}</span>, <span class="mono">{{>penutup}}</span> (saksi & penutup).<br>
              Selalu tersedia: nomor, tanggal, jam, notaris, kota, saksi1, saksi2, penghadap; kolom perseroan memberi perseroan.name, perseroan.sk_no, perseroan.kedudukan, akhir_tahun_buku.</div></details></div></div>
        <div class="card" style="padding:12px;position:sticky;top:70px"><div class="small muted" style="margin-bottom:6px">Pratinjau dengan data contoh</div><div id="eView"></div></div></div>`;
    let fields = t.fields.map((f) => Object.assign({}, f));
    const drawFields = () => {
      $('#eFields').innerHTML = `<table class="tbl items-ed"><thead><tr><th>Nama</th><th>Label</th><th>Jenis</th><th>Opsi / kolom</th><th>Bawaan</th><th>Wajib</th><th></th></tr></thead><tbody>${fields.map((f, i) => `<tr data-i="${i}">
        <td><input class="input mono" data-k="name" value="${esc(f.name)}" style="min-width:90px"></td><td><input class="input" data-k="label" value="${esc(f.label)}"></td>
        <td><select class="input" data-k="type">${TYPES.map(([k, l]) => `<option value="${k}" ${k === f.type ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><input class="input mono" data-k="${f.type === 'list' ? 'columns' : 'options'}" value="${esc(f.type === 'list' ? f.columns || '' : f.options || '')}" ${['list', 'select'].includes(f.type) ? '' : 'disabled'}></td>
        <td><input class="input" data-k="default" value="${esc(f.default ?? '')}" ${f.type === 'list' || f.type === 'perseroan' ? 'disabled' : ''} style="width:90px"></td>
        <td style="text-align:center"><input type="checkbox" data-k="required" ${f.required ? 'checked' : ''}></td>
        <td class="row nw" style="gap:2px"><button class="icon-btn" data-fu="${i}" title="Naik">↑</button><button class="del" data-fd="${i}">✕</button></td></tr>`).join('')}</tbody></table>`;
      $('#eChips').innerHTML = fields.map((f) => `<button class="chip" data-ins="${esc(f.type === 'list' ? '{{#each ' + f.name + '}}\n{{@huruf}}. ' + NK.tpl.columns(f.columns).map((c) => '{{' + c.name + '}}').join(', ') + ';\n{{/each}}' : '{{' + f.name + (f.type === 'money' ? '|rupiah' : f.type === 'date' ? '|tanggal' : '') + '}}')}">${esc(f.name)}</button>`).join('') +
        ['{{nomor}}', '{{>pembuka}}', '{{>penghadap}}', '{{>penutup}}', '# '].map((x) => `<button class="chip" data-ins="${esc(x)}" style="opacity:.75">${esc(x)}</button>`).join('');
    };
    const read = () => {
      const s = $('#eSet'); const g = (n) => s.querySelector(`[name="${n}"]`);
      $$('#eFields tbody tr').forEach((tr) => { const f = fields[Number(tr.dataset.i)]; tr.querySelectorAll('[data-k]').forEach((x) => { const k = x.dataset.k; f[k] = x.type === 'checkbox' ? (x.checked ? 1 : 0) : x.value.trim(); }); if (f.type === 'list') delete f.default; });
      return { name: g('name').value.trim(), code: g('code').value.trim(), kind: g('kind').value, nature: g('nature').value.trim(), services: g('services').value.trim(), action: g('action').value,
        paper: { paper: g('paper').value, fontPt: Number(g('fontPt').value) || 12, spacing: Number(g('spacing').value) || 1.5, dashes: g('dashes').checked, pageNumbers: g('pageNumbers').checked, margins: { top: Number(g('m_top').value), right: Number(g('m_right').value), bottom: Number(g('m_bottom').value), left: Number(g('m_left').value) } },
        active: g('active').checked ? 1 : 0, fields: fields.filter((f) => f.name), body: $('#eBody').value };
    };
    let tm = null;
    const preview = () => {
      if (!$('#eView') || !$('#eSet')) return;
      const cur = read(); const tt = Object.assign({}, t, cur, { paper: Object.assign({}, P.DEFAULT_DEED, cur.paper) });
      try { const lay = renderLayout(tt, sampleState(tt)); P.viewer($('#eView'), P.deedSheets(lay), { label: `${lay.m.cols} × ${lay.m.rows}` }); }
      catch (e) { $('#eView').innerHTML = `<div class="notice err">${esc(e.message)}</div>`; }
    };
    const later = () => { NK.app.pageDirty = true; clearTimeout(tm); tm = setTimeout(preview, 300); };
    drawFields(); preview();
    $('#eSet').addEventListener('input', later); $('#eSet').addEventListener('change', later); $('#eBody').addEventListener('input', later);
    $('#eFields').addEventListener('change', (e) => { read(); if (e.target.dataset.k === 'type') drawFields(); later(); });
    $('#eFields').addEventListener('input', later);
    $('#eFields').addEventListener('click', (e) => { const u = e.target.closest('[data-fu]'), d = e.target.closest('[data-fd]'); if (!u && !d) return; read(); if (d) fields.splice(Number(d.dataset.fd), 1); else { const i = Number(u.dataset.fu); if (i) [fields[i - 1], fields[i]] = [fields[i], fields[i - 1]]; } drawFields(); later(); });
    $('#fAdd').onclick = () => { read(); fields.push({ name: 'kolom_' + (fields.length + 1), label: 'Kolom baru', type: 'text' }); drawFields(); later(); };
    $('#eChips').onclick = (e) => { const c = e.target.closest('[data-ins]'); if (!c) return; const ta = $('#eBody'); const s = ta.selectionStart, en = ta.selectionEnd; ta.value = ta.value.slice(0, s) + c.dataset.ins + ta.value.slice(en); ta.focus(); ta.selectionStart = ta.selectionEnd = s + c.dataset.ins.length; later(); };
    const validate = (cur) => {
      if (!cur.name) return 'Nama templat wajib diisi';
      const names = cur.fields.map((f) => f.name); const bad = names.find((n) => !/^[a-z_][a-z0-9_]*$/.test(n)); if (bad) return `Nama kolom "${bad}" hanya boleh huruf kecil, angka, dan _`;
      if (new Set(names).size !== names.length) return 'Ada nama kolom yang sama';
      try { NK.tpl.parse(cur.body); } catch (e) { return 'Isi templat: ' + e.message; }
      return null;
    };
    $('#eSave').onclick = async () => {
      const cur = read(); const err = validate(cur); if (err) return toast(err, 'err');
      const code = t.builtin ? t.code : cur.code || cur.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const nid = await safe(DB.write('templat akta disimpan', () => {
        if (DB.val('SELECT 1 FROM akta_templates WHERE code=? AND id<>?', [code, isNew ? 0 : t.id])) throw new Error('Kode templat sudah dipakai');
        const r = { code, name: cur.name, kind: cur.kind, nature: cur.nature, services: cur.services, action: cur.action, paper: JSON.stringify(cur.paper), fields: JSON.stringify(cur.fields), body: cur.body, active: cur.active, updated_at: F.nowStamp(), updated_by: NK.session.name };
        const id = isNew ? DB.insert('akta_templates', Object.assign(r, { builtin: 0 })) : (DB.update('akta_templates', t.id, r), t.id);
        DB.log(isNew ? 'membuat templat akta' : 'mengubah templat akta', 'akta_templates', id, cur.name); return id;
      }), 'Templat disimpan');
      NK.app.pageDirty = false; state = null; if (isNew) NK.app.go('akta/templat-' + nid); else NK.app.refresh();
    };
    const on = (s, f) => { const x = $(s); if (x) x.onclick = f; };
    on('#eDup', async () => { const cur = read(); const nid = await DB.write('templat akta diduplikat', () => { let code = (t.code || 'templat') + '-salinan'; while (DB.val('SELECT 1 FROM akta_templates WHERE code=?', [code])) code += '-1';
      return DB.insert('akta_templates', { code, name: cur.name + ' (salinan)', kind: cur.kind, nature: cur.nature, services: '', action: cur.action, paper: JSON.stringify(cur.paper), fields: JSON.stringify(cur.fields), body: cur.body, builtin: 0, active: 1, updated_at: F.nowStamp(), updated_by: NK.session.name }); });
      toast('Salinan dibuat', 'ok'); NK.app.pageDirty = false; NK.app.go('akta/templat-' + nid); });
    on('#eExp', () => { const cur = read(); const data = Object.assign({ format: 'notakris-templat-akta', version: 1, code: t.code }, cur); delete data.active; NK.exp.saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), NK.exp.fileName('templat ' + (cur.code || t.code), 'json')); });
    on('#eReset', async () => { if (!(await NK.ui.confirm('Kembalikan ke bawaan?', 'Perubahan pada templat ini akan diganti dengan versi bawaan NotaKris.', { danger: true, ok: 'Kembalikan' }))) return; await DB.write('templat dikembalikan ke bawaan', () => { NK.tpl.seed(DB, t.code); DB.log('mengembalikan templat bawaan', 'akta_templates', t.id, t.name); }); NK.app.pageDirty = false; state = null; NK.app.refresh(); });
    on('#eDel', async () => { if (!(await NK.ui.confirm('Hapus templat?', esc(t.name), { danger: true }))) return; await DB.write('templat dihapus', () => { DB.run('DELETE FROM akta_templates WHERE id=?', [t.id]); DB.log('menghapus templat akta', 'akta_templates', t.id, t.name); }); NK.app.pageDirty = false; NK.app.go('akta/templat'); });
  }

  NK.akta = { templates, renderLayout, context, listTemplates };
  NK.app.register('akta', { label: 'Studio Akta', icon: 'deed', perm: 'akta', section: 'Kantor', render });
})();
