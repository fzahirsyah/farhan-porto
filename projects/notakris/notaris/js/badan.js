/* NotaKris — "Buat Badan Usaha" wizard: PT, PT Perorangan, CV, Firma. Collects name, domicile, activities, founders /
   partners and capital, checks the basic legal rules, then creates the company client, register entry, beneficial
   owners, the job (from the matching service), a draft quotation (incl. partner add-ons), and opens Studio Akta. */
(function () {
  const NK = window.NK; const F = NK.fmt; const { esc, tag, toast } = NK.ui; const DB = NK.db;
  const FORMS = {
    'PT': { svc: 'PT-DIRI', prefix: 'PT', desc: 'Badan hukum, minimal 2 pendiri, modal terbagi atas saham. Akta notaris + pengesahan Kemenkum (SABH).', rules: 'Minimal 2 pemegang saham · modal ditempatkan & disetor ≥ 25% modal dasar · ada direktur & komisaris · nama minimal 3 kata.' },
    'PT Perorangan': { svc: 'PT-PRG', prefix: 'PT', desc: 'Badan hukum untuk Usaha Mikro & Kecil, satu pendiri WNI. Tanpa akta notaris — pernyataan pendirian elektronik di SABH.', rules: 'Satu pendiri WNI ≥ 17 tahun · modal usaha dalam batas UMK (≤ Rp 5 M di luar tanah & bangunan) · lapor keuangan tahunan ≤ 6 bulan setelah tahun buku.' },
    'CV': { svc: 'CV', prefix: 'CV', desc: 'Persekutuan komanditer: sekutu aktif (mengurus, tanggung jawab penuh) dan sekutu komanditer (pemodal). Akta notaris + daftar SABU.', rules: 'Minimal 1 sekutu aktif & 1 sekutu komanditer · daftar SABU ≤ 60 hari sejak akta (Permenkum 25/2025).' },
    'Firma': { svc: 'FIRMA', prefix: 'Firma', desc: 'Persekutuan dengan nama bersama; semua sekutu aktif dan bertanggung jawab tanggung renteng. Akta notaris + daftar SABU.', rules: 'Minimal 2 sekutu · daftar SABU ≤ 60 hari sejak akta (Permenkum 25/2025).' }
  };
  const STEPS = ['Bentuk', 'Nama & tempat', 'Pendiri / sekutu', 'Modal', 'Ringkasan'];

  function wizard(preset) {
    const o = DB.get('SELECT * FROM office WHERE id=1') || {};
    const w = Object.assign({ step: 0, form: 'PT', name: '', kedudukan: o.city ? 'Kota ' + o.city : '', address: '', kbli: '', kegiatan: '', anggota: [], modal_dasar: 1000000000, nominal: 1000000, modal_disetor: 0, kategori: 'Usaha Mikro', komisaris: '', partners: [], quote: true }, preset || {});
    const people = DB.all("SELECT id, name, nik, nationality, birth_date, email FROM clients WHERE kind='perorangan' ORDER BY name");
    const partners = DB.all('SELECT p.*, v.name vendor FROM partner_services p LEFT JOIN vendors v ON v.id=p.vendor_id WHERE p.active=1 ORDER BY p.name');
    NK.ui.drawer.open({ title: 'Buat badan usaha', wide: true, body: '<div id="wz"></div>', footer: '<button class="btn" id="wBack">Kembali</button><span class="spacer"></span><span class="small muted" id="wStep"></span><button class="btn primary" id="wNext">Lanjut</button>',
      onMount(b, d) {
        const box = b.querySelector('#wz');
        const fullName = () => { const p = FORMS[w.form].prefix; const n = w.name.trim(); return new RegExp('^' + p + '\\b', 'i').test(n) ? n : p + ' ' + n; };
        const shares = () => w.anggota.reduce((s, a) => s + (Number(a.lembar) || 0), 0);
        const inbreng = () => w.anggota.reduce((s, a) => s + (Number(a.inbreng) || 0), 0);
        function problems() {
          const p = [];
          if (w.step >= 1 && !w.name.trim()) p.push('Isi nama badan usaha');
          if (w.step >= 1 && w.form === 'PT' && fullName().replace(/^PT\s+/i, '').split(/\s+/).filter(Boolean).length < 3) p.push('Nama PT minimal 3 kata (di luar “PT”)');
          if (w.step >= 2) {
            if (w.anggota.some((a) => !a.nama)) p.push('Lengkapi nama setiap pendiri/sekutu');
            if (w.form === 'PT' && w.anggota.length < 2) p.push('PT minimal 2 pemegang saham');
            if (w.form === 'PT' && !w.anggota.some((a) => a.direktur)) p.push('Tentukan minimal satu direktur');
            if (w.form === 'PT Perorangan' && w.anggota.length !== 1) p.push('PT Perorangan hanya satu pendiri');
            if (w.form === 'PT Perorangan' && w.anggota[0] && w.anggota[0].client_id) { const c = people.find((x) => x.id === w.anggota[0].client_id); if (c && c.nationality && c.nationality !== 'WNI') p.push('Pendiri PT Perorangan harus WNI'); if (c && c.birth_date && F.daysBetween(c.birth_date, F.today()) < 17 * 365.25) p.push('Pendiri minimal 17 tahun'); }
            if (w.form === 'CV' && (!w.anggota.some((a) => a.peran === 'aktif') || !w.anggota.some((a) => a.peran === 'komanditer'))) p.push('CV butuh minimal 1 sekutu aktif dan 1 sekutu komanditer');
            if (w.form === 'Firma' && w.anggota.length < 2) p.push('Firma minimal 2 sekutu');
          }
          if (w.step >= 3) {
            if (w.form === 'PT') { const tem = shares() * w.nominal; if (!w.modal_dasar) p.push('Isi modal dasar'); else if (tem < 0.25 * w.modal_dasar) p.push(`Modal ditempatkan ${F.rp(tem)} kurang dari 25% modal dasar`); if (tem > w.modal_dasar) p.push('Modal ditempatkan melebihi modal dasar'); }
            if (w.form === 'PT Perorangan') { if (!w.modal_dasar) p.push('Isi modal dasar'); if (w.modal_dasar > 5e9) p.push('Modal melebihi batas Usaha Kecil (Rp 5 M)'); if (w.modal_disetor < 0.25 * w.modal_dasar || w.modal_disetor > w.modal_dasar) p.push('Modal disetor harus 25%–100% modal dasar'); }
            if ((w.form === 'CV' || w.form === 'Firma') && !inbreng()) p.push('Isi pemasukan (inbreng) sekutu');
          }
          return p;
        }
        const memberRow = (a, i) => {
          const pick = `<select class="input" data-m="client" data-i="${i}"><option value="">— manual —</option>${people.map((c) => `<option value="${c.id}" ${c.id === a.client_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
          const nm = `<input class="input" data-m="nama" data-i="${i}" value="${esc(a.nama || '')}" placeholder="Nama lengkap">`;
          if (w.form === 'PT') return `<tr><td>${pick}${nm}</td><td><input class="input" type="number" data-m="lembar" data-i="${i}" value="${a.lembar || ''}" style="width:100px"></td><td style="text-align:center"><input type="checkbox" data-m="direktur" data-i="${i}" ${a.direktur ? 'checked' : ''}></td><td style="text-align:center"><input type="checkbox" data-m="komisaris" data-i="${i}" ${a.komisaris ? 'checked' : ''}></td><td><button class="del" data-del="${i}">✕</button></td></tr>`;
          if (w.form === 'PT Perorangan') return `<tr><td>${pick}${nm}</td><td><input class="input" data-m="nik" data-i="${i}" value="${esc(a.nik || '')}" placeholder="16 digit"></td><td><button class="del" data-del="${i}">✕</button></td></tr>`;
          return `<tr><td>${pick}${nm}</td>${w.form === 'CV' ? `<td><select class="input" data-m="peran" data-i="${i}"><option value="aktif" ${a.peran === 'aktif' ? 'selected' : ''}>aktif (komplementer)</option><option value="komanditer" ${a.peran === 'komanditer' ? 'selected' : ''}>komanditer (pasif)</option></select></td>` : `<td><input class="input" data-m="jabatan" data-i="${i}" value="${esc(a.jabatan || 'sekutu')}"></td>`}<td><input class="input" data-m="inbreng" data-i="${i}" data-money value="${F.num(a.inbreng || 0)}" style="width:140px"></td><td><button class="del" data-del="${i}">✕</button></td></tr>`;
        };
        const totHTML = () => `<span>Saham ditempatkan</span><b>${F.num(shares())} lembar</b><span>Modal ditempatkan & disetor</span><b>${F.rp(shares() * w.nominal)}</b><span>Persentase dari modal dasar</span><b>${w.modal_dasar ? Math.round((shares() * w.nominal / w.modal_dasar) * 100) : 0}%</b>`;
        const probHTML = () => { const p = problems(); return p.length && w.step > 0 ? `<div class="notice warn" style="margin-top:12px">${p.map(esc).join('<br>')}</div>` : ''; };
        const live = () => { const t = box.querySelector('#wTot'); if (t) t.innerHTML = totHTML(); const pr = box.querySelector('#wProb'); if (pr) pr.innerHTML = probHTML(); };
        function draw() {
          const s = w.step; const f = FORMS[w.form];
          let h = `<div class="row" style="gap:6px;margin-bottom:14px">${STEPS.map((x, i) => `<span class="chip ${i === s ? 'on' : ''}" style="cursor:default">${i + 1}. ${x}</span>`).join('')}</div>`;
          if (s === 0) h += `<div class="grid g2">${Object.entries(FORMS).map(([k, x]) => `<label class="card" style="cursor:pointer;padding:14px;${w.form === k ? 'border-color:var(--plum);box-shadow:0 0 0 2px var(--plum-soft)' : ''}"><div class="row nw"><input type="radio" name="form" value="${k}" ${w.form === k ? 'checked' : ''} style="accent-color:var(--plum)"><b>${k}</b><span class="spacer"></span>${tag(x.svc === 'PT-PRG' ? 'tanpa akta' : 'akta notaris', x.svc === 'PT-PRG' ? 'b' : 'p')}</div><p class="small" style="margin-top:6px">${x.desc}</p><p class="tiny muted" style="margin-top:6px">${x.rules}</p></label>`).join('')}</div>`;
          if (s === 1) h += `<div class="form"><div class="f full"><label>Nama ${esc(w.form)} *</label><div class="row nw"><b style="min-width:42px">${f.prefix}</b><input class="input" id="wName" value="${esc(w.name.replace(new RegExp('^' + f.prefix + '\\s+', 'i'), ''))}" placeholder="${w.form === 'PT' ? 'mis. Sinar Laut Sejahtera' : 'mis. Sinar Laut'}"></div><div class="help">Cek ketersediaan nama di ${f.svc === 'CV' || f.svc === 'FIRMA' ? 'SABU' : 'SABH'} sebelum akta dibuat.</div></div>
              <div class="f"><label>Kedudukan (kota/kabupaten)</label><input class="input" id="wKed" value="${esc(w.kedudukan)}"></div><div class="f"><label>Alamat kantor</label><input class="input" id="wAddr" value="${esc(w.address)}" placeholder="atau pilih virtual office di langkah terakhir"></div>
              <div class="f"><label>Kode KBLI 2025 (pisahkan koma)</label><input class="input" id="wKbli" value="${esc(w.kbli)}" placeholder="mis. 56210, 47911"></div>
              <div class="f full"><label>Kegiatan usaha (satu per baris)</label><textarea class="input" id="wKeg" rows="3" placeholder="mis. Jasa boga untuk acara tertentu">${esc(w.kegiatan)}</textarea></div></div>`;
          if (s === 2) {
            const head = w.form === 'PT' ? '<th>Pemegang saham</th><th>Lembar saham</th><th>Direktur</th><th>Komisaris</th><th></th>' : w.form === 'PT Perorangan' ? '<th>Pendiri (WNI)</th><th>NIK</th><th></th>' : `<th>Sekutu</th><th>${w.form === 'CV' ? 'Peran' : 'Jabatan'}</th><th>Pemasukan (inbreng)</th><th></th>`;
            h += `<table class="tbl items-ed"><thead><tr>${head}</tr></thead><tbody>${w.anggota.map(memberRow).join('')}</tbody></table>
              ${w.form === 'PT Perorangan' && w.anggota.length ? '' : '<button class="btn sm" id="wAdd" style="margin-top:8px">+ Tambah</button>'}
              <p class="small muted" style="margin-top:10px">Pilih dari data klien (identitas & PMPJ ikut terhubung) atau isi manual — klien baru dibuat otomatis. ${w.form === 'PT' ? 'Kepemilikan > 25% dicatat sebagai calon pemilik manfaat.' : ''}</p>`;
          }
          if (s === 3) {
            if (w.form === 'PT') h += `<div class="form"><div class="f"><label>Modal dasar</label><input class="input" id="wMd" data-money value="${F.num(w.modal_dasar)}"></div><div class="f"><label>Nilai nominal per saham</label><input class="input" id="wNom" data-money value="${F.num(w.nominal)}"></div>
              <div class="f"><label>Komisaris (nama, jika bukan pemegang saham)</label><input class="input" id="wKom" value="${esc(w.komisaris)}"></div></div>
              <div class="tot" id="wTot" style="margin-top:12px">${totHTML()}</div>`;
            else if (w.form === 'PT Perorangan') h += `<div class="form"><div class="f"><label>Modal dasar</label><input class="input" id="wMd" data-money value="${F.num(w.modal_dasar)}"></div><div class="f"><label>Modal ditempatkan & disetor</label><input class="input" id="wMs" data-money value="${F.num(w.modal_disetor || w.modal_dasar * 0.25)}"></div>
              <div class="f"><label>Kriteria usaha</label><select class="input" id="wKat"><option ${w.kategori === 'Usaha Mikro' ? 'selected' : ''}>Usaha Mikro</option><option ${w.kategori === 'Usaha Kecil' ? 'selected' : ''}>Usaha Kecil</option></select><div class="help">Mikro: modal usaha ≤ Rp 1 M · Kecil: > Rp 1 M s.d. Rp 5 M (PP 7/2021, di luar tanah & bangunan)</div></div></div>`;
            else h += `<div class="notice info">Modal ${w.form} adalah jumlah pemasukan sekutu: <b>${F.rp(inbreng())}</b>. Ubah di langkah sebelumnya.</div>`;
          }
          if (s === 4) {
            const svc = DB.get('SELECT * FROM services WHERE code=?', [f.svc]) || {};
            h += `<div class="kv" style="margin-bottom:12px"><span>Bentuk</span><span>${esc(w.form)}</span><span>Nama</span><span><b>${esc(fullName())}</b></span><span>Kedudukan</span><span>${esc(w.kedudukan || '—')}</span><span>Alamat</span><span>${esc(w.address || '—')}</span>
                <span>KBLI</span><span>${esc(w.kbli || '—')}</span><span>${w.form === 'CV' || w.form === 'Firma' ? 'Sekutu' : 'Pendiri'}</span><span>${w.anggota.map((a) => esc(a.nama) + (a.lembar ? ` (${F.num(a.lembar)} lbr)` : a.inbreng ? ` (${F.rpShort(a.inbreng)}${a.peran ? ', ' + a.peran : ''})` : '')).join('<br>')}</span>
                <span>Modal</span><span>${w.form === 'PT' ? F.rp(w.modal_dasar) + ' dasar · ' + F.rp(shares() * w.nominal) + ' disetor' : w.form === 'PT Perorangan' ? F.rp(w.modal_dasar) + ' dasar · ' + F.rp(w.modal_disetor) + ' disetor' : F.rp(inbreng())}</span>
                <span>Layanan</span><span>${esc(svc.name || f.svc)} · honorarium ${F.rp(svc.default_fee || 0)}</span></div>
              ${partners.length ? `<h3 style="margin:10px 0 6px">Layanan mitra (opsional, masuk penawaran)</h3>${partners.map((p) => `<label class="check-row"><input type="checkbox" data-pt="${p.id}" ${w.partners.includes(p.id) ? 'checked' : ''}> ${esc(p.name)} — <b>${F.rp(p.price)}</b> <span class="tiny muted">${esc(p.vendor || '')}</span></label>`).join('')}` : ''}
              <label class="check-row" style="margin-top:10px"><input type="checkbox" id="wQuote" ${w.quote ? 'checked' : ''}> Buat draf penawaran untuk klien</label>
              <div class="notice info small" style="margin-top:10px">Yang dibuat: klien badan, data di Register Kepatuhan, calon pemilik manfaat, pekerjaan “${esc(svc.name || '')}”${w.quote ? ', draf penawaran' : ''} — lalu Studio Akta dibuka dengan templat yang sesuai.</div>`;
          }
          h += `<div id="wProb">${probHTML()}</div>`;
          box.innerHTML = h; NK.ui.bindMoney(box);
          d.querySelector('#wBack').disabled = s === 0; d.querySelector('#wNext').textContent = s === STEPS.length - 1 ? 'Buat sekarang' : 'Lanjut';
          d.querySelector('#wStep').textContent = `Langkah ${s + 1} dari ${STEPS.length}`;
        }
        const read = () => {
          const q = (id) => box.querySelector(id);
          if (q('[name=form]:checked')) { const nf = q('[name=form]:checked').value; if (nf !== w.form) { w.form = nf; if (nf === 'PT Perorangan') { w.anggota = w.anggota.slice(0, 1); w.modal_dasar = 50000000; } if (nf === 'CV') w.anggota.forEach((a, i) => (a.peran = a.peran || (i ? 'komanditer' : 'aktif'))); } }
          if (q('#wName')) { w.name = q('#wName').value; w.kedudukan = q('#wKed').value; w.address = q('#wAddr').value; w.kbli = q('#wKbli').value; w.kegiatan = q('#wKeg').value; }
          box.querySelectorAll('[data-m]').forEach((x) => { const a = w.anggota[Number(x.dataset.i)]; const k = x.dataset.m; if (k === 'client') return; a[k] = x.type === 'checkbox' ? x.checked : k === 'inbreng' ? F.parseNum(x.value) : k === 'lembar' ? Number(x.value) || 0 : x.value; });
          if (q('#wMd')) w.modal_dasar = F.parseNum(q('#wMd').value); if (q('#wNom')) w.nominal = F.parseNum(q('#wNom').value) || 1; if (q('#wKom')) w.komisaris = q('#wKom').value; if (q('#wMs')) w.modal_disetor = F.parseNum(q('#wMs').value); if (q('#wKat')) w.kategori = q('#wKat').value;
          if (q('#wQuote')) { w.quote = q('#wQuote').checked; w.partners = [...box.querySelectorAll('[data-pt]:checked')].map((x) => Number(x.dataset.pt)); }
        };
        box.addEventListener('change', (e) => {
          if (e.target.name === 'form') { read(); draw(); return; }
          if (e.target.dataset.m === 'client') { read(); const a = w.anggota[Number(e.target.dataset.i)]; const c = people.find((x) => x.id === Number(e.target.value)); a.client_id = c ? c.id : null; if (c) { a.nama = c.name; a.nik = c.nik || ''; } draw(); return; }
          if (e.target.dataset.m) { read(); return; }
          if (['wMd', 'wNom', 'wMs', 'wKat'].includes(e.target.id)) { read(); live(); }
        });
        box.addEventListener('click', (e) => {
          if (e.target.id === 'wAdd') { read(); w.anggota.push({ nama: '', client_id: null, lembar: 0, peran: w.form === 'CV' ? (w.anggota.some((a) => a.peran === 'aktif') ? 'komanditer' : 'aktif') : undefined, jabatan: 'sekutu', inbreng: 0, direktur: w.form === 'PT' && !w.anggota.length, komisaris: false }); draw(); }
          const del = e.target.closest('[data-del]'); if (del) { read(); w.anggota.splice(Number(del.dataset.del), 1); draw(); }
        });
        d.querySelector('#wBack').onclick = () => { read(); w.step = Math.max(0, w.step - 1); draw(); };
        d.querySelector('#wNext').onclick = async () => {
          read(); const p = problems(); if (p.length) { live(); return toast(p[0], 'err'); }
          if (w.step === 1 && !w.anggota.length) w.anggota.push({ nama: '', client_id: null, lembar: w.form === 'PT' ? 0 : undefined, peran: w.form === 'CV' ? 'aktif' : undefined, jabatan: 'sekutu', inbreng: 0, direktur: true });
          if (w.step < STEPS.length - 1) { w.step++; draw(); return; }
          const res = await create(w, fullName()).catch((e) => { toast(e.message, 'err'); return null; });
          if (!res) return;
          NK.ui.drawer.close(); toast(`${fullName()} dibuat — pekerjaan ${res.jobNo}`, 'ok'); NK.app.go('akta/' + res.jobId);
        };
        draw();
      } });
  }

  async function create(w, name) {
    const f = FORMS[w.form]; const o = DB.get('SELECT * FROM office WHERE id=1') || {};
    return DB.write('badan usaha baru: ' + name, () => {
      const now = F.nowStamp();
      // members → clients
      w.anggota.forEach((a) => { if (!a.client_id) a.client_id = DB.insert('clients', { kind: 'perorangan', name: a.nama, nik: a.nik || null, nationality: 'WNI', created_at: now, updated_at: now, screening_status: 'belum', kyc_status: 'belum lengkap' }); });
      const leader = w.anggota.find((a) => a.direktur) || w.anggota.find((a) => a.peran === 'aktif') || w.anggota[0];
      const total = w.form === 'PT' ? w.anggota.reduce((s, a) => s + (Number(a.lembar) || 0), 0) : w.anggota.reduce((s, a) => s + (Number(a.inbreng) || 0), 0);
      const disetor = w.form === 'PT' ? total * w.nominal : w.form === 'PT Perorangan' ? w.modal_disetor : total;
      const komisaris = w.komisaris || w.anggota.filter((a) => a.komisaris).map((a) => a.nama).join(', ');
      const badan = DB.insert('clients', { kind: 'badan', name, company_form: w.form, representative: leader ? leader.nama + (w.form === 'CV' || w.form === 'Firma' ? ' (sekutu pengurus)' : ' (Direktur)') : null, address: w.address || null, city: o.city || null, email: leader ? DB.val('SELECT email FROM clients WHERE id=?', [leader.client_id]) : null, business_field: w.kegiatan.split('\n')[0] || null, created_at: now, updated_at: now, screening_status: 'belum' });
      const details = { kedudukan: w.kedudukan, kegiatan: w.kegiatan.split('\n').map((x) => x.trim()).filter(Boolean), anggota: w.anggota.map((a) => ({ client_id: a.client_id, nama: a.nama, nik: a.nik || '', lembar: a.lembar || 0, peran: a.peran || '', jabatan: a.jabatan || '', inbreng: a.inbreng || 0, direktur: !!a.direktur, komisaris: !!a.komisaris })), komisaris, nominal: w.nominal, kategori: w.kategori };
      const co = DB.insert('companies', { client_id: badan, name, form: w.form, director: leader ? leader.nama : null, director_email: null, fy_end: '12-31', kbli_version: '2025', kbli_codes: w.kbli || null, modal_dasar: w.form === 'CV' || w.form === 'Firma' ? null : w.modal_dasar, modal_disetor: disetor, address: w.address || null, notes: 'Dalam proses pendirian', created_at: now, details: JSON.stringify(details) });
      // beneficial owners: >= 25% of shares/contributions; PT Perorangan founder 100%
      w.anggota.forEach((a) => {
        const pct = w.form === 'PT Perorangan' ? 100 : total ? Math.round((((w.form === 'PT' ? a.lembar : a.inbreng) || 0) / total) * 10000) / 100 : 0;
        if (pct >= 25 || (w.form === 'CV' && a.peran === 'aktif')) DB.insert('beneficial_owners', { company_id: co, name: a.nama, nik: a.nik || null, ownership_pct: pct, control_basis: pct > 25 ? 'Kepemilikan saham > 25%' : 'Pengendali (menunjuk direksi/komisaris)', updated_at: F.today() });
      });
      const svc = DB.get('SELECT * FROM services WHERE code=?', [f.svc]); if (!svc) throw new Error('Layanan ' + f.svc + ' tidak ditemukan — periksa Pengaturan → Layanan');
      const jobId = NK.jobs.create({ service_id: svc.id, client_id: leader ? leader.client_id : badan, company_id: co, title: svc.name.replace(/ \(.*\)$/, ''), subtitle: name, due_date: F.addWorkdays ? F.addWorkdays(F.today(), svc.sla_days || 10) : F.addDays(F.today(), svc.sla_days || 14), value: svc.default_fee, pic_user_id: (NK.jobs.suggest(svc.category) || {}).id || null });
      if (w.quote) {
        const items = [{ description: (w.form === 'PT Perorangan' ? 'Jasa pengurusan pendirian ' : 'Honorarium akta pendirian ') + name, qty: 1, price: svc.default_fee, account_code: w.form === 'PT Perorangan' ? '4-3000' : '4-1000' }];
        if (w.form === 'PT') items.push({ description: 'PNBP pengesahan & pengumuman (estimasi, titipan)', qty: 1, price: 1580000, account_code: '2-1300' });
        DB.all(`SELECT * FROM partner_services WHERE id IN (${w.partners.map(Number).join(',') || 0})`).forEach((p) => items.push({ description: p.name + (p.unit ? ' (' + p.unit + ')' : ''), qty: 1, price: p.price, account_code: p.account_code || '4-3000', partner_service_id: p.id }));
        const qid = DB.insert('quotations', { no: NK.num.next('QUO', F.today()).no, date: F.today(), client_id: leader ? leader.client_id : badan, job_id: jobId, title: 'Pendirian ' + name, valid_until: F.addDays(F.today(), 14), status: 'draft', created_at: now });
        items.forEach((i) => DB.insert('quotation_items', Object.assign({ quotation_id: qid }, i)));
      }
      DB.log('membuat badan usaha', 'companies', co, `${w.form} · ${name}`);
      return { jobId, jobNo: DB.val('SELECT no FROM jobs WHERE id=?', [jobId]), companyId: co };
    });
  }

  NK.badanWizard = wizard; NK.BADAN_FORMS = FORMS;
})();
