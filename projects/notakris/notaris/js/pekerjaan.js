/* NotaKris — Pekerjaan: stage board, list, assignment (workload & suggestions), job detail
   (client-visible steps, document checklist, attachments), new jobs from service templates. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $ } = NK.ui; const DB = NK.db; const J = NK.jobs;
  let view = 'papan', fCat = '', fPic = '', fQ = '';
  const CAT_CLS = { N: 'p', P: 'b', U: 'a', K: 'g' };

  function jobsQuery(where, params) {
    return DB.all(`SELECT j.*, c.name client, u.short pic, u.color pic_color, s.name service,
      (SELECT COUNT(*) FROM job_checklist k WHERE k.job_id=j.id) ck_n, (SELECT COALESCE(SUM(done),0) FROM job_checklist k WHERE k.job_id=j.id) ck_d
      FROM jobs j LEFT JOIN clients c ON c.id=j.client_id LEFT JOIN users u ON u.id=j.pic_user_id LEFT JOIN services s ON s.id=j.service_id ${where || ''} ORDER BY j.due_date IS NULL, j.due_date`, params || []);
  }
  const canAssign = () => NK.auth.can('pekerjaan.tugaskan');
  function picSelect(j) {
    if (!canAssign()) return j.pic ? tag('PIC ' + j.pic) : tag('belum ditugaskan', 'r');
    const users = DB.all("SELECT id,short,capacity FROM users WHERE active=1 AND role<>'notaris' ORDER BY short");
    return `<select class="input" data-pic="${j.id}" style="width:auto;padding:3px 8px;font-size:12px;border-radius:99px;${j.pic_user_id ? '' : 'border-color:var(--red);color:var(--red)'}">
      <option value="">— belum ditugaskan —</option>${users.map((u) => `<option value="${u.id}" ${u.id === j.pic_user_id ? 'selected' : ''}>${esc(u.short)} (${J.load(u.id)}/${u.capacity})</option>`).join('')}</select>`;
  }

  async function assign(jobId, userId) {
    const j = DB.get('SELECT title,subtitle FROM jobs WHERE id=?', [jobId]);
    const u = userId ? DB.get('SELECT short FROM users WHERE id=?', [userId]) : null;
    await DB.write(u ? 'pekerjaan ditugaskan ke ' + u.short : 'penugasan dilepas', () => {
      DB.run('UPDATE jobs SET pic_user_id=? WHERE id=?', [userId || null, jobId]);
      if (userId) J.notifyAssigned(jobId, userId);
      DB.log(u ? 'menugaskan pekerjaan' : 'melepas penugasan', 'jobs', jobId, j.title + (j.subtitle ? ' — ' + j.subtitle : '') + (u ? ' → ' + u.short : ''));
    });
    toast(u ? `Ditugaskan ke ${u.short}` : 'Penugasan dilepas', 'ok');
  }
  async function moveStage(jobId, dir) {
    const order = J.STAGES.map((s) => s[0]);
    const j = DB.get('SELECT * FROM jobs WHERE id=?', [jobId]);
    const next = order[order.indexOf(j.stage) + dir]; if (!next) return;
    await DB.write('tahap pekerjaan: ' + J.STAGE_LABEL[next], () => {
      DB.run('UPDATE jobs SET stage=?, completed_at=? WHERE id=?', [next, next === 'selesai' ? F.today() : null, jobId]);
      if (next === 'selesai') { DB.run('UPDATE job_steps SET done_date=COALESCE(done_date,?) WHERE job_id=?', [F.today(), jobId]); if (j.client_id) DB.notify('klien', 'Pekerjaan selesai: ' + j.title, 'Silakan hubungi kantor untuk pengambilan dokumen.', { client_id: j.client_id }); }
      DB.log('memindahkan tahap pekerjaan', 'jobs', jobId, j.title + ' → ' + J.STAGE_LABEL[next]);
    });
  }

  // ---------- main ----------
  function render(el, param) {
    if (param && /^\d+$/.test(param)) { setTimeout(() => jobDrawer(DB.get('SELECT * FROM jobs WHERE id=?', [Number(param)])), 0); }
    const cnt = DB.get("SELECT COUNT(*) n, SUM(category='N') n1, SUM(category='P') n2, SUM(category='U') n3, SUM(pic_user_id IS NULL) un FROM jobs WHERE stage NOT IN ('selesai','batal')");
    el.innerHTML = NK.app.pageHead('Pekerjaan', `${cnt.n} aktif · Notaris ${cnt.n1 || 0} · PPAT ${cnt.n2 || 0} · Pengurusan ${cnt.n3 || 0}`, '<button class="btn" id="jBadan">+ Badan usaha</button><button class="btn primary" id="jAdd">+ Pekerjaan</button>') +
      `<div class="tabs" id="jTabs"></div><div class="toolbar row" style="margin-bottom:12px" id="jFilt"></div><div id="jBody"></div>`;
    NK.ui.tabs($('#jTabs'), [{ id: 'papan', label: 'Papan' }, { id: 'penugasan', label: 'Penugasan', count: cnt.un || 0, countClass: cnt.un ? 'r' : '' }, { id: 'daftar', label: 'Semua pekerjaan' }], view, (v) => { view = v; NK.app.refresh(); });
    $('#jAdd').onclick = () => jobDrawer(null);
    const jb = $('#jBadan'); if (jb) jb.onclick = () => NK.badanWizard();
    if (view !== 'penugasan') {
      const users = DB.all("SELECT id,short FROM users WHERE active=1 ORDER BY short");
      $('#jFilt').innerHTML = `<input class="input" id="fq" placeholder="Cari judul / klien…" value="${esc(fQ)}" style="max-width:240px">
        ${[['', 'Semua'], ['N', 'Notaris'], ['P', 'PPAT'], ['U', 'Pengurusan'], ['K', 'Keuangan']].map(([k, l]) => `<button class="chip ${fCat === k ? 'on' : ''}" data-cat="${k}">${l}</button>`).join('')}
        <select class="input" id="fpic" style="width:auto"><option value="">PIC: semua</option><option value="me" ${fPic === 'me' ? 'selected' : ''}>Pekerjaan saya</option><option value="none" ${fPic === 'none' ? 'selected' : ''}>Belum ditugaskan</option>${users.map((u) => `<option value="${u.id}" ${String(fPic) === String(u.id) ? 'selected' : ''}>${esc(u.short)}</option>`).join('')}</select>`;
      $('#fq').oninput = (e) => { fQ = e.target.value; drawBody(); const q = $('#fq'); q.focus(); q.setSelectionRange(fQ.length, fQ.length); };
      $$('[data-cat]').forEach((b) => (b.onclick = () => { fCat = b.dataset.cat; NK.app.refresh(); }));
      $('#fpic').onchange = (e) => { fPic = e.target.value; drawBody(); };
    }
    drawBody();
  }
  const $$ = NK.ui.$$;
  function filterJobs(rows) {
    const q = fQ.trim().toLowerCase();
    return rows.filter((j) => (!fCat || j.category === fCat) && (!fPic || (fPic === 'me' ? j.pic_user_id === NK.session.id : fPic === 'none' ? !j.pic_user_id : String(j.pic_user_id) === String(fPic)))
      && (!q || [j.title, j.subtitle, j.client, j.no].join(' ').toLowerCase().includes(q)));
  }
  function drawBody() {
    const b = $('#jBody'); if (!b) return;
    if (view === 'papan') board(b); else if (view === 'penugasan') assignView(b); else list(b);
  }

  function board(b) {
    const recent = F.addDays(F.today(), -14);
    const rows = filterJobs(jobsQuery("WHERE j.stage<>'batal' AND (j.stage<>'selesai' OR j.completed_at>=?)", [recent]));
    b.innerHTML = `<div class="kanban">${J.STAGES.map(([k, l]) => { const js = rows.filter((j) => j.stage === k); return `<div class="kcol" data-col="${k}"><h4>${l}<span>${js.length}</span></h4>${js.map((j) => card(j, k)).join('') || '<div class="small muted" style="padding:6px">Kosong</div>'}</div>`; }).join('')}</div>
      <p class="tiny muted" style="margin-top:8px">Tip: seret kartu ke kolom lain untuk memindahkan tahap.</p>`;
    bindCards(b); bindDrag(b);
  }
  // Drag & drop between stage columns (same rules as the arrow buttons: finished jobs stay finished).
  function bindDrag(b) {
    const order = J.STAGES.map((s) => s[0]);
    let dragId = null; let from = null;
    const clearDrop = () => b.querySelectorAll('.kcol').forEach((k) => k.classList.toggle('drop', false));
    b.querySelectorAll('.job[draggable="true"]').forEach((c) => {
      c.addEventListener('dragstart', (e) => { dragId = Number(c.dataset.job); from = c.closest('[data-col]').dataset.col; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragId)); });
      c.addEventListener('dragend', () => { c.classList.toggle('dragging', false); clearDrop(); dragId = null; });
    });
    b.querySelectorAll('[data-col]').forEach((col) => {
      col.addEventListener('dragover', (e) => { if (dragId === null || col.dataset.col === from) return; e.preventDefault(); col.classList.add('drop'); });
      col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.toggle('drop', false); });
      col.addEventListener('drop', async (e) => {
        e.preventDefault(); clearDrop();
        const id = dragId; const to = col.dataset.col; if (id === null || to === from) return;
        const dir = order.indexOf(to) - order.indexOf(from);
        if (to === 'selesai' && !(await NK.ui.confirm('Tandai pekerjaan selesai?', 'Semua tahap yang belum diberi tanggal akan ditandai selesai hari ini dan klien diberi tahu.', { ok: 'Tandai selesai' }))) return;
        await moveStage(id, dir); toast('Dipindah ke ' + J.STAGE_LABEL[to], 'ok'); NK.app.refresh();
      });
    });
  }
  function card(j, k) {
    const idx = J.STAGES.findIndex((s) => s[0] === k);
    return `<div class="job ${j.pic_user_id ? '' : 'un'}" data-job="${j.id}" draggable="${k !== 'selesai'}">
      <div class="row nw" style="align-items:flex-start"><b style="flex:1">${esc(j.title)}</b>${tag(J.CAT[j.category], CAT_CLS[j.category])}</div>
      <div class="muted small">${esc(j.subtitle || j.client || '')}</div>
      <div class="row" style="margin-top:6px">${k === 'selesai' ? tag('selesai ' + F.tgl(j.completed_at, 'dm'), 'g') : NK.ui.dueTag(j.due_date)}${j.ck_n ? `<span class="tag ${j.ck_d >= j.ck_n ? 'g' : ''}">📄 ${j.ck_d}/${j.ck_n}</span>` : ''}</div>
      <div class="row nw" style="margin-top:8px">${picSelect(j)}<span class="spacer"></span>
        ${idx > 0 && k !== 'selesai' ? `<button class="btn sm" data-mv="-1" title="Tahap sebelumnya">‹</button>` : ''}${idx < 3 ? `<button class="btn sm" data-mv="1" title="Tahap berikutnya">›</button>` : ''}</div></div>`;
  }
  function bindCards(b) {
    b.onclick = (e) => {
      const card = e.target.closest('[data-job]'); if (!card) return;
      const id = Number(card.dataset.job);
      const mv = e.target.closest('[data-mv]');
      if (mv) { moveStage(id, Number(mv.dataset.mv)).then(() => NK.app.refresh()); return; }
      if (e.target.closest('select,button')) return;
      jobDrawer(DB.get('SELECT * FROM jobs WHERE id=?', [id]));
    };
    b.querySelectorAll('[data-pic]').forEach((s) => (s.onchange = () => assign(Number(s.dataset.pic), Number(s.value) || null).then(() => NK.app.refresh())));
  }

  function list(b) {
    const rows = filterJobs(jobsQuery());
    b.innerHTML = '<div class="card"><div id="jl"></div></div>';
    NK.ui.dataTable($('#jl'), {
      rows, noSearch: true, exportName: 'Daftar pekerjaan',
      filters: [{ key: 'stage', label: 'Tahap', options: Object.entries(J.STAGE_LABEL) }],
      columns: [
        { key: 'no', label: 'No.', render: (r) => `<span class="mono">${esc(r.no)}</span>` },
        { key: 'title', label: 'Pekerjaan', render: (r) => `<b>${esc(r.title)}</b><div class="sub">${esc(r.subtitle || '')}</div>` },
        { key: 'client', label: 'Klien' }, { key: 'category', label: 'Kategori', render: (r) => tag(J.CAT[r.category], CAT_CLS[r.category]), value: (r) => J.CAT[r.category] },
        { key: 'stage', label: 'Tahap', render: (r) => tag(J.STAGE_LABEL[r.stage], r.stage === 'selesai' ? 'g' : r.stage === 'batal' ? '' : 'b'), value: (r) => J.STAGE_LABEL[r.stage] },
        { key: 'pic', label: 'PIC', render: (r) => (r.pic ? esc(r.pic) : tag('belum', 'r')) },
        { key: 'due_date', label: 'Tenggat', render: (r) => (r.stage === 'selesai' ? F.tgl(r.completed_at) : r.stage === 'batal' ? '—' : NK.ui.dueTag(r.due_date)), value: (r) => r.due_date },
        { key: 'ck', label: 'Dokumen', render: (r) => (r.ck_n ? r.ck_d + '/' + r.ck_n : '—'), value: (r) => r.ck_d + '/' + r.ck_n },
        ...(NK.auth.can('biaya') ? [{ key: 'value', label: 'Nilai', num: true, render: (r) => (r.value ? F.rp(r.value) : '—') }] : [])
      ],
      onRow: (r) => jobDrawer(DB.get('SELECT * FROM jobs WHERE id=?', [r.id]))
    });
  }

  function assignView(b) {
    const un = jobsQuery("WHERE j.stage NOT IN ('selesai','batal') AND j.pic_user_id IS NULL");
    const staff = DB.all("SELECT * FROM users WHERE active=1 AND role<>'notaris' ORDER BY short");
    b.innerHTML = `<div class="assign"><div class="card"><div class="card-h"><h3>Belum ditugaskan</h3><span class="hint">${un.length} pekerjaan</span></div>
      ${un.length ? un.map((j) => { const s = J.suggest(j.category); return `<div class="check" style="display:block;padding:10px 0;border-bottom:1px solid var(--line-2)" data-job="${j.id}">
        <b>${esc(j.title)}</b><div class="small muted">${esc(j.subtitle || j.client || '')}</div><div class="row" style="margin-top:6px">${NK.ui.dueTag(j.due_date)}${tag(J.CAT[j.category], CAT_CLS[j.category])}</div>
        <div class="row" style="margin-top:8px">${picSelect(j)}${s && canAssign() ? `<button class="btn sm gold" data-sug="${j.id}" data-to="${s.id}">Tugaskan ke ${esc(s.short)}</button>` : ''}</div>
        ${s ? `<div class="tiny" style="color:var(--green);margin-top:4px">Saran: ${esc(s.short)} — beban ${s.load}/${s.capacity}, sesuai kategori ${J.CAT[j.category]}</div>` : '<div class="tiny muted" style="margin-top:4px">Tidak ada staf yang sesuai dan tersedia hari ini</div>'}</div>`; }).join('') : '<div class="notice ok">Semua pekerjaan sudah ditugaskan.</div>'}</div>
      <div class="lanes">${staff.map((u) => { const js = jobsQuery("WHERE j.stage NOT IN ('selesai','batal') AND j.pic_user_id=?", [u.id]); const r = js.length / u.capacity; const leave = J.onLeave(u.id);
        return `<div class="card emp"><div class="row nw">${NK.ui.avatar(u.name, u.color)}<div style="min-width:0"><b>${esc(u.short)}</b><div class="tiny muted">${esc(u.title || NK.auth.ROLES[u.role].label)}</div></div><b style="margin-left:auto">${js.length}/${u.capacity}</b></div>
          <div class="bar" style="margin:8px 0"><i style="width:${Math.min(100, r * 100)}%;background:${r >= 1 ? 'var(--red)' : r >= 0.75 ? 'var(--amber)' : 'var(--green)'}"></i></div>${leave ? tag('sedang cuti', 'a') : ''}
          ${js.map((j) => `<div class="mini" data-job="${j.id}" style="cursor:pointer"><span style="flex:1"><b>${esc(j.title)}</b><br><span class="muted">${esc(j.subtitle || j.client || '')}</span></span>${NK.ui.dueTag(j.due_date)}</div>`).join('') || '<div class="small muted">Tidak ada tugas aktif</div>'}</div>`; }).join('')}</div></div>`;
    bindCards(b);
    b.querySelectorAll('[data-sug]').forEach((x) => (x.onclick = (e) => { e.stopPropagation(); assign(Number(x.dataset.sug), Number(x.dataset.to)).then(() => NK.app.refresh()); }));
  }

  // ---------- job drawer (detail or new) ----------
  function jobDrawer(job, preset) {
    if (!job) return newJobDrawer(preset || {});
    const j = DB.get(`SELECT j.*, c.name client, c.email client_email, s.name service, co.name company FROM jobs j LEFT JOIN clients c ON c.id=j.client_id
      LEFT JOIN services s ON s.id=j.service_id LEFT JOIN companies co ON co.id=j.company_id WHERE j.id=?`, [job.id]);
    if (!j) return;
    const steps = DB.all('SELECT * FROM job_steps WHERE job_id=? ORDER BY seq', [j.id]);
    const chk = DB.all('SELECT k.*, d.filename, d.status dstatus, d.uploaded_by, (d.data IS NOT NULL) has FROM job_checklist k LEFT JOIN documents d ON d.id=k.document_id WHERE k.job_id=? ORDER BY k.id', [j.id]);
    const log = DB.all("SELECT * FROM activity_log WHERE entity='jobs' AND entity_id=? ORDER BY id DESC LIMIT 12", [j.id]);
    const cur = steps.find((s) => !s.done_date);
    const fields = [{ name: 'title', label: 'Judul', required: true }, { name: 'subtitle', label: 'Keterangan' }, { name: 'due_date', label: 'Tenggat', type: 'date' },
      ...(NK.auth.can('biaya') ? [{ name: 'value', label: 'Nilai pekerjaan', type: 'money' }] : []), { name: 'notes', label: 'Catatan internal', type: 'textarea', full: true, rows: 2 }];
    NK.ui.drawer.open({
      title: j.title, wide: true,
      headExtra: `<span class="tag">${esc(j.no)}</span>${tag(NK.jobs.STAGE_LABEL[j.stage], j.stage === 'selesai' ? 'g' : 'b')}`,
      body: `<div class="kv" style="margin-bottom:14px"><span>Layanan</span><span>${esc(j.service || '')}</span><span>Klien</span><span>${j.client_id ? `<a href="#/klien/${j.client_id}">${esc(j.client)}</a>` : '—'}</span>
          ${j.company ? `<span>Perseroan</span><span><a href="#/kepatuhan/${j.company_id}">${esc(j.company)}</a></span>` : ''}<span>PIC</span><span>${picSelect(j)}</span><span>Dibuat</span><span>${esc(j.created_at)}</span></div>
        <div class="row" style="margin-bottom:16px">${NK.jobs.STAGES.map(([k, l]) => `<button class="chip ${j.stage === k ? 'on' : ''}" data-stage="${k}">${l}</button>`).join('')}</div>
        <div class="grid g2" style="gap:14px">
          <div class="card" style="padding:14px"><h3>Tahap (terlihat klien di portal)</h3><div class="tl">${steps.map((s) => `<div class="st ${s.done_date ? 'done' : s === cur ? 'cur' : ''}"><div class="dt">${s.done_date ? '✓' : ''}</div><div style="flex:1"><b>${esc(s.name)}</b><small>${s.done_date ? 'Selesai ' + F.tgl(s.done_date) : s.eta ? 'Estimasi ' + F.tgl(s.eta) : ''}</small>
            ${s === cur && j.stage !== 'selesai' ? `<div class="row" style="margin-top:6px"><button class="btn sm primary" data-step="${s.id}">Tandai selesai</button><input type="date" class="input" data-eta="${s.id}" value="${s.eta || ''}" style="width:150px;padding:4px 6px" title="Estimasi untuk klien"></div>` : ''}</div></div>`).join('') || '<div class="small muted">Tidak ada tahap.</div>'}</div></div>
          <div class="card" style="padding:14px"><div class="card-h"><h3>Checklist dokumen</h3><button class="btn sm" id="ckAdd" style="margin-left:auto">+ Item</button></div><div class="list">${chk.map((k) => `<div class="it">
            <input type="checkbox" data-ck="${k.id}" ${k.done ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--plum);margin-top:2px">
            <div style="flex:1;min-width:0"><span>${esc(k.name)}</span>${k.required ? '' : ' <span class="tiny muted">(opsional)</span>'}${k.client_upload ? '' : ' <span class="tiny muted">(diserahkan langsung)</span>'}
            ${k.document_id ? `<div class="tiny muted">${esc(k.filename || '')} ${k.uploaded_by === 'klien' ? tag('dari klien', 'p') : ''} ${k.dstatus === 'menunggu verifikasi' ? tag('perlu verifikasi', 'a') : ''}</div>` : ''}</div>
            ${k.document_id ? (k.has ? `<button class="btn sm" data-dopen="${k.document_id}">Lihat</button>` : '') : `<button class="btn sm" data-dup="${k.id}">Unggah</button>`}</div>`).join('') || '<div class="small muted">Tidak ada checklist.</div>'}</div></div></div>
        <div class="card" style="padding:14px;margin-top:14px"><h3>Detail</h3><div id="jf">${NK.ui.formHTML(fields, j)}</div></div>
        <div class="card" style="padding:14px;margin-top:14px"><h3>Riwayat</h3><div class="list small">${log.map((l) => `<div class="it"><div><b>${esc(l.actor)}</b> ${esc(l.action)} ${l.detail ? '<span class="muted">· ' + esc(l.detail) + '</span>' : ''}<div class="tiny muted">${esc(l.at)}</div></div></div>`).join('') || '<span class="muted">—</span>'}</div></div>`,
      footer: `${j.stage !== 'batal' && NK.auth.can('hapus') ? '<button class="btn" id="jCancel">Batalkan pekerjaan</button>' : ''}<span class="spacer"></span><button class="btn primary" id="jSave">Simpan detail</button>`,
      onMount(b, d) {
        NK.ui.bindMoney(b);
        const reopen = () => jobDrawer({ id: j.id });
        b.querySelectorAll('[data-pic]').forEach((s) => (s.onchange = () => assign(j.id, Number(s.value) || null).then(() => { NK.app.refresh(); reopen(); })));
        b.querySelectorAll('[data-stage]').forEach((x) => (x.onclick = async () => {
          const order = NK.jobs.STAGES.map((s) => s[0]); const diff = order.indexOf(x.dataset.stage) - order.indexOf(j.stage);
          if (!diff) return;
          await DB.write('tahap pekerjaan: ' + NK.jobs.STAGE_LABEL[x.dataset.stage], () => {
            DB.run('UPDATE jobs SET stage=?, completed_at=? WHERE id=?', [x.dataset.stage, x.dataset.stage === 'selesai' ? F.today() : null, j.id]);
            if (x.dataset.stage === 'selesai') { DB.run('UPDATE job_steps SET done_date=COALESCE(done_date,?) WHERE job_id=?', [F.today(), j.id]); if (j.client_id) DB.notify('klien', 'Pekerjaan selesai: ' + j.title, 'Silakan hubungi kantor untuk pengambilan dokumen.', { client_id: j.client_id }); }
            DB.log('memindahkan tahap pekerjaan', 'jobs', j.id, j.title + ' → ' + NK.jobs.STAGE_LABEL[x.dataset.stage]);
          });
          NK.app.refresh(); reopen();
        }));
        b.querySelectorAll('[data-step]').forEach((x) => (x.onclick = async () => {
          const s = steps.find((y) => y.id === Number(x.dataset.step));
          await DB.write('tahap selesai: ' + s.name, () => {
            DB.run('UPDATE job_steps SET done_date=? WHERE id=?', [F.today(), s.id]);
            if (j.client_id) DB.notify('klien', 'Tahap selesai: ' + s.name, j.title + (j.subtitle ? ' — ' + j.subtitle : ''), { client_id: j.client_id });
            if (j.client_email) DB.email(j.client_email, j.client, 'Perkembangan ' + j.title + ': ' + s.name + ' selesai', `Yth. ${j.client},\n\nTahap "${s.name}" untuk ${j.title}${j.subtitle ? ' (' + j.subtitle + ')' : ''} telah selesai pada ${F.tgl(F.today(), 'long')}.\nPantau perkembangan berikutnya di Portal Klien.\n\nSalam,\n${(DB.get('SELECT name FROM office WHERE id=1') || {}).name}`, 'pengingat', j.client_id);
            DB.log('menyelesaikan tahap', 'jobs', j.id, s.name);
          });
          NK.app.refresh(); reopen();
        }));
        b.querySelectorAll('[data-eta]').forEach((x) => (x.onchange = async () => { await DB.write('estimasi tahap diubah', () => DB.run('UPDATE job_steps SET eta=? WHERE id=?', [x.value || null, Number(x.dataset.eta)])); toast('Estimasi disimpan — terlihat di portal klien'); }));
        b.querySelectorAll('[data-ck]').forEach((x) => (x.onchange = async () => { await DB.write('checklist diperbarui', () => { DB.run('UPDATE job_checklist SET done=? WHERE id=?', [x.checked ? 1 : 0, Number(x.dataset.ck)]); DB.log('memperbarui checklist', 'jobs', j.id, (chk.find((k) => k.id === Number(x.dataset.ck)) || {}).name + (x.checked ? ' ✓' : ' ✗')); }); NK.app.refresh(); }));
        b.querySelectorAll('[data-dopen]').forEach((x) => (x.onclick = () => NK.files.open(Number(x.dataset.dopen))));
        b.querySelectorAll('[data-dup]').forEach((x) => (x.onclick = async () => {
          const k = chk.find((y) => y.id === Number(x.dataset.dup)); const file = await NK.files.pick(); if (!file) return;
          try {
            const prep = await NK.files.prepare(file);
            await DB.write('dokumen diunggah', () => { const did = NK.files.store(prep, { name: k.name, client_id: j.client_id, job_id: j.id, checklist_id: k.id }); DB.run('UPDATE job_checklist SET document_id=?, done=1 WHERE id=?', [did, k.id]); DB.log('mengunggah dokumen', 'jobs', j.id, k.name); });
            NK.app.refresh(); reopen();
          } catch (e) { toast(e.message, 'err'); }
        }));
        b.querySelector('#ckAdd').onclick = async () => { const n = prompt('Nama dokumen:'); if (!n) return; await DB.write('item checklist ditambah', () => DB.insert('job_checklist', { job_id: j.id, name: n.trim(), required: 1, client_upload: 1, done: 0 })); reopen(); };
        d.querySelector('#jSave').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#jf'), fields); if (!v) return;
          await DB.write('detail pekerjaan diperbarui', () => { DB.update('jobs', j.id, v); DB.log('mengubah detail pekerjaan', 'jobs', j.id, v.title); });
          toast('Disimpan', 'ok'); NK.ui.drawer.close(); NK.app.refresh();
        };
        const c = d.querySelector('#jCancel');
        if (c) c.onclick = async () => {
          if (!(await NK.ui.confirm('Batalkan pekerjaan?', 'Pekerjaan akan ditandai batal dan hilang dari papan.', { danger: true, ok: 'Batalkan' }))) return;
          await DB.write('pekerjaan dibatalkan', () => { DB.run("UPDATE jobs SET stage='batal' WHERE id=?", [j.id]); DB.log('membatalkan pekerjaan', 'jobs', j.id, j.title); });
          NK.ui.drawer.close(); NK.app.refresh();
        };
      }
    });
  }

  function newJobDrawer(p) {
    const services = DB.all('SELECT * FROM services WHERE active=1 ORDER BY category, name');
    const clients = DB.all('SELECT id,name FROM clients ORDER BY name');
    const users = DB.all("SELECT id,short,capacity,role FROM users WHERE active=1 AND role<>'notaris' ORDER BY short");
    const svc0 = services.find((s) => s.id === p.service_id) || services[0];
    const fields = [
      { name: 'service_id', label: 'Layanan', type: 'select', required: true, options: services.map((s) => [s.id, `${NK.jobs.CAT[s.category]} · ${s.name}`]) },
      { name: 'client_id', label: 'Klien', type: 'select', required: true, placeholder: '— pilih klien —', options: clients.map((c) => [c.id, c.name]) },
      { name: 'company_id', label: 'Perseroan (opsional)', type: 'select', placeholder: '—', options: DB.all('SELECT id,name FROM companies ORDER BY name').map((c) => [c.id, c.name]) },
      { name: 'title', label: 'Judul', required: true }, { name: 'subtitle', label: 'Keterangan (mis. nama PT / objek)' },
      { name: 'pic_user_id', label: 'PIC', type: 'select', placeholder: '— belum ditugaskan —', options: users.map((u) => [u.id, `${u.short} (${NK.jobs.load(u.id)}/${u.capacity})`]) },
      { name: 'due_date', label: 'Tenggat', type: 'date' },
      ...(NK.auth.can('biaya') ? [{ name: 'value', label: 'Nilai pekerjaan', type: 'money' }] : [])
    ];
    const vals = Object.assign({ service_id: svc0.id, title: svc0.name, due_date: F.addDays(F.today(), svc0.sla_days || 14), value: svc0.default_fee }, p);
    NK.ui.drawer.open({ title: 'Pekerjaan baru', wide: true,
      body: `<div id="nf">${NK.ui.formHTML(fields, vals)}</div><div class="small" id="nSug" style="margin-top:10px"></div><div class="small muted" style="margin-top:6px">Tahap & checklist dokumen dibuat dari templat layanan (ubah di Pengaturan → Layanan). <a href="javascript:void 0" id="nNewClient">+ Klien baru</a></div>`,
      footer: '<button class="btn primary" id="nSave">Buat pekerjaan</button>',
      onMount(b, d) {
        NK.ui.bindMoney(b);
        const sugg = () => { const s = services.find((x) => x.id === Number(b.querySelector('[name=service_id]').value)); const u = s && NK.jobs.suggest(s.category); b.querySelector('#nSug').innerHTML = u ? `<span style="color:var(--green)">Saran PIC: <b>${esc(u.short)}</b> (beban ${u.load}/${u.capacity})</span> <button class="btn sm" id="useSug">Pakai</button>` : ''; const us = b.querySelector('#useSug'); if (us) us.onclick = () => (b.querySelector('[name=pic_user_id]').value = u.id); };
        b.querySelector('[name=service_id]').onchange = (e) => {
          const s = services.find((x) => x.id === Number(e.target.value));
          b.querySelector('[name=title]').value = s.name; b.querySelector('[name=due_date]').value = F.addDays(F.today(), s.sla_days || 14);
          const v = b.querySelector('[name=value]'); if (v) v.value = s.default_fee ? F.num(s.default_fee) : ''; sugg();
        };
        b.querySelector('[name=client_id]').onchange = (e) => {
          const co = DB.all('SELECT id FROM companies WHERE client_id=?', [Number(e.target.value)]);
          if (co.length === 1) b.querySelector('[name=company_id]').value = co[0].id;
        };
        sugg();
        b.querySelector('#nNewClient').onclick = () => NK.clientDrawer(null, (id) => newJobDrawer(Object.assign({}, NK.ui.readForm(b, fields), { client_id: id })));
        d.querySelector('#nSave').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#nf'), fields); if (!v) return;
          ['service_id', 'client_id', 'company_id', 'pic_user_id'].forEach((k) => (v[k] = v[k] ? Number(v[k]) : null));
          const id = await DB.write('pekerjaan baru: ' + v.title, () => NK.jobs.create(v));
          NK.ui.drawer.close(); toast('Pekerjaan dibuat', 'ok'); NK.app.refresh(); jobDrawer({ id });
        };
      } });
  }
  NK.jobDrawer = jobDrawer;

  NK.app.register('pekerjaan', { label: 'Pekerjaan', icon: 'job', perm: 'pekerjaan', section: 'Kantor', render,
    badge: () => (NK.auth.can('pekerjaan.tugaskan') ? DB.val("SELECT COUNT(*) FROM jobs WHERE stage NOT IN ('selesai','batal') AND pic_user_id IS NULL") || 0 : 0) });
})();
