/* NotaKris v1.2 — office app quality-of-life layer:
   quick search (Ctrl/Cmd+K), mobile navigation drawer, backup reminder, idle auto-lock,
   page transitions. Loaded after all modules; hooks into NK.app via onShell/onRoute. */
(function () {
  const NK = window.NK;
  const { $, $$, esc, toast } = NK.ui;
  const F = NK.fmt;
  const DB = () => NK.db;

  // ---------------------------------------------------------------- mobile nav
  function bindMobileNav() {
    const btn = $('#tbMenu'); const app = $('.app'); const scrim = $('#navScrim');
    if (!btn || !app) return;
    const set = (open) => { app.classList.toggle('nav-open', open); btn.setAttribute('aria-expanded', String(open)); };
    btn.onclick = () => set(!app.classList.contains('nav-open'));
    if (scrim) scrim.onclick = () => set(false);
    $('#nav').addEventListener('click', (e) => { if (e.target.closest('a.nav')) set(false); });
  }

  // ---------------------------------------------------------------- quick search
  const MAX_PER_GROUP = 6;
  function like(q) { return '%' + q.replace(/[%_]/g, '') + '%'; }
  function searchAll(q) {
    const can = (p) => NK.auth.can(p);
    const out = [];
    const ql = q.trim().toLowerCase();
    // modules
    const mods = Object.values(NK.app.routes).filter((r) => (!r.perm || can(r.perm)) && (!ql || r.label.toLowerCase().includes(ql)));
    mods.slice(0, ql ? MAX_PER_GROUP : 20).forEach((r) => out.push({ group: 'Menu', title: r.label, sub: r.section || '', href: '#/' + r.id, icon: r.icon }));
    if (ql.length < 2) return out;
    const L = like(ql);
    const add = (group, ic, rows, map) => rows.forEach((r) => out.push(Object.assign({ group, icon: ic }, map(r))));
    try {
      if (can('klien')) add('Klien', 'klien', DB().all(`SELECT id,name,kind,nik,email,city FROM clients WHERE lower(name) LIKE ? OR nik LIKE ? OR lower(email) LIKE ? ORDER BY name LIMIT ${MAX_PER_GROUP}`, [L, L, L]),
        (r) => ({ title: r.name, sub: [r.kind === 'badan' ? 'Badan' : 'Perorangan', r.nik, r.email, r.city].filter(Boolean).join(' · '), href: '#/klien/' + r.id }));
      if (can('pekerjaan')) add('Pekerjaan', 'job', DB().all(`SELECT j.id,j.no,j.title,j.subtitle,j.stage,c.name client FROM jobs j LEFT JOIN clients c ON c.id=j.client_id WHERE lower(j.title) LIKE ? OR lower(j.subtitle) LIKE ? OR lower(j.no) LIKE ? OR lower(c.name) LIKE ? ORDER BY j.id DESC LIMIT ${MAX_PER_GROUP}`, [L, L, L, L]),
        (r) => ({ title: r.title + (r.subtitle ? ' — ' + r.subtitle : ''), sub: [r.no, NK.jobs.STAGE_LABEL[r.stage], r.client].filter(Boolean).join(' · '), href: '#/pekerjaan/' + r.id }));
      if (can('kepatuhan')) add('Badan usaha', 'pt', DB().all(`SELECT id,name,form,sk_no FROM companies WHERE lower(name) LIKE ? OR sk_no LIKE ? ORDER BY name LIMIT ${MAX_PER_GROUP}`, [L, L]),
        (r) => ({ title: r.name, sub: [r.form, r.sk_no].filter(Boolean).join(' · '), href: '#/kepatuhan/' + r.id }));
      if (can('penjualan')) {
        add('Invoice', 'bill', DB().all(`SELECT i.id,i.no,i.date,i.status,c.name client FROM invoices i LEFT JOIN clients c ON c.id=i.client_id WHERE lower(i.no) LIKE ? OR lower(c.name) LIKE ? ORDER BY i.date DESC LIMIT ${MAX_PER_GROUP}`, [L, L]),
          (r) => ({ title: r.no + ' — ' + (r.client || ''), sub: [F.tgl(r.date), r.status].filter(Boolean).join(' · '), href: '#/penjualan/invoice-' + r.id }));
        add('Penawaran', 'bill', DB().all(`SELECT q.id,q.no,q.title,q.status,c.name client FROM quotations q LEFT JOIN clients c ON c.id=q.client_id WHERE lower(q.no) LIKE ? OR lower(q.title) LIKE ? OR lower(c.name) LIKE ? ORDER BY q.id DESC LIMIT ${MAX_PER_GROUP}`, [L, L, L]),
          (r) => ({ title: (r.no || '') + ' — ' + (r.title || r.client || ''), sub: [r.client, r.status].filter(Boolean).join(' · '), href: '#/penjualan/penawaran-' + r.id }));
      }
      if (can('pembelian')) add('Purchase order', 'po', DB().all(`SELECT p.id,p.no,p.status,v.name vendor FROM purchase_orders p LEFT JOIN vendors v ON v.id=p.vendor_id WHERE lower(p.no) LIKE ? OR lower(v.name) LIKE ? ORDER BY p.id DESC LIMIT ${MAX_PER_GROUP}`, [L, L]),
        (r) => ({ title: r.no + ' — ' + (r.vendor || ''), sub: r.status || '', href: '#/pembelian/po-' + r.id }));
      if (can('repertorium')) add('Akta', 'deed', DB().all(`SELECT d.id,d.number,d.deed_date,d.nature,d.kind,c.name client FROM deeds d LEFT JOIN clients c ON c.id=d.client_id WHERE lower(d.nature) LIKE ? OR d.number LIKE ? OR lower(c.name) LIKE ? ORDER BY d.deed_date DESC LIMIT ${MAX_PER_GROUP}`, [L, L, L]),
        (r) => ({ title: (r.number ? 'No. ' + r.number + ' — ' : '') + (r.nature || r.kind), sub: [F.tgl(r.deed_date), r.client].filter(Boolean).join(' · '), href: '#/repertorium/rep' }));
    } catch (e) { console.error(e); }
    return out;
  }

  let palette = null;
  function openPalette() {
    if (!NK.session || palette) return;
    NK.ui.closePops();
    palette = document.createElement('div');
    palette.className = 'cmdk-wrap';
    palette.innerHTML = `<div class="cmdk" role="dialog" aria-label="Cari cepat"><div class="cmdk-in">${NK.app.icon('search')}<input id="cmdkQ" placeholder="Cari klien, NIK, pekerjaan, PT, invoice, menu…" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
      <div class="cmdk-list" id="cmdkList" role="listbox"></div>
      <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> pilih</span><span><kbd>Enter</kbd> buka</span><span><kbd>Esc</kbd> tutup</span></div></div>`;
    document.body.appendChild(palette);
    requestAnimationFrame(() => palette && palette.classList.add('show'));
    const inp = $('#cmdkQ'); const list = $('#cmdkList');
    let items = []; let sel = 0;
    const draw = () => {
      items = searchAll(inp.value);
      sel = Math.min(sel, Math.max(0, items.length - 1));
      let last = '';
      list.innerHTML = items.length ? items.map((it, i) => {
        const head = it.group !== last ? `<div class="cmdk-g">${esc(it.group)}</div>` : ''; last = it.group;
        return `${head}<button class="cmdk-it ${i === sel ? 'on' : ''}" data-i="${i}" role="option"><span class="cmdk-ic">${NK.app.icon(it.icon)}</span><span class="cmdk-t"><b>${esc(it.title)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></button>`;
      }).join('') : `<div class="cmdk-empty">Tidak ada hasil untuk “${esc(inp.value)}”.</div>`;
    };
    const go = (i) => { const it = items[i]; if (!it) return; closePalette(); NK.ui.drawer.close(); if (location.hash === it.href) NK.app.refresh(); else location.hash = it.href; };
    const mark = () => { $$('.cmdk-it', list).forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === sel)); const on = $('.cmdk-it.on', list); if (on) on.scrollIntoView({ block: 'nearest' }); };
    inp.oninput = () => { sel = 0; draw(); };
    inp.onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); go(sel); }
    };
    list.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) go(Number(b.dataset.i)); };
    list.onmousemove = (e) => { const b = e.target.closest('[data-i]'); if (b && Number(b.dataset.i) !== sel) { sel = Number(b.dataset.i); mark(); } };
    palette.onclick = (e) => { if (e.target === palette) closePalette(); };
    draw(); inp.focus();
  }
  function closePalette() { if (!palette) return; const p = palette; palette = null; p.classList.remove('show'); setTimeout(() => p.remove(), 150); }
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { if (!NK.session || !$('#content')) return; e.preventDefault(); palette ? closePalette() : openPalette(); return; }
    if (e.key === 'Escape' && palette) { e.stopImmediatePropagation(); closePalette(); return; }
    if (e.key === '/' && !palette && $('#content') && !e.target.closest('input,textarea,select,[contenteditable]') && !$('.modal.open') && !NK.ui.drawer.isOpen()) { e.preventDefault(); openPalette(); }
  }, true);

  // ---------------------------------------------------------------- backup reminder
  const BACKUP_DAYS = 7;
  function backupDue() {
    if (!NK.auth.can('database')) return false;
    if (DB().setting('mode', '') === 'demo') return false;
    const last = DB().setting('last_backup_at', '') || DB().setting('created_at', '');
    if (!last) return false;
    const snooze = localStorage.getItem('nk-backup-snooze');
    if (snooze && snooze >= F.today()) return false;
    return F.daysBetween(last.slice(0, 10), F.today()) >= BACKUP_DAYS;
  }
  async function downloadBackup() {
    const name = 'notakris_' + (DB().setting('mode', '') === 'demo' ? 'demo_' : '') + F.today() + '.sqlite';
    NK.exp.saveBlob(new Blob([DB().exportBytes()], { type: 'application/x-sqlite3' }), name);
    await markBackup();
    toast('Cadangan diunduh: ' + name, 'ok');
  }
  async function markBackup() { await DB().write('cadangan database diunduh', () => DB().setSetting('last_backup_at', F.nowStamp())); }
  function backupBanner() {
    const el = $('#content'); if (!el || !backupDue() || $('.backup-banner')) return;
    const last = DB().setting('last_backup_at', '');
    const b = document.createElement('div'); b.className = 'backup-banner';
    b.innerHTML = `<span>💾 ${last ? `Cadangan terakhir <b>${F.daysBetween(last.slice(0, 10), F.today())} hari lalu</b>.` : '<b>Belum pernah ada cadangan.</b>'} Data hanya tersimpan di browser ini — unduh cadangan .sqlite agar aman.</span>
      <span class="spacer"></span><button class="btn sm primary" data-bk="dl">Unduh sekarang</button><button class="btn sm ghost" data-bk="later">Nanti</button>`;
    b.onclick = async (e) => {
      const k = e.target.closest('[data-bk]'); if (!k) return;
      if (k.dataset.bk === 'dl') await downloadBackup();
      else localStorage.setItem('nk-backup-snooze', F.addDays(F.today(), 1));
      b.remove();
    };
    el.prepend(b);
  }

  // ---------------------------------------------------------------- idle auto-lock
  const IDLE_OPTIONS = [[0, 'Mati'], [5, '5 menit'], [15, '15 menit'], [30, '30 menit'], [60, '1 jam']];
  const idleMinutes = () => Number(DB().setting('idle_lock_min', '15'));
  let lastActive = Date.now();
  ['mousemove', 'keydown', 'mousedown', 'touchstart', 'wheel'].forEach((ev) => document.addEventListener(ev, () => (lastActive = Date.now()), { passive: true }));
  function lock(reason) {
    if (!NK.session) return;
    closePalette(); NK.ui.drawer.close(); NK.ui.closePops();
    sessionStorage.setItem('nk-last-user', String(NK.session.id));
    NK.auth.logout(); NK.app.route();
    toast(reason || 'Layar dikunci. Masukkan PIN untuk melanjutkan.');
  }
  setInterval(() => {
    if (!NK.session || !$('#content') || NK.db.state !== 'ready') return;
    const m = idleMinutes(); if (!m) return;
    if (Date.now() - lastActive < m * 60000) return;
    // never throw away unsaved typing: wait until the form is saved or closed
    if ((NK.ui.drawer.isOpen() && NK.ui.drawer.dirty) || NK.app.pageDirty) return;
    lock(`Layar dikunci otomatis setelah ${m} menit tidak aktif.`);
  }, 20000);

  // Security & backup card shown in Pengaturan -> Database (rendered by pengaturan.js).
  function securityCardHTML() {
    const last = DB().setting('last_backup_at', '');
    const can = NK.auth.can('pengaturan');
    return `<div class="card" id="idleCard" style="margin-top:16px"><div class="card-h"><h3>Keamanan & cadangan</h3></div>
      <div class="kv" style="margin-top:6px"><span>Kunci otomatis</span><span><select class="input" id="idleSel" style="width:auto" ${can ? '' : 'disabled'}>${IDLE_OPTIONS.map(([v, l]) => `<option value="${v}" ${v === idleMinutes() ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="small muted" style="margin-top:4px">Kembali ke layar PIN bila tidak ada aktivitas. Formulir yang belum disimpan tidak akan dibuang.</div></span>
      <span>Cadangan terakhir</span><span>${last ? esc(new Date(last.replace(' ', 'T')).toLocaleString('id-ID')) : 'belum pernah'} <span class="small muted">· pengingat muncul bila lebih dari ${BACKUP_DAYS} hari</span></span></div></div>`;
  }
  function bindSecurityCard() {
    const sel = $('#idleSel'); if (!sel) return;
    sel.onchange = async (e) => { await DB().write('pengaturan kunci otomatis', () => DB().setSetting('idle_lock_min', e.target.value)); toast('Kunci otomatis: ' + IDLE_OPTIONS.find(([v]) => String(v) === e.target.value)[1], 'ok'); };
  }

  // ---------------------------------------------------------------- hooks
  NK.extras = {
    lock: () => lock(),
    openPalette, markBackup, securityCardHTML, bindSecurityCard,
    onShell() {
      bindMobileNav();
      const s = $('#tbSearch'); if (s) s.onclick = openPalette;
    },
    onRoute(id) {
      const c = $('#content');
      if (c && !NK.app.quiet) { c.classList.remove('page-in'); void c.offsetWidth; c.classList.add('page-in'); window.scrollTo(0, 0); }
      backupBanner();
    }
  };
})();
