/* NotaKris — Karyawan: team overview (workload, PMPJ screening & training per Permenkum 10/2026), attendance,
   leave approval, payroll with PPh 21 TER and journal posting, salary slips, training log.
   Plus "Absen & Cuti Saya": self-service check-in/out and leave requests for every user. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db;
  let tab = 'tim', attDate = null, attMonth = null, runId = null;
  const ATT = { hadir: ['Hadir', 'g'], terlambat: ['Terlambat', 'a'], izin: ['Izin', 'b'], sakit: ['Sakit', 'b'], dinas: ['Dinas luar', 'p'], cuti: ['Cuti', ''], alpa: ['Tanpa keterangan', 'r'] };
  const LV = { diajukan: ['Diajukan', 'a'], disetujui: ['Disetujui', 'g'], ditolak: ['Ditolak', 'r'] };
  const safe = async (p, ok) => { try { const r = await p; if (ok) toast(ok, 'ok'); return r; } catch (e) { toast(e.message, 'err'); throw e; } };
  const staff = () => DB.all("SELECT * FROM users WHERE active=1 AND role<>'notaris' ORDER BY id");
  const workdays = (a, b) => { let n = 0; for (let d = a; d <= b; d = F.addDays(d, 1)) { const w = F.parse(d).getDay(); if (w && w !== 6) n++; } return n; };
  const usedLeave = (uid, y) => DB.all("SELECT start_date, end_date FROM leaves WHERE user_id=? AND status='disetujui' AND substr(start_date,1,4)=? AND kind LIKE 'Cuti tahunan%'", [uid, y]).reduce((s, l) => s + workdays(l.start_date, l.end_date), 0);
  const lateAfter = () => DB.setting('jam_masuk_toleransi', '08:15') || '08:15';
  const nowHM = () => { const d = new Date(); return F.pad(d.getHours()) + ':' + F.pad(d.getMinutes()); };

  function render(el, param) {
    if (['tim', 'kehadiran', 'cuti', 'gaji', 'pelatihan'].includes(param)) tab = param;
    if (tab === 'gaji' && !NK.auth.can('karyawan.gaji')) tab = 'tim';
    const st = staff(); const Y = F.today().slice(0, 4);
    const trainedRecent = (uid) => DB.val("SELECT MAX(date) FROM trainings WHERE user_id=? AND kind='pmpj'", [uid]);
    const notTrained = st.filter((u) => { const t = trainedRecent(u.id); return !t || F.daysBetween(t, F.today()) > 365; });
    const pendingLv = DB.val("SELECT COUNT(*) FROM leaves WHERE status='diajukan'");
    const today = DB.all('SELECT status FROM attendance WHERE date=?', [F.today()]);
    el.innerHTML = NK.app.pageHead('Karyawan', 'Tim, kehadiran, cuti, penggajian, dan pelatihan PMPJ.', '') +
      `<div class="grid g4" style="margin-bottom:16px">
        <div class="card kpi"><div class="l">Staf aktif</div><div class="n">${st.length}</div><div class="d">${today.filter((a) => ['hadir', 'terlambat', 'dinas'].includes(a.status)).length} masuk hari ini</div></div>
        <div class="card kpi"><div class="l">Pengajuan cuti</div><div class="n" style="color:${pendingLv ? 'var(--amber)' : 'inherit'}">${pendingLv}</div></div>
        <div class="card kpi"><div class="l">Belum pelatihan PMPJ (12 bln)</div><div class="n" style="color:${notTrained.length ? 'var(--red)' : 'inherit'}">${notTrained.length}</div><div class="d">${esc(notTrained.map((u) => u.short).join(', ') || 'semua lengkap')}</div></div>
        <div class="card kpi"><div class="l">Beban gaji ${Y}</div><div class="n">${NK.auth.can('karyawan.gaji') ? F.rpShort(DB.val("SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_code='5-1000' AND substr(e.date,1,4)=?", [Y])) : '•••'}</div></div></div>
      <div class="tabs" id="kTabs"></div><div id="kBody" style="margin-top:14px"></div>`;
    const tabs = [{ id: 'tim', label: 'Tim' }, { id: 'kehadiran', label: 'Kehadiran' }, { id: 'cuti', label: 'Cuti', count: pendingLv || null, countClass: 'a' }];
    if (NK.auth.can('karyawan.gaji')) tabs.push({ id: 'gaji', label: 'Penggajian' });
    tabs.push({ id: 'pelatihan', label: 'Pelatihan & skrining', count: notTrained.length || null, countClass: 'r' });
    NK.ui.tabs($('#kTabs'), tabs, tab, (t) => { tab = t; NK.app.refresh(); });
    const b = $('#kBody');
    ({ tim: team, kehadiran: attendance, cuti: leaves, gaji: payroll, pelatihan: trainings })[tab](b, st);
  }

  // ---------- team ----------
  function team(b, st) {
    const J = NK.jobs;
    b.innerHTML = `<div class="lanes">${st.map((u) => {
      const load = DB.val("SELECT COUNT(*) FROM jobs WHERE pic_user_id=? AND stage NOT IN ('selesai','batal')", [u.id]); const done30 = DB.val("SELECT COUNT(*) FROM jobs WHERE pic_user_id=? AND stage='selesai' AND completed_at>=?", [u.id, F.addDays(F.today(), -30)]);
      const leave = J.onLeave(u.id); const t = DB.val("SELECT MAX(date) FROM trainings WHERE user_id=? AND kind='pmpj'", [u.id]); const tOk = t && F.daysBetween(t, F.today()) <= 365;
      const left = u.leave_quota - usedLeave(u.id, F.today().slice(0, 4));
      return `<div class="card emp" data-u="${u.id}" style="cursor:pointer"><div class="row nw">${NK.ui.avatar(u.name, u.color)}<div style="min-width:0"><b>${esc(u.short)}</b><div class="tiny muted">${esc(u.title || NK.auth.ROLES[u.role].label)}</div></div>${leave ? tag('cuti', 'a') : ''}</div>
        <div class="row small" style="margin-top:10px"><span>Beban</span><span class="spacer"></span><b>${load}/${u.capacity}</b></div><div class="bar"><i style="width:${Math.min(100, (load / u.capacity) * 100)}%;${load > u.capacity ? 'background:var(--red)' : ''}"></i></div>
        <div class="kv small" style="margin-top:8px"><span>Selesai 30 hari</span><span>${done30} pekerjaan</span><span>Sisa cuti</span><span>${left} hari</span><span>Bergabung</span><span>${F.tgl(u.joined)}</span>
          <span>Skrining</span><span>${u.screened_date ? F.tgl(u.screened_date) : tag('belum', 'r')}</span><span>PMPJ</span><span>${tOk ? '✓ ' + F.tgl(t, 'dm') : tag(t ? 'kedaluwarsa' : 'belum', 'r')}</span><span>Kerahasiaan</span><span>${u.confidentiality_signed ? '✓ ditandatangani' : tag('belum', 'r')}</span></div></div>`; }).join('')}</div>
      <p class="small muted" style="margin-top:12px">Tambah atau nonaktifkan pengguna di Pengaturan → Pengguna. Klik kartu untuk data kepegawaian.</p>`;
    b.querySelectorAll('[data-u]').forEach((x) => (x.onclick = () => staffDrawer(Number(x.dataset.u))));
  }
  function staffDrawer(id) {
    const u = DB.get('SELECT * FROM users WHERE id=?', [id]); const gaji = NK.auth.can('karyawan.gaji');
    const fields = [{ name: 'nik', label: 'NIK' }, { name: 'npwp', label: 'NPWP' }, { name: 'ptkp', label: 'Status PTKP', type: 'select', options: NK.pay.PTKP.map((p) => [p, p + ' (TER ' + NK.pay.category(p) + ')']) },
      { name: 'joined', label: 'Tanggal bergabung', type: 'date' }, { name: 'leave_quota', label: 'Jatah cuti tahunan (hari)', type: 'number' }, { name: 'capacity', label: 'Kapasitas pekerjaan aktif', type: 'number' },
      { name: 'screened_date', label: 'Tanggal skrining staf (PMPJ)', type: 'date' }, { name: 'confidentiality_signed', label: 'Pernyataan kerahasiaan sudah ditandatangani', type: 'checkbox' }]
      .concat(gaji ? [{ section: 'Gaji' }, { name: 'base_salary', label: 'Gaji pokok', type: 'money' }, { name: 'allowance', label: 'Tunjangan tetap', type: 'money' }] : []);
    NK.ui.drawer.open({ title: u.name, body: `<div id="sf">${NK.ui.formHTML(fields, u)}</div>${gaji ? `<p class="small muted" style="margin-top:10px" id="sPph"></p>` : ''}`, footer: '<span class="spacer"></span><button class="btn primary" id="sS">Simpan</button>',
      onMount(b, d) { NK.ui.bindMoney(b);
        const upd = () => { const p = b.querySelector('#sPph'); if (!p) return; const v = NK.ui.readForm(b, fields); const g = (v.base_salary || 0) + (v.allowance || 0); p.textContent = `Perkiraan PPh 21 bulanan (TER ${NK.pay.category(v.ptkp)} ${NK.pay.rate(g, v.ptkp)}%): ${F.rp(NK.pay.pph21(g, v.ptkp))}`; };
        b.addEventListener('input', upd); b.addEventListener('change', upd); upd();
        d.querySelector('#sS').onclick = async () => { const v = NK.ui.validate(b.querySelector('#sf'), fields); if (!v) return; await DB.write('data karyawan diperbarui', () => { DB.update('users', id, v); DB.log('mengubah data kepegawaian', 'users', id, u.name); }); NK.ui.drawer.close(); toast('Disimpan', 'ok'); NK.app.refresh(); }; } });
  }

  // ---------- attendance ----------
  function attendance(b, st) {
    attDate = attDate || F.today(); attMonth = attMonth || F.today().slice(0, 7);
    const rows = st.map((u) => Object.assign({ u }, DB.get('SELECT * FROM attendance WHERE user_id=? AND date=?', [u.id, attDate]) || {}));
    const lv = (uid) => DB.get("SELECT * FROM leaves WHERE user_id=? AND status='disetujui' AND start_date<=? AND end_date>=?", [uid, attDate, attDate]);
    const end = F.addDays(F.addMonths(attMonth + '-01', 1), -1); const wd = workdays(attMonth + '-01', end < F.today() ? end : F.today());
    const recap = st.map((u) => { const r = { name: u.short, wd }; Object.keys(ATT).forEach((k) => (r[k] = DB.val('SELECT COUNT(*) FROM attendance WHERE user_id=? AND status=? AND substr(date,1,7)=?', [u.id, k, attMonth]))); r.cuti = DB.all("SELECT start_date,end_date FROM leaves WHERE user_id=? AND status='disetujui'", [u.id]).reduce((s, l) => { const a = l.start_date > attMonth + '-01' ? l.start_date : attMonth + '-01'; const z = l.end_date < end ? l.end_date : end; return s + (a <= z ? workdays(a, z) : 0); }, 0); return r; });
    b.innerHTML = `<div class="grid g2" style="align-items:start"><div class="card"><div class="card-h"><h3>Harian</h3><input type="date" class="input" id="aD" value="${attDate}" style="width:auto;margin-left:auto"></div>
        <div class="list">${rows.map((r) => { const l = lv(r.u.id); return `<div class="it">${NK.ui.avatar(r.u.name, r.u.color, 30)}<div style="flex:1"><b>${esc(r.u.short)}</b><div class="tiny muted">${r.check_in ? 'masuk ' + r.check_in : ''}${r.check_out ? ' · pulang ' + r.check_out : ''}${r.note ? ' · ' + esc(r.note) : ''}</div></div>
          ${l ? tag('cuti', '') : r.status ? tag(...ATT[r.status]) : tag('belum absen', '')}<button class="btn sm" data-edit="${r.u.id}">Ubah</button></div>`; }).join('')}</div>
        <p class="small muted" style="margin-top:8px">Batas terlambat ${lateAfter()} (ubah di Pengaturan → Database → settings “jam_masuk_toleransi”). Staf absen sendiri lewat menu “Absen & Cuti Saya”.</p></div>
      <div class="card"><div class="card-h"><h3>Rekap bulanan</h3><input type="month" class="input" id="aM" value="${attMonth}" style="width:auto;margin-left:auto"></div><div id="aR"></div></div></div>`;
    NK.ui.dataTable($('#aR'), { rows: recap, exportName: 'Rekap kehadiran ' + attMonth, noSearch: true, columns: [{ key: 'name', label: 'Staf' }, { key: 'wd', label: 'Hari kerja', num: true }].concat(Object.entries(ATT).filter(([k]) => k !== 'alpa').map(([k, v]) => ({ key: k, label: v[0], num: true }))) });
    $('#aD').onchange = (e) => { attDate = e.target.value; NK.app.refresh(); }; $('#aM').onchange = (e) => { attMonth = e.target.value; NK.app.refresh(); };
    b.querySelectorAll('[data-edit]').forEach((x) => (x.onclick = () => attDrawer(Number(x.dataset.edit), attDate)));
  }
  function attDrawer(uid, date) {
    const u = DB.get('SELECT * FROM users WHERE id=?', [uid]); const a = DB.get('SELECT * FROM attendance WHERE user_id=? AND date=?', [uid, date]) || { status: 'hadir' };
    const fields = [{ name: 'status', label: 'Status', type: 'select', options: Object.entries(ATT).map(([k, v]) => [k, v[0]]) }, { name: 'check_in', label: 'Masuk', type: 'time' }, { name: 'check_out', label: 'Pulang', type: 'time' }, { name: 'note', label: 'Keterangan', full: true }];
    NK.ui.drawer.open({ title: u.short + ' · ' + F.tgl(date), body: `<div id="af">${NK.ui.formHTML(fields, a)}</div>`, footer: '<span class="spacer"></span><button class="btn primary" id="aS">Simpan</button>',
      onMount(b, d) { d.querySelector('#aS').onclick = async () => { const v = NK.ui.readForm(b.querySelector('#af'), fields); await DB.write('kehadiran diperbarui', () => { if (a.id) DB.update('attendance', a.id, v); else DB.insert('attendance', Object.assign(v, { user_id: uid, date })); DB.log('mengubah kehadiran', 'attendance', null, u.short + ' ' + date + ' ' + v.status); }); NK.ui.drawer.close(); NK.app.refresh(); }; } });
  }

  // ---------- leave ----------
  function leaves(b) {
    const Y = F.today().slice(0, 4);
    const rows = DB.all('SELECT l.*, u.short, u.name, u.leave_quota, d.short decider FROM leaves l JOIN users u ON u.id=l.user_id LEFT JOIN users d ON d.id=l.decided_by ORDER BY (l.status=\'diajukan\') DESC, l.start_date DESC');
    rows.forEach((r) => { r.days = workdays(r.start_date, r.end_date); r.left = r.leave_quota - usedLeave(r.user_id, Y); });
    const canDecide = NK.auth.can('pekerjaan.tugaskan') || NK.session.role === 'notaris';
    b.innerHTML = '<div class="card"><div id="lT"></div></div>';
    NK.ui.dataTable($('#lT'), { rows, exportName: 'Cuti karyawan', searchKeys: ['name', 'kind', 'reason'], filters: [{ key: 'status', label: 'Status', options: Object.entries(LV).map(([k, v]) => [k, v[0]]) }],
      toolbar: '<button class="btn sm primary" id="lAdd">+ Catat cuti</button>',
      columns: [{ key: 'short', label: 'Staf', render: (r) => `<b>${esc(r.short)}</b>` }, { key: 'kind', label: 'Jenis', render: (r) => `${esc(r.kind)}<div class="sub">${esc(r.reason || '')}</div>` },
        { key: 'start_date', label: 'Tanggal', render: (r) => F.tgl(r.start_date, 'dm') + (r.end_date !== r.start_date ? ' – ' + F.tgl(r.end_date, 'dm') : '') + ` <span class="tiny muted">${r.days} hari kerja</span>`, value: (r) => r.start_date },
        { key: 'left', label: 'Sisa jatah', num: true }, { key: 'status', label: 'Status', render: (r) => tag(...LV[r.status]) + (r.decider ? ` <span class="tiny muted">${esc(r.decider)}</span>` : ''), value: (r) => LV[r.status][0] },
        { key: 'act', label: '', sortable: false, hideExport: true, render: (r) => (r.status === 'diajukan' && canDecide ? `<button class="btn sm primary" data-ok="${r.id}">Setujui</button> <button class="btn sm" data-no="${r.id}">Tolak</button>` : '') }] });
    $('#lAdd').onclick = () => leaveDrawer(null, true);
    $('#lT').addEventListener('click', async (e) => {
      const ok = e.target.closest('[data-ok]'), no = e.target.closest('[data-no]'); if (!ok && !no) return; e.stopPropagation();
      const id = Number((ok || no).dataset.ok || (ok || no).dataset.no); const l = rows.find((r) => r.id === id);
      if (ok) { const clash = DB.val("SELECT COUNT(*) FROM appointments WHERE user_id=? AND date BETWEEN ? AND ? AND status='terjadwal'", [l.user_id, l.start_date, l.end_date]); const jobs = DB.val("SELECT COUNT(*) FROM jobs WHERE pic_user_id=? AND stage NOT IN ('selesai','batal') AND due_date BETWEEN ? AND ?", [l.user_id, l.start_date, l.end_date]);
        if ((clash || jobs || l.days > l.left) && !(await NK.ui.confirm('Setujui cuti ' + l.short + '?', `${clash ? `<p>${clash} jadwal di kalender pada tanggal tersebut.</p>` : ''}${jobs ? `<p>${jobs} pekerjaan jatuh tempo selama cuti — pertimbangkan alihkan di Pekerjaan → Penugasan.</p>` : ''}${l.days > l.left ? `<p>Melebihi sisa jatah (${l.left} hari).</p>` : ''}`, { ok: 'Setujui' }))) return; }
      await DB.write('cuti ' + (ok ? 'disetujui' : 'ditolak'), () => { DB.run('UPDATE leaves SET status=?, decided_by=?, decided_at=? WHERE id=?', [ok ? 'disetujui' : 'ditolak', NK.session.id, F.today(), id]); DB.notify('kantor', 'Cuti ' + (ok ? 'disetujui' : 'ditolak'), `${F.tgl(l.start_date)} – ${F.tgl(l.end_date)}`, { user_id: l.user_id, link: '#/saya' }); DB.log((ok ? 'menyetujui' : 'menolak') + ' cuti', 'leaves', id, l.short); });
      toast('Cuti ' + (ok ? 'disetujui' : 'ditolak'), 'ok'); NK.app.refresh();
    });
  }
  function leaveDrawer(_, forOthers) {
    const fields = [forOthers ? { name: 'user_id', label: 'Staf', type: 'select', options: staff().map((u) => [u.id, u.short]) } : null, { name: 'kind', label: 'Jenis', type: 'select', options: ['Cuti tahunan', 'Cuti sakit', 'Cuti melahirkan', 'Cuti penting (keluarga)', 'Izin'].map((x) => [x, x]) },
      { name: 'start_date', label: 'Mulai', type: 'date', required: true }, { name: 'end_date', label: 'Sampai', type: 'date', required: true }, { name: 'reason', label: 'Keterangan', full: true }].filter(Boolean);
    NK.ui.drawer.open({ title: forOthers ? 'Catat cuti' : 'Ajukan cuti', body: `<div id="lf">${NK.ui.formHTML(fields, { start_date: F.addDays(F.today(), 7), end_date: F.addDays(F.today(), 7) })}</div><p class="small muted" id="lInfo" style="margin-top:8px"></p>`,
      footer: '<span class="spacer"></span><button class="btn primary" id="lS">' + (forOthers ? 'Simpan' : 'Kirim pengajuan') + '</button>',
      onMount(b, d) {
        const info = () => { const v = NK.ui.readForm(b, fields); const uid = Number(v.user_id || NK.session.id); const u = DB.get('SELECT leave_quota FROM users WHERE id=?', [uid]); b.querySelector('#lInfo').textContent = v.start_date && v.end_date && v.end_date >= v.start_date ? `${workdays(v.start_date, v.end_date)} hari kerja · sisa jatah cuti tahunan ${u.leave_quota - usedLeave(uid, F.today().slice(0, 4))} hari` : ''; };
        b.addEventListener('change', info); info();
        d.querySelector('#lS').onclick = async () => { const v = NK.ui.validate(b.querySelector('#lf'), fields, (v, fail) => { if (v.end_date < v.start_date) fail('end_date', 'Sebelum tanggal mulai'); }); if (!v) return;
          const uid = Number(v.user_id || NK.session.id); delete v.user_id;
          await DB.write('pengajuan cuti', () => { DB.insert('leaves', Object.assign(v, { user_id: uid, status: forOthers ? 'disetujui' : 'diajukan', decided_by: forOthers ? NK.session.id : null, decided_at: forOthers ? F.today() : null, created_at: F.nowStamp() }));
            if (!forOthers) DB.notify('kantor', 'Pengajuan cuti ' + NK.session.short, `${v.kind} · ${F.tgl(v.start_date)} – ${F.tgl(v.end_date)}`, { link: '#/karyawan/cuti' });
            DB.log(forOthers ? 'mencatat cuti' : 'mengajukan cuti', 'leaves', null, `${v.kind} ${v.start_date}–${v.end_date}`); });
          NK.ui.drawer.close(); toast(forOthers ? 'Cuti dicatat' : 'Pengajuan terkirim ke notaris', 'ok'); NK.app.refresh(); };
      } });
  }

  // ---------- payroll ----------
  function payroll(b, st) {
    const runs = DB.all('SELECT r.*, (SELECT SUM(base+allowance+overtime) FROM payroll_lines WHERE run_id=r.id) gross, (SELECT SUM(pph21) FROM payroll_lines WHERE run_id=r.id) pph, (SELECT SUM(net) FROM payroll_lines WHERE run_id=r.id) net FROM payroll_runs r ORDER BY r.period DESC');
    runId = runs.find((r) => r.id === runId) ? runId : (runs[0] || {}).id;
    const run = runs.find((r) => r.id === runId);
    const lines = run ? DB.all('SELECT l.*, u.name, u.short, u.ptkp FROM payroll_lines l JOIN users u ON u.id=l.user_id WHERE l.run_id=? ORDER BY u.id', [run.id]) : [];
    const draft = run && run.status === 'draft';
    b.innerHTML = `<div class="grid" style="grid-template-columns:260px 1fr;align-items:start"><div class="card"><div class="card-h"><h3>Periode</h3><button class="btn sm" id="gNew" style="margin-left:auto">+ Periode</button></div><div class="list">${runs.map((r) => `<div class="it" data-run="${r.id}" style="cursor:pointer;${r.id === runId ? 'background:var(--plum-soft);border-radius:8px' : ''}"><div style="flex:1"><b>${F.bulanTahun(r.period)}</b><div class="tiny muted">${F.rp(r.net || 0)} bersih</div></div>${tag(r.status === 'draft' ? 'draf' : 'diposting', r.status === 'draft' ? 'a' : 'g')}</div>`).join('') || '<div class="small muted">Belum ada periode.</div>'}</div></div>
      <div class="card">${run ? `<div class="card-h"><h3>Gaji ${F.bulanTahun(run.period)}</h3>${draft ? '<button class="btn sm" id="gCalc" style="margin-left:auto">Hitung ulang PPh 21 (TER)</button><button class="btn sm primary" id="gPost">Posting ke jurnal</button>' : `<span class="small muted" style="margin-left:auto">diposting ${esc(run.posted_at || '')}</span>`}</div>
        <div class="tbl-wrap"><table class="tbl items-ed"><thead><tr><th>Staf</th><th>PTKP</th><th class="num">Gaji pokok</th><th class="num">Tunjangan</th><th class="num">Lembur</th><th class="num">PPh 21</th><th class="num">Diterima</th><th></th></tr></thead><tbody>
        ${lines.map((l) => `<tr data-l="${l.id}"><td><b>${esc(l.short)}</b></td><td class="small">${esc(l.ptkp || 'TK/0')} · ${NK.pay.category(l.ptkp)} ${NK.pay.rate(l.base + l.allowance + l.overtime, l.ptkp)}%</td>
          ${['base', 'allowance', 'overtime', 'pph21'].map((k) => `<td class="num">${draft ? `<input class="input" data-k="${k}" data-money value="${F.num(l[k] || 0)}" style="width:120px;text-align:right">` : F.num(l[k] || 0)}</td>`).join('')}<td class="num"><b>${F.num(l.net)}</b></td><td><button class="btn sm" data-slip="${l.id}">Slip</button></td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2"><b>Jumlah</b></td><td class="num"><b>${F.num(lines.reduce((s, l) => s + l.base, 0))}</b></td><td class="num"><b>${F.num(lines.reduce((s, l) => s + l.allowance, 0))}</b></td><td class="num"><b>${F.num(lines.reduce((s, l) => s + (l.overtime || 0), 0))}</b></td><td class="num"><b>${F.num(run.pph || 0)}</b></td><td class="num"><b>${F.num(run.net || 0)}</b></td><td></td></tr></tfoot></table></div>
        <p class="small muted" style="margin-top:10px">Posting membuat jurnal: Dr Gaji ${F.rp(run.gross || 0)} / Cr Bank ${F.rp(run.net || 0)} / Cr Utang PPh 21 ${F.rp(run.pph || 0)}, dan menyiapkan kewajiban PPh 21 di modul Pajak. TER tidak menghitung koreksi Desember.</p>` : NK.ui.empty('Belum ada periode gaji', 'Buat periode untuk bulan berjalan.')}</div></div>`;
    b.querySelectorAll('[data-run]').forEach((x) => (x.onclick = () => { runId = Number(x.dataset.run); NK.app.refresh(); }));
    $('#gNew').onclick = async () => {
      const m = prompt('Periode gaji (YYYY-MM):', F.today().slice(0, 7)); if (!m) return; if (!/^\d{4}-\d{2}$/.test(m)) return toast('Format YYYY-MM', 'err');
      if (DB.val('SELECT 1 FROM payroll_runs WHERE period=?', [m])) return toast('Periode sudah ada', 'err');
      runId = await DB.write('periode gaji dibuat', () => { const id = DB.insert('payroll_runs', { period: m, status: 'draft' }); staff().forEach((u) => { const g = u.base_salary + u.allowance; const p = NK.pay.pph21(g, u.ptkp); DB.insert('payroll_lines', { run_id: id, user_id: u.id, base: u.base_salary, allowance: u.allowance, overtime: 0, pph21: p, net: g - p }); }); DB.log('membuat periode gaji', 'payroll_runs', id, m); return id; });
      NK.app.refresh();
    };
    if (!run) return;
    b.querySelectorAll('[data-slip]').forEach((x) => (x.onclick = () => NK.docs.show(slipDoc(Number(x.dataset.slip)))));
    if (!draft) return;
    NK.ui.bindMoney(b);
    b.querySelector('tbody').addEventListener('change', async (e) => {
      const tr = e.target.closest('[data-l]'); if (!tr) return; const v = {}; tr.querySelectorAll('[data-k]').forEach((i) => (v[i.dataset.k] = F.parseNum(i.value)));
      await DB.write('rincian gaji diubah', () => DB.run('UPDATE payroll_lines SET base=?, allowance=?, overtime=?, pph21=?, net=? WHERE id=?', [v.base, v.allowance, v.overtime, v.pph21, v.base + v.allowance + v.overtime - v.pph21, Number(tr.dataset.l)]));
      NK.app.refresh();
    });
    $('#gCalc').onclick = async () => { await DB.write('PPh 21 dihitung ulang', () => DB.all('SELECT l.*, u.ptkp FROM payroll_lines l JOIN users u ON u.id=l.user_id WHERE run_id=?', [run.id]).forEach((l) => { const g = l.base + l.allowance + (l.overtime || 0); const p = NK.pay.pph21(g, l.ptkp); DB.run('UPDATE payroll_lines SET pph21=?, net=? WHERE id=?', [p, g - p, l.id]); })); toast('PPh 21 dihitung dengan TER', 'ok'); NK.app.refresh(); };
    $('#gPost').onclick = async () => {
      const date = F.addDays(F.addMonths(run.period + '-01', 1), -1);
      if (!(await NK.ui.confirm('Posting gaji ' + F.bulanTahun(run.period) + '?', `Jurnal tanggal ${F.tgl(date)}. Setelah diposting, rincian tidak dapat diubah.`, { ok: 'Posting' }))) return;
      await safe(DB.write('gaji diposting', () => {
        NK.acc.postPayroll(run.id, date);
        const pph = DB.val('SELECT SUM(pph21) FROM payroll_lines WHERE run_id=?', [run.id]); const ex = DB.get("SELECT id FROM tax_obligations WHERE period=? AND name LIKE 'PPh 21%'", [run.period]);
        const due = (d) => F.addMonths(run.period + '-01', 1).slice(0, 8) + F.pad(d);
        if (ex) DB.run('UPDATE tax_obligations SET amount=? WHERE id=?', [pph, ex.id]); else DB.insert('tax_obligations', { name: `PPh 21 karyawan (${staff().length} staf)`, period: run.period, due_pay: due(15), due_file: due(20), amount: pph, status: 'terjadwal' });
        DB.log('memposting gaji', 'payroll_runs', run.id, run.period);
      }), 'Gaji diposting ke jurnal');
      NK.app.refresh();
    };
  }
  function slipDoc(lineId) {
    const l = DB.get('SELECT l.*, u.name, u.title, u.ptkp, u.npwp, r.period FROM payroll_lines l JOIN users u ON u.id=l.user_id JOIN payroll_runs r ON r.id=l.run_id WHERE l.id=?', [lineId]);
    const g = l.base + l.allowance + (l.overtime || 0);
    return { title: 'SLIP GAJI', no: F.bulanTahun(l.period), to: { label: 'Karyawan', lines: [l.name, l.title, 'PTKP ' + (l.ptkp || 'TK/0') + (l.npwp ? ' · NPWP ' + l.npwp : '')] }, meta: [['Periode', F.bulanTahun(l.period)]],
      head: ['No', 'Komponen', 'Jumlah (Rp)'], numCols: [2], rows: [[1, 'Gaji pokok', F.num(l.base)], [2, 'Tunjangan tetap', F.num(l.allowance)], [3, 'Lembur', F.num(l.overtime || 0)], [4, `Potongan PPh 21 (TER ${NK.pay.category(l.ptkp)} ${NK.pay.rate(g, l.ptkp)}%)`, '(' + F.num(l.pph21) + ')']],
      totals: [['Penghasilan bruto', F.num(g)], ['DITERIMA', F.rp(l.net), 1]], terbilang: F.terbilangRupiah(l.net), notes: ['Rahasia — hanya untuk karyawan yang bersangkutan.'], sign: { date: F.addDays(F.addMonths(l.period + '-01', 1), -1), title: 'Mengetahui,' } };
  }

  // ---------- trainings & screening ----------
  function trainings(b, st) {
    const rows = DB.all('SELECT t.*, u.short FROM trainings t JOIN users u ON u.id=t.user_id ORDER BY t.date DESC');
    b.innerHTML = `<div class="notice info" style="margin-bottom:12px">Permenkum 10/2026: notaris wajib menyaring (screening) calon pegawai dan memberi pelatihan PMPJ secara berkala. Catat bukti di sini; laporan bisa diekspor untuk pemeriksaan.</div>
      <div class="grid g2" style="align-items:start"><div class="card"><h3>Status per staf</h3><div class="list small" style="margin-top:8px">${st.map((u) => { const t = DB.val("SELECT MAX(date) FROM trainings WHERE user_id=? AND kind='pmpj'", [u.id]); const ok = t && F.daysBetween(t, F.today()) <= 365;
        return `<div class="it">${NK.ui.avatar(u.name, u.color, 28)}<div style="flex:1"><b>${esc(u.short)}</b><div class="tiny muted">skrining ${u.screened_date ? F.tgl(u.screened_date) : 'belum'} · kerahasiaan ${u.confidentiality_signed ? '✓' : '✗'}</div></div>${ok ? tag('PMPJ ✓ ' + F.tgl(t, 'dm'), 'g') : tag(t ? 'perlu diperbarui' : 'belum pelatihan', 'r')}</div>`; }).join('')}</div></div>
      <div class="card"><div id="trT"></div></div></div>`;
    NK.ui.dataTable($('#trT'), { rows, exportName: 'Log pelatihan', searchKeys: ['short', 'topic', 'provider'], toolbar: '<button class="btn sm primary" id="trAdd">+ Pelatihan</button>',
      columns: [{ key: 'date', label: 'Tanggal', render: (r) => F.tgl(r.date), value: (r) => r.date }, { key: 'short', label: 'Staf' }, { key: 'topic', label: 'Topik', render: (r) => `${esc(r.topic)}<div class="sub">${esc(r.provider || '')}</div>` }, { key: 'kind', label: 'Jenis', render: (r) => tag(r.kind === 'pmpj' ? 'PMPJ' : r.kind, r.kind === 'pmpj' ? 'p' : '') }] });
    $('#trAdd').onclick = () => {
      const fields = [{ name: 'date', label: 'Tanggal', type: 'date', required: true }, { name: 'kind', label: 'Jenis', type: 'select', options: [['pmpj', 'PMPJ / APU-PPT'], ['teknis', 'Teknis kenotariatan'], ['lain', 'Lainnya']] }, { name: 'topic', label: 'Topik', required: true, full: true }, { name: 'provider', label: 'Penyelenggara', full: true }];
      NK.ui.drawer.open({ title: 'Catat pelatihan', body: `<div id="tf">${NK.ui.formHTML(fields, { date: F.today(), kind: 'pmpj', topic: 'Penerapan Prinsip Mengenali Pengguna Jasa (PMPJ)' })}</div><h3 style="margin:14px 0 6px">Peserta</h3>${st.map((u) => `<label class="check-row"><input type="checkbox" data-p="${u.id}" checked> ${esc(u.name)}</label>`).join('')}`,
        footer: '<span class="spacer"></span><button class="btn primary" id="tS">Simpan</button>',
        onMount(bb, d) { d.querySelector('#tS').onclick = async () => { const v = NK.ui.validate(bb.querySelector('#tf'), fields); if (!v) return; const ps = [...bb.querySelectorAll('[data-p]:checked')].map((x) => Number(x.dataset.p)); if (!ps.length) return toast('Pilih peserta', 'err');
          await DB.write('pelatihan dicatat', () => { ps.forEach((uid) => DB.insert('trainings', Object.assign({ user_id: uid }, v))); DB.log('mencatat pelatihan', 'trainings', null, v.topic + ' · ' + ps.length + ' peserta'); }); NK.ui.drawer.close(); toast('Dicatat', 'ok'); NK.app.refresh(); }; } });
    };
  }

  // ---------- self service ----------
  function saya(el) {
    const me = NK.session; const today = DB.get('SELECT * FROM attendance WHERE user_id=? AND date=?', [me.id, F.today()]);
    const mine = DB.all('SELECT * FROM leaves WHERE user_id=? ORDER BY start_date DESC LIMIT 12', [me.id]); const u = DB.get('SELECT * FROM users WHERE id=?', [me.id]);
    const hist = DB.all('SELECT * FROM attendance WHERE user_id=? ORDER BY date DESC LIMIT 15', [me.id]);
    const slips = DB.all("SELECT l.id, r.period FROM payroll_lines l JOIN payroll_runs r ON r.id=l.run_id WHERE l.user_id=? AND r.status='diposting' ORDER BY r.period DESC LIMIT 6", [me.id]);
    el.innerHTML = NK.app.pageHead('Absen & Cuti Saya', esc(u.name) + ' · ' + F.tgl(F.today(), 'day'), '') +
      `<div class="grid g2" style="align-items:start"><div class="stack"><div class="card"><h3>Hari ini</h3><div class="row" style="margin-top:12px">
          <div style="flex:1"><div class="n" style="font-size:28px;font-weight:800">${today && today.check_in ? today.check_in : '—'}<span class="muted" style="font-size:16px"> / ${today && today.check_out ? today.check_out : '—'}</span></div><div class="small muted">masuk / pulang ${today && today.status ? '· ' + ATT[today.status][0] : ''}</div></div>
          ${!today || !today.check_in ? '<button class="btn primary" id="ciBtn">Absen masuk</button>' : !today.check_out ? '<button class="btn" id="coBtn">Absen pulang</button>' : tag('selesai', 'g')}</div>
          ${!today || !today.check_in ? `<div class="row" style="margin-top:10px"><button class="btn sm" data-st="dinas">Dinas luar</button><button class="btn sm" data-st="izin">Izin</button><button class="btn sm" data-st="sakit">Sakit</button></div>` : ''}</div>
        <div class="card"><div class="card-h"><h3>Cuti</h3><span class="hint">sisa ${u.leave_quota - usedLeave(u.id, F.today().slice(0, 4))} dari ${u.leave_quota} hari</span><button class="btn sm primary" id="lvBtn" style="margin-left:auto">Ajukan cuti</button></div>
          <div class="list small">${mine.map((l) => `<div class="it"><div style="flex:1"><b>${esc(l.kind)}</b><div class="tiny muted">${F.tgl(l.start_date)} – ${F.tgl(l.end_date)} · ${workdays(l.start_date, l.end_date)} hari kerja</div></div>${tag(...LV[l.status])}</div>`).join('') || '<div class="muted">Belum ada.</div>'}</div></div>
        ${slips.length ? `<div class="card"><h3>Slip gaji</h3><div class="row" style="margin-top:8px">${slips.map((s) => `<button class="btn sm" data-slip="${s.id}">${F.bulanTahun(s.period)}</button>`).join('')}</div></div>` : ''}</div>
      <div class="card"><h3>Riwayat kehadiran</h3><div class="list small" style="margin-top:8px">${hist.map((a) => `<div class="it"><div style="width:110px">${F.tgl(a.date, 'dm')}</div><div style="flex:1" class="muted">${a.check_in || ''}${a.check_out ? ' – ' + a.check_out : ''}</div>${tag(...ATT[a.status] || [a.status])}</div>`).join('') || '<div class="muted">Belum ada.</div>'}</div></div></div>`;
    const mark = async (fields, label) => { await DB.write(label, () => { if (today) DB.update('attendance', today.id, fields); else DB.insert('attendance', Object.assign({ user_id: me.id, date: F.today() }, fields)); DB.log(label, 'attendance', null, me.short + ' ' + (fields.check_in || fields.check_out || fields.status)); }); toast(label, 'ok'); NK.app.refresh(); };
    const ci = $('#ciBtn'); if (ci) ci.onclick = () => { const t = nowHM(); mark({ check_in: t, status: t > lateAfter() ? 'terlambat' : 'hadir' }, 'absen masuk'); };
    const co = $('#coBtn'); if (co) co.onclick = () => mark({ check_out: nowHM() }, 'absen pulang');
    $$('[data-st]').forEach((x) => (x.onclick = () => { const note = prompt('Keterangan:', ''); if (note === null) return; mark({ status: x.dataset.st, note, check_in: x.dataset.st === 'dinas' ? nowHM() : null }, 'status kehadiran'); }));
    $('#lvBtn').onclick = () => leaveDrawer(null, false);
    $$('[data-slip]').forEach((x) => (x.onclick = () => NK.docs.show(slipDoc(Number(x.dataset.slip)))));
  }

  NK.app.register('karyawan', { label: 'Karyawan', icon: 'team', perm: 'karyawan', section: 'Tim', render,
    badge: () => DB.val("SELECT COUNT(*) FROM leaves WHERE status='diajukan'") || 0 });
  NK.app.register('saya', { label: 'Absen & Cuti Saya', icon: 'cal', perm: 'dashboard', section: 'Tim', render: saya,
    badge: () => (NK.session && NK.session.role !== 'notaris' && !DB.val('SELECT check_in FROM attendance WHERE user_id=? AND date=?', [NK.session.id, F.today()]) && new Date().getDay() % 6 ? 1 : 0) });
})();
