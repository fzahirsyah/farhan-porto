/* NotaKris — Portal Klien: email-code login (code arrives in the office Outbox — simulated email), job status with
   client-visible steps, document upload with on-device KTP reading (Tesseract.js from CDN, optional), appointment
   booking against room/staff availability, quotations & invoices with transfer-proof upload, receipts, and chat. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, toast } = NK.ui; const DB = NK.db;
  let me = null, route = 'beranda', param = '', dirty = false, pendingEmail = '';
  const ICON = {
    beranda: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', pekerjaan: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    dokumen: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>', jadwal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    tagihan: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>', pesan: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>', profil: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'
  };
  const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
  const STAGE = { draft: 'Penyusunan akta', ttd: 'Penandatanganan', instansi: 'Proses di instansi', selesai: 'Selesai', batal: 'Dibatalkan' };
  const $ = (s) => document.querySelector(s); const $$ = (s) => [...document.querySelectorAll(s)];
  const office = () => DB.get('SELECT * FROM office WHERE id=1') || {};
  const safe = async (p, ok) => { try { const r = await p; if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'err'); throw e; } };

  // ---------- boot & sync ----------
  async function boot() {
    document.body.classList.add('pt');
    document.body.innerHTML = '<div class="portal-wrap"><div class="portal" id="p"><div class="card" style="text-align:center"><span class="spin"></span><p class="muted small" style="margin-top:8px">Menghubungkan…</p></div></div></div>';
    try { await DB.init('klien'); } catch (e) { $('#p').innerHTML = `<div class="card"><h2>Portal tidak bisa dimulai</h2><p class="muted">${esc(e.message)}</p></div>`; return; }
    DB.onChange((m) => {
      if (m.type === 'reset' || m.type === 'created') { if (m.remote) { sessionStorage.removeItem('nk-client'); setTimeout(() => location.reload(), 400); } return; }
      if (!m.remote) return;
      if (me && m.who !== 'klien') toast('Pembaruan dari kantor: ' + m.label);
      if (dirty) { showBanner(); return; }
      draw();
    });
    window.addEventListener('hashchange', () => { readHash(); dirty = false; draw(); });
    readHash(); draw();
  }
  function readHash() { const h = location.hash.replace(/^#\/?/, '').split('/'); route = h[0] || 'beranda'; param = h[1] || ''; }
  function showBanner() { if ($('#rb')) return; const d = document.createElement('div'); d.id = 'rb'; d.className = 'refresh-banner'; d.innerHTML = 'Ada pembaruan dari kantor. <button class="btn sm">Muat ulang</button>'; d.querySelector('button').onclick = () => { dirty = false; draw(); }; $('#p').prepend(d); }

  function draw() {
    const el = $('#p');
    if (DB.state !== 'ready') {
      el.innerHTML = `<div class="head"><img src="../assets/logo-plum.png" alt="NotaKris"><span class="live" style="margin-left:auto;color:var(--amber)"><span class="dot"></span> Menunggu kantor</span></div>
        <div class="card"><h2>Portal belum aktif</h2><p class="muted" style="margin-top:6px">Kantor notaris belum menyiapkan database. Buka <b>notaris/index.html</b> di tab lain lalu pilih <b>Database demo</b> atau <b>Database kosong</b>. Halaman ini akan aktif otomatis.</p></div>`;
      return;
    }
    me = NK.auth.clientSession();
    if (!me) return loginView(el);
    const counts = badges();
    el.innerHTML = `<div class="head"><img src="../assets/logo-plum.png" alt="NotaKris"><div class="small muted" style="line-height:1.3">${esc(office().name || '')}<br><span class="live"><span class="dot"></span> terhubung</span></div>
        <div class="who"><b>${esc(me.name)}</b><br><a href="javascript:void 0" id="out">Keluar</a></div></div>
      <nav class="pnav">${[['beranda', 'Beranda'], ['pekerjaan', 'Pekerjaan'], ['dokumen', 'Dokumen'], ['jadwal', 'Jadwal'], ['tagihan', 'Tagihan'], ['pesan', 'Pesan'], ['profil', 'Profil']]
        .map(([k, l]) => `<a href="#/${k}" class="${route === k ? 'on' : ''}">${icon(k)}${l}${counts[k] ? `<span class="b">${counts[k]}</span>` : ''}</a>`).join('')}</nav><div id="v"></div>`;
    $('#out').onclick = () => { sessionStorage.removeItem('nk-client'); NK.session = null; location.hash = ''; draw(); };
    const v = $('#v');
    ({ beranda: home, pekerjaan: jobs, dokumen: docs, jadwal: schedule, tagihan: billing, pesan: chat, profil: profile }[route] || home)(v);
  }
  function badges() {
    return { beranda: DB.val("SELECT COUNT(*) FROM notifications WHERE target='klien' AND client_id=? AND read=0", [me.id]),
      dokumen: DB.val("SELECT COUNT(*) FROM job_checklist k JOIN jobs j ON j.id=k.job_id WHERE j.client_id=? AND k.client_upload=1 AND k.required=1 AND k.done=0 AND k.document_id IS NULL AND j.stage NOT IN ('selesai','batal')", [me.id]),
      tagihan: DB.val("SELECT COUNT(*) FROM invoices WHERE client_id=? AND status IN ('terbit','sebagian')", [me.id]) + DB.val("SELECT COUNT(*) FROM quotations WHERE client_id=? AND status IN ('terkirim','negosiasi')", [me.id]),
      pesan: DB.val("SELECT COUNT(*) FROM messages WHERE client_id=? AND sender='kantor' AND read_at IS NULL", [me.id]) };
  }

  // ---------- login ----------
  function loginView(el) {
    const demo = DB.setting('mode', '') === 'demo';
    const samples = demo ? DB.all("SELECT name, email FROM clients WHERE portal_enabled=1 AND email IS NOT NULL ORDER BY id LIMIT 4") : [];
    el.innerHTML = `<div class="head"><img src="../assets/logo-plum.png" alt="NotaKris"><span class="live" style="margin-left:auto"><span class="dot"></span> terhubung</span></div>
      <div class="card" style="max-width:440px;margin:30px auto"><h2>Portal Klien</h2><p class="small muted" style="margin:4px 0 16px">${esc(office().name || '')}</p>
        ${pendingEmail ? `<p class="small">Kode 6 digit telah dikirim ke <b>${esc(pendingEmail)}</b>. Berlaku 15 menit.</p>
          <input class="input codebox" id="code" inputmode="numeric" maxlength="6" placeholder="••••••" autocomplete="one-time-code" style="margin-top:12px">
          <button class="btn primary" id="go" style="width:100%;margin-top:12px;justify-content:center">Masuk</button>
          <div class="row small" style="margin-top:10px"><a href="javascript:void 0" id="back">Ganti email</a><span class="spacer"></span><a href="javascript:void 0" id="resend">Kirim ulang kode</a></div>
          <div class="notice info small" style="margin-top:14px">Simulasi email: buka aplikasi kantor → <b>Outbox email</b> untuk melihat kodenya.</div>`
        : `<label class="small" style="font-weight:600">Email terdaftar</label><input class="input" id="email" type="email" placeholder="nama@email.com" style="margin-top:6px">
          <button class="btn primary" id="send" style="width:100%;margin-top:12px;justify-content:center">Kirim kode masuk</button>
          <p class="tiny muted" style="margin-top:12px">Tidak ada kata sandi. Kode masuk dikirim ke email Anda setiap kali login. Email harus sudah didaftarkan dan portal diaktifkan oleh kantor.</p>
          ${samples.length ? `<div class="notice info small" style="margin-top:12px">Demo — coba email: ${samples.map((s) => `<a href="javascript:void 0" data-em="${esc(s.email)}">${esc(s.email)}</a>`).join(', ')}</div>` : ''}`}</div>`;
    if (pendingEmail) {
      const c = $('#code'); c.focus();
      let busy = false;
      const go = async () => {
        if (busy) return;
        const code = c.value.trim(); if (!/^\d{6}$/.test(code)) return toast('Masukkan 6 digit kode', 'err');
        busy = true;
        const r = await DB.write('klien masuk portal', () => { const r = NK.auth.verifyCode(pendingEmail, code); if (!r) return null; DB.run('UPDATE portal_codes SET used=1 WHERE id=?', [r.id]); sessionStorage.setItem('nk-client', String(r.client_id)); NK.auth.clientSession(); DB.log('masuk ke Portal Klien', 'clients', r.client_id, pendingEmail); return r; });
        busy = false;
        if (!r) { sessionStorage.removeItem('nk-client'); NK.session = null; c.select(); return toast('Kode salah atau kedaluwarsa', 'err'); }
        pendingEmail = ''; location.hash = '#/beranda'; draw();
      };
      $('#go').onclick = go; c.onkeydown = (e) => { if (e.key === 'Enter') go(); }; c.oninput = () => { if (c.value.length === 6) go(); };
      $('#back').onclick = () => { pendingEmail = ''; draw(); }; $('#resend').onclick = () => send(pendingEmail);
    } else {
      const e = $('#email'); e.focus();
      $('#send').onclick = () => send(e.value); e.onkeydown = (ev) => { if (ev.key === 'Enter') send(e.value); };
      $$('[data-em]').forEach((a) => (a.onclick = () => { e.value = a.dataset.em; }));
    }
  }
  async function send(email) {
    email = String(email || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Format email tidak valid', 'err');
    const r = await DB.write('kode masuk portal diminta', () => NK.auth.requestCode(email));
    // Same message whether or not the email exists, so the portal does not reveal who is a client.
    pendingEmail = email; toast('Jika email terdaftar, kode telah dikirim', 'ok'); draw();
    if (!r) console.info('NotaKris: email tidak terdaftar / portal nonaktif');
  }

  // ---------- home ----------
  function home(v) {
    const notes = DB.all("SELECT * FROM notifications WHERE target='klien' AND client_id=? ORDER BY id DESC LIMIT 8", [me.id]);
    const js = DB.all("SELECT * FROM jobs WHERE client_id=? AND stage NOT IN ('selesai','batal') ORDER BY due_date", [me.id]);
    const ap = DB.get("SELECT a.*, r.name room FROM appointments a LEFT JOIN rooms r ON r.id=a.room_id WHERE a.client_id=? AND a.status='terjadwal' AND a.date>=? ORDER BY a.date, a.start LIMIT 1", [me.id, F.today()]);
    const due = DB.all("SELECT id FROM invoices WHERE client_id=? AND status IN ('terbit','sebagian')", [me.id]).reduce((s, i) => s + NK.acc.receivable(i.id).due, 0);
    const need = badges().dokumen;
    v.innerHTML = `<div class="hero"><div class="small">Selamat datang,</div><h2>${esc(me.name)}</h2>
        <div class="hero-k"><div><div class="small">Pekerjaan aktif</div><b style="font-size:20px">${js.length}</b></div><div><div class="small">Dokumen diminta</div><b style="font-size:20px">${need}</b></div><div><div class="small">Tagihan</div><b style="font-size:20px">${due ? F.rpShort(due) : 'Lunas'}</b></div></div>
        <div class="row" style="margin-top:14px"><a class="btn sm" href="#/jadwal">Buat janji temu</a><a class="btn sm" href="#/dokumen">Unggah dokumen</a><a class="btn sm" href="#/pesan">Kirim pesan</a></div></div>
      ${ap ? `<div class="card" style="margin-bottom:14px"><div class="row"><div><div class="small muted">Janji temu berikutnya</div><b>${esc(ap.title)}</b><div class="small">${F.tgl(ap.date, 'day')} · ${esc(ap.start)}–${esc(ap.end)} · ${esc(ap.room || '')}</div></div><span class="spacer"></span><a class="btn sm" href="#/jadwal">Detail</a></div></div>` : ''}
      ${js.map(jobCard).join('')}
      <div class="card"><div class="card-h"><h3>Pemberitahuan</h3>${notes.some((n) => !n.read) ? '<button class="btn sm" id="readAll" style="margin-left:auto">Tandai dibaca</button>' : ''}</div>
        <div class="list small feed">${notes.map((n) => `<a class="it" href="${esc(n.link || '#/beranda')}" style="text-decoration:none;color:inherit;${n.read ? 'animation:none' : ''}"><div style="flex:1">${n.read ? '' : '<span style="color:var(--red)">●</span> '}<b>${esc(n.title)}</b><div class="muted">${esc(n.body || '')}</div><div class="tiny muted">${esc(n.created_at)}</div></div></a>`).join('') || '<div class="muted">Belum ada pemberitahuan.</div>'}</div></div>`;
    const ra = $('#readAll'); if (ra) ra.onclick = () => DB.write('notifikasi klien dibaca', () => DB.run("UPDATE notifications SET read=1 WHERE target='klien' AND client_id=?", [me.id])).then(draw);
  }
  function jobCard(j, full) {
    const steps = DB.all('SELECT * FROM job_steps WHERE job_id=? ORDER BY seq', [j.id]); const done = steps.filter((s) => s.done_date).length; const cur = steps.find((s) => !s.done_date);
    const pic = j.pic_user_id ? DB.val('SELECT short FROM users WHERE id=?', [j.pic_user_id]) : null;
    return `<div class="pj"><div class="top"><div style="flex:1"><b>${esc(j.title)}</b><div class="small muted">${esc(j.subtitle || '')} · <span class="mono">${esc(j.no)}</span></div></div>${NK.ui.tag(STAGE[j.stage], j.stage === 'selesai' ? 'g' : j.stage === 'batal' ? '' : 'b')}</div>
      <div class="prog"><i style="width:${steps.length ? (done / steps.length) * 100 : 0}%"></i></div>
      <div class="small muted">${done}/${steps.length} tahap${cur ? ' · sekarang: <b style="color:var(--ink)">' + esc(cur.name) + '</b>' + (cur.eta ? ' · estimasi ' + F.tgl(cur.eta) : '') : ''}${pic ? ' · PIC ' + esc(pic) : ''}</div>
      ${full ? `<div class="tl steps">${steps.map((s) => `<div class="st ${s.done_date ? 'done' : s === cur ? 'cur' : ''}"><div class="dt">${s.done_date ? '✓' : ''}</div><div><b style="font-size:13px">${esc(s.name)}</b><small>${s.done_date ? 'Selesai ' + F.tgl(s.done_date) : s.eta ? 'Estimasi ' + F.tgl(s.eta) : ''}</small></div></div>`).join('')}</div>${checklist(j)}`
        : `<a class="small" href="#/pekerjaan/${j.id}">Lihat detail →</a>`}</div>`;
  }
  function checklist(j) {
    const ks = DB.all('SELECT k.*, d.status dstatus, d.filename FROM job_checklist k LEFT JOIN documents d ON d.id=k.document_id WHERE k.job_id=? ORDER BY k.id', [j.id]);
    if (!ks.length) return '';
    return `<h3 style="margin:14px 0 4px;font-size:13.5px">Dokumen yang diperlukan</h3>${ks.map((k) => { const st = k.done ? ['ok', '✓', 'diterima'] : k.dstatus === 'menunggu verifikasi' ? ['wait', '…', 'menunggu verifikasi'] : k.dstatus === 'ditolak' ? ['no', '!', 'ditolak — unggah ulang'] : ['', '', k.client_upload ? (k.required ? 'belum diunggah' : 'opsional') : 'diserahkan langsung ke kantor'];
      return `<div class="chk"><span class="ic ${st[0]}">${st[1]}</span><div style="flex:1">${esc(k.name)}<div class="tiny muted">${esc(st[2])}${k.filename ? ' · ' + esc(k.filename) : ''}</div></div>${k.client_upload && !k.done && k.dstatus !== 'menunggu verifikasi' && j.stage !== 'batal' ? `<button class="btn sm primary" data-up="${k.id}" data-ocr="${k.ocr}">Unggah</button>` : ''}</div>`; }).join('')}`;
  }

  // ---------- jobs ----------
  function jobs(v) {
    const id = Number(param) || null;
    const js = DB.all(`SELECT * FROM jobs WHERE client_id=? ${id ? 'AND id=' + id : ''} ORDER BY (stage IN ('selesai','batal')), due_date`, [me.id]);
    v.innerHTML = (id ? '<a class="small" href="#/pekerjaan">← Semua pekerjaan</a><div style="height:8px"></div>' : '') + (js.map((j) => jobCard(j, true)).join('') || `<div class="card">${NK.ui.empty('Belum ada pekerjaan', 'Pekerjaan yang ditangani kantor untuk Anda akan tampil di sini.')}</div>`);
    bindUploads(v);
  }
  function bindUploads(v) {
    v.querySelectorAll('[data-up]').forEach((b) => (b.onclick = async () => {
      const k = DB.get('SELECT k.*, j.client_id FROM job_checklist k JOIN jobs j ON j.id=k.job_id WHERE k.id=?', [Number(b.dataset.up)]);
      uploadFlow({ name: k.name, job_id: k.job_id, checklist_id: k.id, ocr: !!k.ocr || /ktp/i.test(k.name) });
    }));
  }

  // ---------- documents ----------
  function docs(v) {
    const ds = DB.all('SELECT id, name, filename, size, status, uploaded_by, uploaded_at, ocr_json, (data IS NOT NULL) has FROM documents WHERE client_id=? ORDER BY id DESC', [me.id]);
    const open = DB.all("SELECT * FROM jobs WHERE client_id=? AND stage NOT IN ('selesai','batal')", [me.id]);
    v.innerHTML = `${open.map((j) => `<div class="pj"><b>${esc(j.title)}</b> <span class="small muted">${esc(j.subtitle || '')}</span>${checklist(j)}</div>`).join('')}
      <div class="card"><div class="card-h"><h3>Semua dokumen</h3><button class="btn sm primary" id="upAny" style="margin-left:auto">+ Unggah lainnya</button></div>
        <div class="list small">${ds.map((d) => `<div class="it"><div style="flex:1;min-width:0"><b>${esc(d.name)}</b><div class="tiny muted">${esc(d.filename || '')} · ${NK.files.sizeTxt(d.size)} · ${esc(d.uploaded_at || '')} · ${d.uploaded_by === 'klien' ? 'dari Anda' : 'dari kantor'}</div></div>
          ${NK.ui.tag(d.status, d.status === 'diterima' ? 'g' : d.status === 'ditolak' ? 'r' : 'a')}${d.has ? `<button class="btn sm" data-o="${d.id}">Lihat</button>` : ''}</div>`).join('') || '<div class="muted">Belum ada dokumen.</div>'}</div>
        <p class="tiny muted" style="margin-top:10px">Foto otomatis diperkecil (maks. 2 MB per file). Dokumen disimpan di database kantor notaris dan hanya terlihat oleh Anda dan kantor.</p></div>`;
    bindUploads(v);
    v.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => NK.files.open(Number(b.dataset.o))));
    $('#upAny').onclick = () => { const n = prompt('Nama dokumen (mis. KTP suami/istri, NPWP, Kartu Keluarga):', ''); if (n) uploadFlow({ name: n.trim(), ocr: /ktp/i.test(n) }); };
  }
  async function uploadFlow(o) {
    const f = await NK.files.pick(o.ocr ? 'image/*' : 'image/*,application/pdf'); if (!f) return;
    let prep; try { prep = await NK.files.prepare(f); } catch (e) { return toast(e.message, 'err'); }
    NK.ui.drawer.open({ title: 'Unggah: ' + o.name,
      body: `<div class="row"><b>${esc(prep.filename)}</b><span class="muted small">${NK.files.sizeTxt(prep.size)}${prep.size < f.size ? ' (dikompresi dari ' + NK.files.sizeTxt(f.size) + ')' : ''}</span></div>
        ${/^image/.test(prep.mime) ? `<img src="${URL.createObjectURL(new Blob([prep.bytes], { type: prep.mime }))}" style="width:100%;border-radius:10px;margin-top:10px;border:1px solid var(--line)">` : ''}
        ${o.ocr && /^image/.test(prep.mime) ? `<div class="ocr" id="ocr"><b>Baca data KTP otomatis</b><p class="small muted" style="margin:4px 0 8px">Diproses di perangkat Anda dengan Tesseract.js (perlu internet sekali untuk memuat pustaka ± 4 MB). Foto tidak dikirim ke layanan lain.</p><button class="btn sm" id="ocrGo">Baca KTP</button><div id="ocrOut"></div></div>` : ''}`,
      footer: '<span class="spacer"></span><button class="btn primary" id="upS">Kirim ke kantor</button>',
      onMount(b, d) {
        let ocrData = null;
        const og = b.querySelector('#ocrGo');
        if (og) og.onclick = async () => {
          const out = b.querySelector('#ocrOut'); og.disabled = true;
          out.innerHTML = '<div class="small" style="margin-top:8px"><span class="spin"></span> <span id="ocrSt">Memuat pustaka OCR…</span></div>';
          try {
            const text = await NK.ocr.read(new Blob([prep.bytes], { type: prep.mime }), (s) => { const x = b.querySelector('#ocrSt'); if (x) x.textContent = s; });
            ocrData = NK.ocr.parseKTP(text);
            const fields = [['nik', 'NIK'], ['name', 'Nama'], ['birth_place', 'Tempat lahir'], ['birth_date', 'Tanggal lahir (YYYY-MM-DD)'], ['gender', 'Jenis kelamin (L/P)'], ['address', 'Alamat']];
            out.innerHTML = `<div class="form" style="margin-top:10px">${fields.map(([k, l]) => `<div class="f ${k === 'address' ? 'full' : ''}"><label>${l}</label><input class="input" data-ok="${k}" value="${esc(ocrData[k] || '')}"></div>`).join('')}</div>
              <p class="tiny muted" style="margin-top:6px">Periksa dan perbaiki bila ada huruf yang salah terbaca. Data ini dikirim bersama foto untuk diverifikasi kantor.</p>`;
          } catch (e) {
            out.innerHTML = `<div class="notice warn small" style="margin-top:8px">Tidak bisa membaca otomatis (${esc(e.message)}). Tidak apa-apa — kirim fotonya saja, kantor akan mengisi datanya.</div>`;
          }
        };
        d.querySelector('#upS').onclick = async () => {
          if (ocrData) b.querySelectorAll('[data-ok]').forEach((i) => (ocrData[i.dataset.ok] = i.value.trim()));
          await safe(DB.write('klien mengunggah dokumen', () => {
            const id = NK.files.store(prep, { name: o.name, client_id: me.id, job_id: o.job_id || null, checklist_id: o.checklist_id || null, uploaded_by: 'klien', status: 'menunggu verifikasi', ocr_json: ocrData ? JSON.stringify(ocrData) : null });
            if (o.checklist_id) DB.run('UPDATE job_checklist SET document_id=? WHERE id=?', [id, o.checklist_id]);
            if (ocrData) { const c = DB.get('SELECT * FROM clients WHERE id=?', [me.id]); const upd = {}; ['nik', 'birth_place', 'birth_date', 'gender', 'address'].forEach((k) => { if (!c[k] && ocrData[k]) upd[k] = ocrData[k]; }); if (Object.keys(upd).length) DB.update('clients', me.id, upd); }
            DB.notify('kantor', 'Dokumen baru dari ' + me.name, o.name + (ocrData && ocrData.nik ? ' · NIK terbaca ' + ocrData.nik : ''), { client_id: me.id, link: '#/klien/' + me.id });
            DB.log('mengunggah dokumen lewat portal', 'documents', id, o.name);
          }), 'Terkirim — menunggu verifikasi kantor');
          NK.ui.drawer.close(); draw();
        };
      } });
  }

  // ---------- schedule ----------
  let bk = { date: null, slot: null };
  function slotsFor(date, picId) {
    const open = Number((DB.setting('jam_buka', '08:00') || '08:00').slice(0, 2)), close = Number((DB.setting('jam_tutup', '16:00') || '16:00').slice(0, 2));
    const rooms = DB.all("SELECT id FROM rooms WHERE active=1 AND kind='ruang' ORDER BY id"); const out = [];
    const onLeave = picId && DB.val("SELECT 1 FROM leaves WHERE user_id=? AND status='disetujui' AND start_date<=? AND end_date>=?", [picId, date, date]);
    const now = new Date(); const nowHM = F.pad(now.getHours()) + ':' + F.pad(now.getMinutes());
    for (let h = open; h < close; h++) {
      const s = F.pad(h) + ':00', e = F.pad(h + 1) + ':00';
      const busy = (sql, p) => DB.val(`SELECT 1 FROM appointments WHERE date=? AND status<>'batal' AND start<? AND end>? AND ${sql}`, [date, e, s].concat(p));
      const room = rooms.find((r) => !busy('room_id=?', [r.id]));
      const ok = room && !onLeave && !(picId && busy('user_id=?', [picId])) && !(date === F.today() && s <= nowHM) && h !== 12;
      out.push({ start: s, end: e, room_id: room ? room.id : null, ok });
    }
    return out;
  }
  function schedule(v) {
    const mine = DB.all("SELECT a.*, r.name room, u.short pic FROM appointments a LEFT JOIN rooms r ON r.id=a.room_id LEFT JOIN users u ON u.id=a.user_id WHERE a.client_id=? ORDER BY a.date DESC, a.start DESC LIMIT 12", [me.id]);
    const myJobs = DB.all("SELECT id, title, subtitle, pic_user_id FROM jobs WHERE client_id=? AND stage NOT IN ('selesai','batal')", [me.id]);
    const days = []; for (let d = F.today(); days.length < 12; d = F.addDays(d, 1)) { const w = F.parse(d).getDay(); if (w !== 0 && w !== 6) days.push(d); }
    bk.date = bk.date && days.includes(bk.date) ? bk.date : days[0];
    v.innerHTML = `<div class="card" style="margin-bottom:14px"><h3>Buat janji temu</h3>
      <div class="form" style="margin-top:10px"><div class="f"><label>Keperluan</label><select class="input" id="bPurpose">${['Konsultasi', 'Penandatanganan akta', 'Penyerahan dokumen', 'Pengambilan salinan akta'].map((x) => `<option>${x}</option>`).join('')}</select></div>
        <div class="f"><label>Terkait pekerjaan</label><select class="input" id="bJob"><option value="">— umum —</option>${myJobs.map((j) => `<option value="${j.id}">${esc(j.title + (j.subtitle ? ' · ' + j.subtitle : ''))}</option>`).join('')}</select></div></div>
      <div class="days" id="bDays" style="margin-top:12px">${days.map((d) => { const x = F.parse(d); return `<button data-d="${d}" class="${d === bk.date ? 'on' : ''}">${F.HARI[x.getDay()].slice(0, 3)}<b>${x.getDate()}</b>${F.BLN[x.getMonth()]}</button>`; }).join('')}</div>
      <div class="slots" id="bSlots" style="margin-top:12px"></div>
      <div class="f" style="margin-top:12px"><label class="small" style="font-weight:600">Catatan untuk kantor (opsional)</label><input class="input" id="bNote" placeholder="mis. membawa 2 saksi"></div>
      <button class="btn primary" id="bGo" style="margin-top:12px" disabled>Pilih jam</button><p class="tiny muted" style="margin-top:8px">Jam yang tersedia dihitung dari ketersediaan ruang dan staf penanggung jawab. Konfirmasi dikirim ke email Anda.</p></div>
      <div class="card"><h3>Jadwal saya</h3><div class="list small" style="margin-top:8px">${mine.map((a) => `<div class="it"><div style="flex:1"><b>${esc(a.title)}</b><div class="muted">${F.tgl(a.date, 'day')} · ${esc(a.start)}–${esc(a.end)} · ${esc(a.room || '')}${a.pic ? ' · ' + esc(a.pic) : ''}</div></div>
        ${NK.ui.tag(a.status, a.status === 'terjadwal' ? (a.date >= F.today() ? 'b' : '') : a.status === 'batal' ? 'r' : 'g')}${a.status === 'terjadwal' && a.date > F.today() ? `<button class="btn sm" data-cancel="${a.id}">Batalkan</button>` : ''}</div>`).join('') || '<div class="muted">Belum ada jadwal.</div>'}</div></div>`;
    const drawSlots = () => {
      const job = myJobs.find((j) => j.id === Number($('#bJob').value)); const ss = slotsFor(bk.date, job ? job.pic_user_id : null);
      $('#bSlots').innerHTML = ss.map((s) => `<button data-s="${s.start}" ${s.ok ? '' : 'disabled'} class="${bk.slot && bk.slot.start === s.start ? 'on' : ''}">${s.start}</button>`).join('');
      if (bk.slot && !ss.find((s) => s.start === bk.slot.start && s.ok)) bk.slot = null;
      $('#bGo').disabled = !bk.slot; $('#bGo').textContent = bk.slot ? `Pesan ${F.tgl(bk.date, 'day')} pukul ${bk.slot.start}` : 'Pilih jam';
      $$('#bSlots [data-s]').forEach((b) => (b.onclick = () => { bk.slot = ss.find((s) => s.start === b.dataset.s); drawSlots(); }));
    };
    drawSlots();
    $('#bJob').onchange = drawSlots;
    $$('#bDays [data-d]').forEach((b) => (b.onclick = () => { bk.date = b.dataset.d; bk.slot = null; $$('#bDays [data-d]').forEach((x) => x.classList.toggle('on', x === b)); drawSlots(); }));
    $('#bNote').oninput = () => (dirty = true);
    $('#bGo').onclick = async () => {
      const job = myJobs.find((j) => j.id === Number($('#bJob').value)); const purpose = $('#bPurpose').value; const note = $('#bNote').value.trim();
      const res = await safe(DB.write('janji temu dari portal', () => {
        const fresh = slotsFor(bk.date, job ? job.pic_user_id : null).find((s) => s.start === bk.slot.start);
        if (!fresh || !fresh.ok) throw new Error('Jam ini baru saja terisi. Silakan pilih jam lain.');
        const id = DB.insert('appointments', { date: bk.date, start: fresh.start, end: fresh.end, room_id: fresh.room_id, user_id: job ? job.pic_user_id : null, client_id: me.id, job_id: job ? job.id : null, title: purpose + ' — ' + me.name, source: 'portal', status: 'terjadwal', notes: note || null, created_at: F.nowStamp() });
        const room = DB.val('SELECT name FROM rooms WHERE id=?', [fresh.room_id]);
        DB.notify('kantor', 'Janji temu baru dari portal', `${me.name} · ${purpose} · ${F.tgl(bk.date)} ${fresh.start}`, { user_id: job ? job.pic_user_id : null, client_id: me.id, link: '#/kalender' });
        if (me.email) DB.email(me.email, me.name, 'Konfirmasi janji temu ' + F.tgl(bk.date, 'long') + ' ' + fresh.start, `Yth. ${me.name},\n\nJanji temu Anda (${purpose}) terjadwal pada ${F.tgl(bk.date, 'day')} pukul ${fresh.start}–${fresh.end} WIB di ${room} — ${office().address || ''}.\nMohon membawa KTP asli.\n\nSalam,\n${office().name}`, 'jadwal', me.id);
        DB.log('membuat janji temu lewat portal', 'appointments', id, `${bk.date} ${fresh.start}`);
        return id;
      }), 'Janji temu dibuat — konfirmasi dikirim ke email');
      if (res) { bk.slot = null; dirty = false; draw(); }
    };
    v.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async () => {
      if (!(await NK.ui.confirm('Batalkan janji temu?', 'Kantor akan diberi tahu.', { danger: true, ok: 'Batalkan' }))) return;
      await DB.write('janji temu dibatalkan klien', () => { const a = DB.get('SELECT * FROM appointments WHERE id=? AND client_id=?', [Number(b.dataset.cancel), me.id]); DB.run("UPDATE appointments SET status='batal' WHERE id=?", [a.id]); DB.notify('kantor', 'Janji temu dibatalkan klien', `${me.name} · ${F.tgl(a.date)} ${a.start}`, { user_id: a.user_id, client_id: me.id, link: '#/kalender' }); DB.log('membatalkan janji temu lewat portal', 'appointments', a.id, a.date + ' ' + a.start); });
      toast('Dibatalkan', 'ok'); draw();
    }));
  }

  // ---------- billing ----------
  function billing(v) {
    const S = NK.sales; const bi = S.bankInfo();
    const quos = DB.all("SELECT * FROM quotations WHERE client_id=? AND status<>'draft' ORDER BY date DESC", [me.id]).map((q) => Object.assign(q, { total: S.quoTotal(q.id), eff: S.quoEffective(q) }));
    const invs = DB.all("SELECT * FROM invoices WHERE client_id=? AND status<>'batal' ORDER BY date DESC", [me.id]).map((i) => Object.assign(i, NK.acc.receivable(i.id), { pend: DB.val("SELECT COALESCE(SUM(amount),0) FROM payments WHERE invoice_id=? AND status='menunggu verifikasi'", [i.id]) }));
    const kws = DB.all('SELECT * FROM receipts WHERE client_id=? ORDER BY date DESC', [me.id]);
    v.innerHTML = `${quos.length ? `<div class="card" style="margin-bottom:14px"><h3>Penawaran</h3><div class="list small" style="margin-top:8px">${quos.map((q) => `<div class="it"><div style="flex:1"><b>${esc(q.title)}</b><div class="muted"><span class="mono">${esc(q.no)}</span> · ${F.rp(q.total)} · berlaku s.d. ${F.tgl(q.valid_until)}</div></div>
        ${q.eff === 'kedaluwarsa' ? NK.ui.tag('kedaluwarsa', 'r') : NK.ui.tag(...S.QUO_STATUS[q.eff])}<button class="btn sm" data-q="${q.id}">Lihat</button>${['terkirim', 'negosiasi'].includes(q.eff) ? `<button class="btn sm primary" data-qok="${q.id}">Setujui</button>` : ''}</div>`).join('')}</div></div>` : ''}
      <div class="card" style="margin-bottom:14px"><h3>Tagihan</h3>${bi ? `<div class="notice info small" style="margin:8px 0">Transfer ke <b>${esc(bi.bank)} ${esc(bi.number)}</b> a.n. ${esc(bi.holder || '')}${bi.va ? ' · VA ' + esc(bi.va) : ''}, lalu unggah bukti transfer.</div>` : ''}
        <div class="list small">${invs.map((i) => `<div class="it" style="flex-wrap:wrap"><div style="flex:1;min-width:180px"><b class="mono">${esc(i.no)}</b><div class="muted">${F.tgl(i.date)} · total ${F.rp(i.total)} · jatuh tempo ${F.tgl(i.due_date)}</div>${i.pend ? `<div class="tiny" style="color:var(--amber)">Bukti transfer ${F.rp(i.pend)} sedang diverifikasi</div>` : ''}</div>
          ${i.due > 0 ? `<b style="color:${NK.sales.invOverdue(i) ? 'var(--red)' : 'var(--ink)'}">${F.rp(i.due)}</b>` : NK.ui.tag('Lunas', 'g')}<button class="btn sm" data-i="${i.id}">Lihat</button>${i.due - i.pend > 0 ? `<button class="btn sm primary" data-pay="${i.id}">Unggah bukti</button>` : ''}</div>`).join('') || '<div class="muted">Belum ada tagihan.</div>'}</div></div>
      <div class="card"><h3>Kwitansi</h3><div class="list small" style="margin-top:8px">${kws.map((k) => `<div class="it"><div style="flex:1"><b class="mono">${esc(k.no)}</b><div class="muted">${F.tgl(k.date)} · ${esc(k.description)}</div></div><b>${F.rp(k.amount)}</b><button class="btn sm" data-k="${k.id}">Lihat</button></div>`).join('') || '<div class="muted">Belum ada kwitansi.</div>'}</div></div>`;
    v.onclick = async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.q) NK.docs.show(S.quoDoc(Number(t.dataset.q)));
      if (t.dataset.i) NK.docs.show(S.invDoc(Number(t.dataset.i)));
      if (t.dataset.k) NK.docs.show(S.kwDoc(Number(t.dataset.k)));
      if (t.dataset.qok) {
        const q = quos.find((x) => x.id === Number(t.dataset.qok));
        if (!(await NK.ui.confirm('Setujui penawaran?', `${esc(q.title)} senilai <b>${F.rp(q.total)}</b>. Kantor akan menerbitkan tagihan.`, { ok: 'Setujui' }))) return;
        await DB.write('penawaran disetujui klien', () => { DB.run("UPDATE quotations SET status='disetujui' WHERE id=? AND client_id=?", [q.id, me.id]); DB.notify('kantor', 'Penawaran disetujui klien', `${q.no} · ${me.name} · ${F.rp(q.total)}`, { client_id: me.id, link: '#/penjualan/penawaran-' + q.id }); DB.log('menyetujui penawaran lewat portal', 'quotations', q.id, q.no); });
        toast('Terima kasih — penawaran disetujui', 'ok'); draw();
      }
      if (t.dataset.pay) payDrawer(invs.find((x) => x.id === Number(t.dataset.pay)));
    };
  }
  function payDrawer(inv) {
    let prep = null;
    NK.ui.drawer.open({ title: 'Bukti transfer ' + inv.no,
      body: `<div class="form"><div class="f"><label>Tanggal transfer</label><input class="input" type="date" id="pd" value="${F.today()}" max="${F.today()}"></div><div class="f"><label>Jumlah</label><input class="input" id="pa" data-money value="${F.num(inv.due - inv.pend)}"></div>
        <div class="f full"><label>Bank pengirim / catatan</label><input class="input" id="pn" placeholder="mis. BCA a.n. Kevin Lazuardi"></div></div>
        <button class="btn" id="pf" style="margin-top:12px">Pilih foto/PDF bukti transfer</button><div class="small muted" id="pfn" style="margin-top:6px">Belum ada file</div>`,
      footer: '<span class="spacer"></span><button class="btn primary" id="pS">Kirim bukti</button>',
      onMount(b, d) {
        NK.ui.bindMoney(b);
        b.querySelector('#pf').onclick = async () => { const f = await NK.files.pick('image/*,application/pdf'); if (!f) return; try { prep = await NK.files.prepare(f); b.querySelector('#pfn').textContent = prep.filename + ' · ' + NK.files.sizeTxt(prep.size); } catch (e) { toast(e.message, 'err'); } };
        d.querySelector('#pS').onclick = async () => {
          const amt = F.parseNum(b.querySelector('#pa').value); const date = b.querySelector('#pd').value;
          if (!prep) return toast('Lampirkan bukti transfer', 'err'); if (!(amt > 0)) return toast('Isi jumlah', 'err'); if (amt > inv.due - inv.pend) return toast('Melebihi sisa tagihan', 'err');
          await safe(DB.write('bukti transfer dari portal', () => {
            const doc = NK.files.store(prep, { name: 'Bukti transfer ' + inv.no, client_id: me.id, uploaded_by: 'klien', status: 'diterima', note: 'bukti bayar' });
            const pid = DB.insert('payments', { invoice_id: inv.id, date, amount: amt, method: 'Transfer', proof_document_id: doc, status: 'menunggu verifikasi', source: 'portal', note: b.querySelector('#pn').value.trim() || null, created_at: F.nowStamp() });
            DB.notify('kantor', 'Bukti transfer dari ' + me.name, `${inv.no} · ${F.rp(amt)}`, { client_id: me.id, link: '#/penjualan/pembayaran' });
            DB.log('mengunggah bukti transfer', 'payments', pid, inv.no + ' · ' + F.rp(amt));
          }), 'Bukti terkirim — kwitansi terbit setelah diverifikasi');
          NK.ui.drawer.close(); draw();
        };
      } });
  }

  // ---------- chat ----------
  function chat(v) {
    const ms = DB.all('SELECT m.*, u.short FROM messages m LEFT JOIN users u ON u.id=m.user_id WHERE m.client_id=? ORDER BY m.id', [me.id]);
    let last = '';
    v.innerHTML = `<div class="pchat"><div class="msgs" id="ms">${ms.map((m) => { const day = m.created_at.slice(0, 10); const sep = day !== last ? `<div class="daysep">${F.tgl(day, 'day')}</div>` : ''; last = day;
      return sep + `<div class="bub ${m.sender === 'klien' ? 'me' : 'them'}">${m.sender === 'kantor' ? `<div class="who">${esc(m.short || 'Kantor')}</div>` : ''}${esc(m.body)}<div class="tm">${esc(m.created_at.slice(11, 16))}${m.sender === 'klien' ? (m.read_at ? ' ✓✓' : ' ✓') : ''}</div></div>`; }).join('') || '<div class="small muted" style="text-align:center;margin-top:30px">Kirim pertanyaan Anda ke kantor notaris.</div>'}</div>
      <div class="comp"><textarea class="input" id="mi" rows="1" placeholder="Tulis pesan… (Enter untuk kirim)"></textarea><button class="btn primary" id="mb">Kirim</button></div></div>`;
    const box = $('#ms'); box.scrollTop = 1e6;
    if (ms.some((m) => m.sender === 'kantor' && !m.read_at)) DB.write('pesan dibaca klien', () => DB.run("UPDATE messages SET read_at=? WHERE client_id=? AND sender='kantor' AND read_at IS NULL", [F.nowStamp(), me.id]));
    const inp = $('#mi'); inp.value = sessionStorage.getItem('nk-draft') || ''; inp.focus();
    inp.oninput = () => { sessionStorage.setItem('nk-draft', inp.value); dirty = !!inp.value; };
    const sendMsg = async () => { const body = inp.value.trim(); if (!body) return; sessionStorage.removeItem('nk-draft'); dirty = false;
      await DB.write('pesan dari klien', () => { DB.insert('messages', { client_id: me.id, sender: 'klien', body, created_at: F.nowStamp() }); DB.notify('kantor', 'Pesan dari ' + me.name, body.slice(0, 80), { client_id: me.id, link: '#/pesan/' + me.id }); }); draw(); };
    $('#mb').onclick = sendMsg; inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(); } };
  }

  // ---------- profile ----------
  function profile(v) {
    const c = DB.get('SELECT * FROM clients WHERE id=?', [me.id]);
    const ro = c.kind === 'badan' ? [['Nama badan', c.name], ['Bentuk', c.company_form], ['SK / NIB', [c.sk_no, c.nib].filter(Boolean).join(' · ')], ['NPWP', c.npwp], ['Perwakilan', c.representative]] : [['Nama', c.name], ['NIK', c.nik], ['NPWP', c.npwp], ['Tempat, tanggal lahir', [c.birth_place, c.birth_date ? F.tgl(c.birth_date) : ''].filter(Boolean).join(', ')], ['Pekerjaan', c.occupation]];
    v.innerHTML = `<div class="card" style="margin-bottom:14px"><h3>Data identitas</h3><div class="kv small" style="margin-top:10px">${ro.map(([k, x]) => `<span>${k}</span><span>${esc(x || '—')}</span>`).join('')}</div><p class="tiny muted" style="margin-top:10px">Perubahan data identitas dilakukan kantor berdasarkan dokumen asli (prinsip mengenali pengguna jasa).</p></div>
      <div class="card"><h3>Kontak</h3><div class="form" style="margin-top:10px"><div class="f"><label>Telepon</label><input class="input" id="ph" value="${esc(c.phone || '')}"></div><div class="f"><label>Email (untuk login)</label><input class="input" value="${esc(c.email || '')}" disabled></div><div class="f full"><label>Alamat surat-menyurat</label><input class="input" id="ad" value="${esc(c.address || '')}"></div></div>
        <div class="row" style="margin-top:10px"><span class="spacer"></span><button class="btn primary" id="sv">Simpan kontak</button></div></div>`;
    v.addEventListener('input', () => (dirty = true));
    $('#sv').onclick = async () => { const ph = $('#ph').value.trim(), ad = $('#ad').value.trim(); await DB.write('kontak klien diperbarui', () => { DB.run('UPDATE clients SET phone=?, address=?, updated_at=? WHERE id=?', [ph, ad, F.nowStamp(), me.id]); DB.notify('kantor', 'Klien memperbarui kontak', me.name, { client_id: me.id, link: '#/klien/' + me.id }); DB.log('memperbarui kontak lewat portal', 'clients', me.id, me.name); }); dirty = false; toast('Disimpan', 'ok'); draw(); };
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
