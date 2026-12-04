/* NotaKris — Pesan Portal: real-time chat with clients (portal side arrives in Phase 6). */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, $ } = NK.ui; const DB = NK.db;
  const drafts = {}; let q = '';
  const QUICK = ['Terima kasih, dokumen sudah kami terima.', 'Mohon unggah dokumen yang masih kurang melalui menu Dokumen di portal.', 'Jadwal penandatanganan dapat dipilih melalui menu Janji temu.', 'Akta sedang kami proses, estimasi selesai minggu ini.'];

  function render(el, param) {
    const cid = Number(param) || null;
    const convs = DB.all(`SELECT c.id, c.name, c.kind, MAX(m.created_at) last, SUM(m.sender='klien' AND m.read_at IS NULL) unread,
        (SELECT body FROM messages x WHERE x.client_id=c.id ORDER BY x.id DESC LIMIT 1) preview
      FROM clients c JOIN messages m ON m.client_id=c.id GROUP BY c.id ORDER BY last DESC`);
    if (cid && !convs.find((c) => c.id === cid)) { const c = DB.get('SELECT id,name,kind FROM clients WHERE id=?', [cid]); if (c) convs.unshift(Object.assign(c, { unread: 0, preview: '(belum ada pesan)' })); }
    const cur = cid ? DB.get('SELECT * FROM clients WHERE id=?', [cid]) : null;
    el.innerHTML = NK.app.pageHead('Pesan Portal', 'Percakapan dengan klien lewat Portal Klien — pesan muncul langsung di kedua sisi.') +
      `<div class="chatbox"><div class="cl"><div style="padding:10px"><input class="input" id="cq" placeholder="Cari / mulai percakapan…" value="${esc(q)}"></div><div id="cList"></div></div>
       <div class="chat">${cur ? `<div class="chead">${NK.ui.avatar(cur.name, cur.kind === 'badan' ? '#2f5fa8' : '#744C68')}<div><b>${esc(cur.name)}</b><div class="tiny muted">${esc(cur.email || 'tanpa email')} · ${cur.portal_enabled ? 'portal aktif' : 'portal nonaktif'}</div></div><a class="btn sm" style="margin-left:auto" href="#/klien/${cur.id}">Data klien</a></div>
         <div class="msgs" id="msgs"></div>
         <div class="quick">${QUICK.map((t, i) => `<button class="chip" data-qr="${i}">${esc(t.slice(0, 38))}…</button>`).join('')}</div>
         <div class="comp"><textarea class="input" id="mIn" rows="1" placeholder="Tulis pesan untuk ${esc(cur.name)}… (Enter untuk kirim)">${esc(drafts[cur.id] || '')}</textarea><button class="btn primary" id="mSend">Kirim</button></div>`
        : NK.ui.empty('Pilih percakapan', 'Pilih klien di kiri, atau cari nama klien untuk memulai percakapan baru.')}</div></div>`;
    const list = () => {
      const qq = q.trim().toLowerCase();
      let rows = convs;
      if (qq) { const ids = new Set(convs.map((c) => c.id)); rows = convs.filter((c) => c.name.toLowerCase().includes(qq)).concat(DB.all("SELECT id,name,kind FROM clients WHERE lower(name) LIKE ? AND portal_enabled=1 ORDER BY name LIMIT 8", ['%' + qq + '%']).filter((c) => !ids.has(c.id)).map((c) => Object.assign(c, { preview: 'Mulai percakapan', unread: 0 }))); }
      $('#cList').innerHTML = rows.map((c) => `<a class="cv ${c.id === cid ? 'on' : ''}" href="#/pesan/${c.id}">${NK.ui.avatar(c.name, c.kind === 'badan' ? '#2f5fa8' : '#744C68')}<div style="min-width:0;flex:1"><b style="font-size:13px">${esc(c.name)}</b><div class="pv">${esc(c.preview || '')}</div></div>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</a>`).join('') || '<div class="small muted" style="padding:12px">Belum ada percakapan.</div>';
    };
    list();
    $('#cq').oninput = (e) => { q = e.target.value; list(); };
    if (!cur) return;
    const msgs = DB.all('SELECT m.*, u.short FROM messages m LEFT JOIN users u ON u.id=m.user_id WHERE m.client_id=? ORDER BY m.id', [cid]);
    let lastDay = '';
    $('#msgs').innerHTML = msgs.map((m) => { const day = m.created_at.slice(0, 10); const sep = day !== lastDay ? `<div class="daysep">${F.tgl(day, 'day')}</div>` : ''; lastDay = day;
      return sep + `<div class="bub ${m.sender === 'klien' ? 'in' : 'out'}">${m.sender === 'kantor' ? `<div class="who">${esc(m.short || 'Kantor')}</div>` : ''}${esc(m.body)}<div class="tm">${esc(m.created_at.slice(11, 16))}${m.sender === 'kantor' ? (m.read_at ? ' ✓✓' : ' ✓') : ''}</div></div>`; }).join('') || '<div class="small muted" style="text-align:center;margin-top:30px">Belum ada pesan. Kirim pesan pertama.</div>';
    $('#msgs').scrollTop = 1e6;
    if (msgs.some((m) => m.sender === 'klien' && !m.read_at)) DB.write('pesan dibaca', () => DB.run("UPDATE messages SET read_at=? WHERE client_id=? AND sender='klien' AND read_at IS NULL", [F.nowStamp(), cid])).then(() => NK.app.refreshChrome());
    const inp = $('#mIn');
    inp.oninput = () => (drafts[cid] = inp.value);
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
    inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
    $('#mSend').onclick = send;
    el.querySelectorAll('[data-qr]').forEach((b) => (b.onclick = () => { inp.value = QUICK[Number(b.dataset.qr)]; drafts[cid] = inp.value; inp.focus(); }));
    async function send() {
      const body = inp.value.trim(); if (!body) return;
      drafts[cid] = '';
      await DB.write('pesan ke ' + cur.name, () => {
        DB.insert('messages', { client_id: cid, sender: 'kantor', user_id: NK.session.id, body, created_at: F.nowStamp() });
        DB.notify('klien', 'Pesan baru dari kantor', body.slice(0, 80), { client_id: cid });
      });
      NK.app.refresh();
    }
  }

  NK.app.register('pesan', { label: 'Pesan Portal', icon: 'msg', perm: 'pesan', section: 'Kantor', render,
    badge: () => DB.val("SELECT COUNT(*) FROM messages WHERE sender='klien' AND read_at IS NULL") || 0 });
})();
