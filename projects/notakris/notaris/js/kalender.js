/* NotaKris — Kalender & Ruangan: week view, room/staff/leave clash checks, reminders (to Outbox + portal). */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast, $, $$ } = NK.ui; const DB = NK.db;
  const H = 52; // px per hour
  let weekStart = null; const hiddenRooms = new Set(); let fUser = '';

  const monday = (d) => { const x = F.parse(d); return F.addDays(F.iso(x), -((x.getDay() + 6) % 7)); };
  const hn = (t) => { const [h, m] = String(t).split(':').map(Number); return h + (m || 0) / 60; };
  const nh = (n) => F.pad(Math.floor(n)) + ':' + F.pad(Math.round((n % 1) * 60));
  function hours() {
    const a = Math.floor(hn(DB.setting('jam_buka', '08:00'))), b = Math.ceil(hn(DB.setting('jam_tutup', '16:00')));
    return [Math.min(a, 8), Math.max(b + 1, 17)];
  }

  /* Returns {block:[...], warn:[...]} for appointment a (id may be undefined for a new one). */
  function conflicts(a) {
    const out = { block: [], warn: [] };
    if (hn(a.end) <= hn(a.start)) out.block.push('Jam selesai harus setelah jam mulai');
    const same = DB.all(`SELECT a.*, r.name room, r.kind rkind, u.short FROM appointments a LEFT JOIN rooms r ON r.id=a.room_id LEFT JOIN users u ON u.id=a.user_id
      WHERE a.date=? AND a.status<>'batal' AND a.id<>?`, [a.date, a.id || 0]).filter((x) => hn(x.start) < hn(a.end) && hn(a.start) < hn(x.end));
    const room = DB.get('SELECT * FROM rooms WHERE id=?', [a.room_id]);
    if (room && room.kind !== 'luar') same.filter((x) => x.room_id === Number(a.room_id)).forEach((x) => out.block.push(`${room.name} sudah dipakai ${x.start}–${x.end}: ${x.title}`));
    same.filter((x) => x.user_id && x.user_id === Number(a.user_id)).forEach((x) => out.block.push(`${x.short} sudah ada jadwal ${x.start}–${x.end}: ${x.title}`));
    const lv = DB.get('SELECT * FROM leaves WHERE user_id=? AND start_date<=? AND end_date>=? AND status IN (\'disetujui\',\'diajukan\')', [a.user_id, a.date, a.date]);
    if (lv) (lv.status === 'disetujui' ? out.block : out.warn).push(`PIC ${lv.status === 'disetujui' ? 'sedang cuti' : 'mengajukan cuti'} pada tanggal ini`);
    if (hn(a.start) < hn(DB.setting('jam_buka', '08:00')) || hn(a.end) > hn(DB.setting('jam_tutup', '16:00'))) out.warn.push('Di luar jam kantor');
    if (F.parse(a.date).getDay() === 0) out.warn.push('Hari Minggu');
    return out;
  }
  NK.calConflicts = conflicts;

  function render(el) {
    weekStart = weekStart || monday(F.today());
    const days = [0, 1, 2, 3, 4, 5].map((i) => F.addDays(weekStart, i));
    const rooms = DB.all('SELECT * FROM rooms WHERE active=1 ORDER BY id');
    const users = DB.all('SELECT id,short FROM users WHERE active=1 ORDER BY short');
    const [h0, h1] = hours();
    const ev = DB.all(`SELECT a.*, r.name room, r.color, r.kind rkind, u.short pic, c.name client FROM appointments a LEFT JOIN rooms r ON r.id=a.room_id
      LEFT JOIN users u ON u.id=a.user_id LEFT JOIN clients c ON c.id=a.client_id WHERE a.date BETWEEN ? AND ? AND a.status<>'batal' ORDER BY a.start`, [days[0], days[5]])
      .filter((e) => !hiddenRooms.has(e.room_id) && (!fUser || String(e.user_id) === fUser));
    const leaves = DB.all("SELECT l.*, u.short FROM leaves l JOIN users u ON u.id=l.user_id WHERE l.status IN ('disetujui','diajukan') AND l.end_date>=? AND l.start_date<=?", [days[0], days[5]]);
    const fromPortal = DB.val("SELECT COUNT(*) FROM appointments WHERE source='portal' AND date>=?", [F.today()]);
    el.innerHTML = NK.app.pageHead('Kalender & Ruangan', `${F.tgl(days[0], 'dm')} – ${F.tgl(days[5])}${fromPortal ? ' · ' + fromPortal + ' janji dari portal klien' : ''}`,
      `<button class="btn" id="wPrev">‹</button><button class="btn" id="wToday">Minggu ini</button><button class="btn" id="wNext">›</button><button class="btn primary" id="evNew">+ Jadwal</button>`) +
      `<div class="toolbar row" style="margin-bottom:12px">${rooms.map((r) => `<button class="chip ${hiddenRooms.has(r.id) ? '' : 'on'}" data-room="${r.id}"><span class="dot" style="color:${r.color}"></span> ${esc(r.name)}</button>`).join('')}
        <select class="input" id="fUser" style="width:auto"><option value="">PIC: semua</option>${users.map((u) => `<option value="${u.id}" ${String(u.id) === fUser ? 'selected' : ''}>${esc(u.short)}</option>`).join('')}</select>
        <span class="spacer"></span><span class="small muted">Klik area kosong untuk membuat jadwal</span></div>
      <div class="cal" style="grid-template-columns:56px repeat(6,minmax(120px,1fr))">
        <div class="hd"></div>${days.map((d) => { const lv = leaves.filter((l) => l.start_date <= d && l.end_date >= d); return `<div class="hd ${d === F.today() ? 'today' : ''}">${F.HARI[F.parse(d).getDay()].slice(0, 3)}<small>${F.tgl(d, 'dm')}</small>${lv.map((l) => `<div>${tag(l.short + (l.status === 'diajukan' ? ' (ajuan cuti)' : ' cuti'), 'a')}</div>`).join('')}</div>`; }).join('')}
        <div class="tm" style="height:${(h1 - h0) * H}px">${Array.from({ length: h1 - h0 + 1 }, (_, i) => `<span style="top:${i * H}px">${F.pad(h0 + i)}.00</span>`).join('')}</div>
        ${days.map((d) => {
          const de = ev.filter((e) => e.date === d); const lanes = [];
          de.forEach((e) => { let l = lanes.findIndex((end) => end <= hn(e.start)); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = hn(e.end); e.lane = l; });
          const n = Math.max(1, lanes.length); const now = new Date(); const nowH = now.getHours() + now.getMinutes() / 60;
          return `<div class="day ${d === F.today() ? 'today' : ''}" data-day="${d}" style="height:${(h1 - h0) * H}px;background-size:100% ${H}px">
            ${d === F.today() && nowH > h0 && nowH < h1 ? `<div class="nowline" style="top:${(nowH - h0) * H}px"></div>` : ''}
            ${de.map((e) => `<div class="ev" data-ev="${e.id}" style="top:${(hn(e.start) - h0) * H + 1}px;height:${Math.max(18, (hn(e.end) - hn(e.start)) * H - 3)}px;left:calc(${(e.lane / n) * 100}% + 2px);width:calc(${100 / n}% - 4px);background:${e.color || '#888'}1f;border-color:${e.color || '#888'};color:#2a2230">
              ${e.source === 'portal' ? '<span class="pt">PORTAL</span>' : ''}<b>${esc(e.start)}</b> ${esc(e.title)}<div>${esc(e.client || '')}${e.pic ? ' · ' + esc(e.pic) : ''} · ${esc(e.room || '')}</div></div>`).join('')}</div>`;
        }).join('')}
      </div>
      <div class="legend small muted" style="margin-top:8px">Pengingat dikirim lewat email (Outbox) dan notifikasi Portal Klien.</div>`;
    $('#wPrev').onclick = () => { weekStart = F.addDays(weekStart, -7); NK.app.refresh(); };
    $('#wNext').onclick = () => { weekStart = F.addDays(weekStart, 7); NK.app.refresh(); };
    $('#wToday').onclick = () => { weekStart = monday(F.today()); NK.app.refresh(); };
    $('#evNew').onclick = () => evDrawer(null, { date: F.today() < days[0] || F.today() > days[5] ? days[0] : F.today() });
    $$('[data-room]').forEach((b) => (b.onclick = () => { const id = Number(b.dataset.room); hiddenRooms.has(id) ? hiddenRooms.delete(id) : hiddenRooms.add(id); NK.app.refresh(); }));
    $('#fUser').onchange = (e) => { fUser = e.target.value; NK.app.refresh(); };
    $$('.day').forEach((col) => (col.onclick = (e) => {
      const evEl = e.target.closest('[data-ev]');
      if (evEl) return evDrawer(DB.get('SELECT * FROM appointments WHERE id=?', [Number(evEl.dataset.ev)]));
      const y = e.clientY - col.getBoundingClientRect().top; const t = h0 + Math.floor((y / H) * 2) / 2;
      evDrawer(null, { date: col.dataset.day, start: nh(t), end: nh(t + 1) });
    }));
  }

  function evDrawer(a, preset) {
    const isNew = !a;
    a = a || Object.assign({ start: '10:00', end: '11:00', status: 'terjadwal', user_id: NK.session.id, room_id: DB.val("SELECT id FROM rooms WHERE active=1 AND kind='ruang' ORDER BY id") }, preset);
    const fields = [
      { name: 'title', label: 'Kegiatan', required: true, full: true, placeholder: 'mis. TTD Akta RUPS Tahunan' },
      { name: 'date', label: 'Tanggal', type: 'date', required: true }, { name: 'room_id', label: 'Ruangan', type: 'select', options: DB.all('SELECT id,name FROM rooms WHERE active=1').map((r) => [r.id, r.name]) },
      { name: 'start', label: 'Mulai', type: 'time', required: true }, { name: 'end', label: 'Selesai', type: 'time', required: true },
      { name: 'user_id', label: 'PIC', type: 'select', options: DB.all('SELECT id,short FROM users WHERE active=1 ORDER BY short').map((u) => [u.id, u.short]) },
      { name: 'client_id', label: 'Klien', type: 'select', placeholder: '— tanpa klien —', options: DB.all('SELECT id,name FROM clients ORDER BY name').map((c) => [c.id, c.name]) },
      { name: 'job_id', label: 'Pekerjaan terkait', type: 'select', placeholder: '—', options: DB.all("SELECT id,title,subtitle FROM jobs WHERE stage NOT IN ('selesai','batal') ORDER BY title").map((j) => [j.id, j.title + (j.subtitle ? ' — ' + j.subtitle : '')]) },
      { name: 'status', label: 'Status', type: 'select', options: [['terjadwal', 'Terjadwal'], ['selesai', 'Selesai'], ['batal', 'Batal']] },
      { name: 'notes', label: 'Catatan', type: 'textarea', full: true, rows: 2 }
    ];
    NK.ui.drawer.open({ title: isNew ? 'Jadwal baru' : a.title, headExtra: a.source === 'portal' ? tag('dibuat klien lewat portal', 'p') : '',
      body: `<div id="ef">${NK.ui.formHTML(fields, a)}</div><div id="eMsg" style="margin-top:12px"></div>`,
      footer: `${!isNew ? '<button class="btn" id="eRem">Kirim pengingat</button>' : ''}${!isNew && NK.auth.can('hapus') ? '<button class="btn" id="eDel">Hapus</button>' : ''}<span class="spacer"></span><button class="btn primary" id="eSave">Cek bentrok & simpan</button>`,
      onMount(b, d) {
        let force = false;
        const check = () => { const v = NK.ui.readForm(b, fields); const c = conflicts(Object.assign({ id: a.id }, v)); const m = b.querySelector('#eMsg');
          m.innerHTML = c.block.length ? `<div class="notice err"><b>Bentrok:</b><br>• ${c.block.map(esc).join('<br>• ')}</div>` : c.warn.length ? `<div class="notice warn">• ${c.warn.map(esc).join('<br>• ')}</div>` : '<div class="notice ok">Tidak ada bentrok.</div>';
          return c; };
        b.querySelector('#ef').addEventListener('change', () => { force = false; check(); });
        check();
        d.querySelector('#eSave').onclick = async () => {
          const v = NK.ui.validate(b.querySelector('#ef'), fields); if (!v) return;
          const c = check(); if (c.block.length) return;
          if (c.warn.length && !force) { force = true; d.querySelector('#eSave').textContent = 'Simpan walau ada peringatan'; return; }
          ['room_id', 'user_id', 'client_id', 'job_id'].forEach((k) => (v[k] = v[k] ? Number(v[k]) : null));
          await DB.write(isNew ? 'jadwal baru: ' + v.title : 'jadwal diperbarui', () => {
            let id = a.id;
            if (isNew) { id = DB.insert('appointments', Object.assign(v, { source: 'kantor', created_at: F.nowStamp() })); }
            else DB.update('appointments', id, v);
            if (v.client_id && (isNew || a.date !== v.date || a.start !== v.start)) DB.notify('klien', (isNew ? 'Jadwal baru: ' : 'Jadwal diubah: ') + v.title, F.tgl(v.date, 'day') + ' pukul ' + v.start, { client_id: v.client_id });
            DB.log(isNew ? 'membuat jadwal' : 'mengubah jadwal', 'appointments', id, `${v.title} · ${v.date} ${v.start}`);
          });
          NK.ui.drawer.close(); toast('Jadwal disimpan', 'ok'); weekStart = monday(v.date); NK.app.refresh();
        };
        const rem = d.querySelector('#eRem');
        if (rem) rem.onclick = async () => {
          const c = a.client_id && DB.get('SELECT * FROM clients WHERE id=?', [a.client_id]);
          if (!c) return toast('Jadwal ini tidak terkait klien', 'err');
          const room = DB.val('SELECT name FROM rooms WHERE id=?', [a.room_id]); const off = DB.get('SELECT * FROM office WHERE id=1');
          await DB.write('pengingat jadwal dikirim', () => {
            if (c.email) DB.email(c.email, c.name, 'Pengingat: ' + a.title + ' — ' + F.tgl(a.date, 'day'), `Yth. ${c.name},\n\nMengingatkan jadwal ${a.title} pada ${F.tgl(a.date, 'day')} pukul ${a.start}–${a.end} di ${room}, ${off.address || ''} ${off.city || ''}.\nMohon membawa KTP asli dan dokumen yang diperlukan.\n\nSalam,\n${off.name}`, 'pengingat', c.id);
            DB.notify('klien', 'Pengingat jadwal: ' + a.title, F.tgl(a.date, 'day') + ' pukul ' + a.start + ' · ' + room, { client_id: c.id });
            DB.log('mengirim pengingat jadwal', 'appointments', a.id, c.name);
          });
          toast(c.email ? 'Pengingat masuk Outbox & portal klien' : 'Pengingat dikirim ke portal (klien tanpa email)', 'ok'); NK.app.refreshChrome();
        };
        const del = d.querySelector('#eDel');
        if (del) del.onclick = async () => {
          if (!(await NK.ui.confirm('Hapus jadwal?', esc(a.title), { danger: true, ok: 'Hapus' }))) return;
          await DB.write('jadwal dihapus', () => { DB.run('DELETE FROM appointments WHERE id=?', [a.id]); DB.log('menghapus jadwal', 'appointments', a.id, a.title); });
          NK.ui.drawer.close(); NK.app.refresh();
        };
      } });
  }
  NK.evDrawer = evDrawer;

  NK.app.register('kalender', { label: 'Kalender & Ruangan', icon: 'cal', perm: 'kalender', section: 'Kantor', render,
    badge: () => DB.val("SELECT COUNT(*) FROM appointments WHERE source='portal' AND status='terjadwal' AND date>=? AND created_at>=?", [F.today(), F.addDays(F.today(), -2)]) || 0 });
})();
