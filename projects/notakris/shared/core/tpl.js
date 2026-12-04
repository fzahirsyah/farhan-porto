/* NotaKris — deed template engine.
   Body syntax (one line = one paragraph, empty line = blank line):
     # TEXT                      centred bold heading
     {{field}} {{field|filter}}  value; filters: rupiah angka terbilang tanggal tanggal_terbilang dmy hari besar kecil persen
     {{= expr | filter}}         arithmetic: + - * / ( ), total(list.col), count(list)
     {{#each list}}…{{/each}}    repeat; inside: {{@no}} {{@huruf}} and the row's columns
     {{#if expr}}…{{else}}…{{/if}}
     {{>pembuka}} {{>penghadap}} {{>penutup}}   standard opening, parties, closing
   Rendering returns paragraph strings for NK.paper.layoutDeed ("@" prefix = heading). */
(function () {
  const NK = (window.NK = window.NK || {});
  const F = () => NK.fmt;

  // ---------- expressions ----------
  function lex(s) {
    const t = []; let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9]/.test(ch)) { let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++; t.push({ k: 'n', v: parseFloat(s.slice(i, j)) }); i = j; continue; }
      if (/[A-Za-z_@]/.test(ch)) { let j = i; while (j < s.length && /[A-Za-z0-9_.@]/.test(s[j])) j++; t.push({ k: 'id', v: s.slice(i, j) }); i = j; continue; }
      if (ch === "'" || ch === '"') { const j = s.indexOf(ch, i + 1); t.push({ k: 's', v: s.slice(i + 1, j < 0 ? s.length : j) }); i = j < 0 ? s.length : j + 1; continue; }
      const two = s.slice(i, i + 2); if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) { t.push({ k: 'op', v: two }); i += 2; continue; }
      if ('+-*/()<>!,'.includes(ch)) { t.push({ k: 'op', v: ch }); i++; continue; }
      throw new Error('karakter tidak dikenal: ' + ch);
    }
    return t;
  }
  function lookup(ctx, path) {
    const parts = path.split('.'); let v = ctx;
    for (const p of parts) { if (v == null) return undefined; v = v[p]; }
    return v;
  }
  const num = (v) => (typeof v === 'number' ? v : v == null || v === '' ? 0 : F().parseNum(v));
  function evalExpr(src, ctx) {
    const t = lex(src); let i = 0;
    const peek = () => t[i]; const eat = (v) => { if (t[i] && t[i].v === v) { i++; return true; } return false; };
    const listCol = (path) => { const [l, c] = path.split(/\.(?=[^.]+$)/); const arr = lookup(ctx, l) || []; return { arr: Array.isArray(arr) ? arr : [], c }; };
    function primary() {
      const x = t[i++]; if (!x) throw new Error('ekspresi tidak lengkap');
      if (x.k === 'n' || x.k === 's') return x.v;
      if (x.v === '(') { const v = or(); eat(')'); return v; }
      if (x.v === '-') return -num(primary());
      if (x.v === '!') return !truthy(primary());
      if (x.k === 'id') {
        if (peek() && peek().v === '(') { i++; const args = []; if (!eat(')')) { do { const a = t[i++]; args.push(a.k === 'id' ? a.v : a.v); } while (eat(',')); eat(')'); }
          if (x.v === 'total') { const { arr, c } = listCol(args[0]); return arr.reduce((s, r) => s + num(r[c]), 0); }
          if (x.v === 'count') { const a = lookup(ctx, args[0]); return Array.isArray(a) ? a.length : 0; }
          if (x.v === 'max') { const { arr, c } = listCol(args[0]); return arr.reduce((s, r) => Math.max(s, num(r[c])), 0); }
          throw new Error('fungsi tidak dikenal: ' + x.v); }
        const v = lookup(ctx, x.v); return v === undefined ? '' : v;
      }
      throw new Error('ekspresi salah');
    }
    function mul() { let v = primary(); for (;;) { if (eat('*')) v = num(v) * num(primary()); else if (eat('/')) { const d = num(primary()); v = d ? num(v) / d : 0; } else return v; } }
    function add() { let v = mul(); for (;;) { if (eat('+')) { const r = mul(); v = typeof v === 'string' && isNaN(Number(v)) ? v + r : num(v) + num(r); } else if (eat('-')) v = num(v) - num(mul()); else return v; } }
    function cmp() { let v = add(); const o = peek(); if (o && ['>', '<', '>=', '<=', '==', '!='].includes(o.v)) { i++; const r = add(); const a = typeof v === 'number' || typeof r === 'number' ? [num(v), num(r)] : [String(v), String(r)];
      return { '>': a[0] > a[1], '<': a[0] < a[1], '>=': a[0] >= a[1], '<=': a[0] <= a[1], '==': a[0] == a[1], '!=': a[0] != a[1] }[o.v]; } return v; } // eslint-disable-line eqeqeq
    function and() { let v = cmp(); while (eat('&&')) { const r = cmp(); v = truthy(v) && truthy(r); } return v; }
    function or() { let v = and(); while (eat('||')) { const r = and(); v = truthy(v) || truthy(r); } return v; }
    const v = or(); if (i < t.length) throw new Error('sisa ekspresi: ' + t.slice(i).map((x) => x.v).join(' '));
    return v;
  }
  const truthy = (v) => (Array.isArray(v) ? v.length > 0 : typeof v === 'number' ? v !== 0 : !!v && v !== '0');

  // ---------- filters ----------
  const FILTERS = {
    rupiah: (v) => { const n = Math.round(num(v)); return `Rp ${F().num(n)},- (${F().terbilangRupiah(n).toLowerCase()})`; },
    angka: (v) => F().num(Math.round(num(v) * 100) / 100),
    terbilang: (v) => F().terbilang(Math.round(num(v))) || 'nol',
    tanggal: (v) => (v ? F().tgl(v, 'long') : '[tanggal]'),
    tanggal_terbilang: (v) => (v ? F().tanggalTerbilang(v) : '[tanggal]'),
    dmy: (v) => (v ? String(v).split('-').reverse().join('-') : '[tanggal]'),
    hari: (v) => (v ? F().HARI[F().parse(v).getDay()] : '[hari]'),
    besar: (v) => String(v ?? '').toUpperCase(), kecil: (v) => String(v ?? '').toLowerCase(),
    persen: (v) => { const n = Math.round(num(v) * 100) / 100; return `${String(n).replace('.', ',')}% (${F().terbilang(Math.floor(n))}${n % 1 ? ' koma ' + F().terbilang(Math.round((n % 1) * 100)) : ''} persen)`; }
  };
  function applyFilters(v, filters, label) {
    let out = v;
    filters.forEach((f) => { const fn = FILTERS[f.trim()]; if (!fn) throw new Error('filter tidak dikenal: ' + f); out = fn(out); });
    if (out === undefined || out === null || out === '') return '[' + label + ']';
    if (typeof out === 'number') return String(Math.round(out * 100) / 100).replace('.', ',');
    return String(out);
  }

  // ---------- parse & render ----------
  function parse(body) {
    body = String(body || '').replace(/\r/g, '').replace(/^[ \t]*({{\s*(?:#each|#if|\/each|\/if|else)[^}]*}})[ \t]*\n/gm, '$1');
    const re = /{{([\s\S]*?)}}/g; const root = { k: 'root', kids: [] }; const stack = [root]; let last = 0, m;
    const box = () => { const t = stack[stack.length - 1]; return t.inElse ? t.els : t.kids; };
    while ((m = re.exec(body))) {
      if (m.index > last) box().push({ k: 'text', v: body.slice(last, m.index) });
      last = re.lastIndex; const tag = m[1].trim(); const top = stack[stack.length - 1];
      if (tag.startsWith('#each ')) { const n = { k: 'each', v: tag.slice(6).trim(), kids: [] }; box().push(n); stack.push(n); }
      else if (tag.startsWith('#if ')) { const n = { k: 'if', v: tag.slice(4).trim(), kids: [], els: [] }; box().push(n); stack.push(n); }
      else if (tag === 'else') { if (top.k !== 'if') throw new Error('{{else}} tanpa {{#if}}'); top.inElse = true; }
      else if (tag === '/each' || tag === '/if') { if (top.k !== tag.slice(1)) throw new Error('penutup {{' + tag + '}} tidak cocok'); stack.pop(); }
      else box().push({ k: tag.startsWith('>') ? 'partial' : 'var', v: tag.replace(/^>/, '').trim() });
    }
    if (last < body.length) box().push({ k: 'text', v: body.slice(last) });
    if (stack.length > 1) throw new Error('blok {{#' + stack[stack.length - 1].k + '}} belum ditutup');
    return root;
  }
  function renderNodes(nodes, ctx, partials) {
    let out = '';
    nodes.forEach((n) => {
      if (n.k === 'text') out += n.v;
      else if (n.k === 'var') {
        let [expr, ...filters] = n.v.split('|'); expr = expr.trim();
        let v;
        try { v = expr.startsWith('=') ? evalExpr(expr.slice(1), ctx) : expr.startsWith('@') ? ctx[expr] : lookup(ctx, expr); } catch (e) { v = '⟨' + e.message + '⟩'; }
        out += applyFilters(v, filters, expr.replace(/^=\s*/, ''));
      } else if (n.k === 'partial') out += partials[n.v] ? partials[n.v](ctx) : '[bagian ' + n.v + ' tidak dikenal]';
      else if (n.k === 'each') {
        const arr = lookup(ctx, n.v);
        (Array.isArray(arr) ? arr : []).forEach((row, i) => { out += renderNodes(n.kids, Object.assign(Object.create(ctx), ctx, row, { '@no': i + 1, '@huruf': String.fromCharCode(97 + (i % 26)), '@index': i }), partials); });
      } else if (n.k === 'if') {
        let ok; try { ok = truthy(evalExpr(n.v, ctx)); } catch (e) { ok = false; }
        out += renderNodes(ok ? n.kids : n.els || [], ctx, partials);
      }
    });
    return out;
  }
  const parseFull = parse;
  function render(body, ctx, partials) {
    const txt = renderNodes(parseFull(body).kids, ctx, partials || PARTIALS);
    return txt.split('\n').map((l) => { const s = l.replace(/[ \t]+$/, ''); return /^#\s?/.test(s) ? '@' + s.replace(/^#\s?/, '') : s.trim(); });
  }

  // ---------- standard parts ----------
  const PARTIALS = {
    pembuka: (c) => `Pada hari ini, ${FILTERS.hari(c.tanggal)}, tanggal ${FILTERS.tanggal_terbilang(c.tanggal)} (${FILTERS.dmy(c.tanggal)}), pukul ${c.jam_teks}.\nBerhadapan dengan saya, ${c.notaris}, Notaris di ${c.kota}, dengan dihadiri oleh saksi-saksi yang saya, Notaris, kenal dan akan disebutkan nama-namanya pada bagian akhir akta ini:`,
    penghadap: (c) => ((c.penghadap || []).length ? c.penghadap.map((p, i) => `${i + 1}. ${p.identitas}`).join('\n') : '[penghadap]') + `\nPara penghadap telah saya, Notaris, kenal${(c.penghadap || []).some((p) => p.client_id) ? ' berdasarkan identitas yang diperlihatkan kepada saya' : ''}.`,
    penutup: (c) => `# DEMIKIANLAH AKTA INI\nDibuat sebagai minuta dan dilangsungkan di ${c.kota}, pada hari dan tanggal serta pukul sebagaimana disebutkan pada bagian awal akta ini, dengan dihadiri oleh: 1. ${c.saksi1 || '[saksi 1]'}, dan 2. ${c.saksi2 || '[saksi 2]'}, keduanya karyawan kantor Notaris, sebagai saksi-saksi.\nSegera setelah akta ini dibacakan oleh saya, Notaris, kepada para penghadap dan para saksi, maka akta ini ditandatangani oleh para penghadap, para saksi, dan saya, Notaris.\nDilangsungkan dengan tanpa perubahan.`
  };

  // ---------- built-in templates ----------
  const L = (...a) => a.join('\n');
  const DEED = { paper: 'F4', margins: { top: 25, right: 15, bottom: 25, left: 35 }, fontPt: 12, spacing: 1.5, dashes: true, pageNumbers: true };
  const DOC = { paper: 'A4', margins: { top: 25, right: 20, bottom: 25, left: 25 }, fontPt: 11, spacing: 1.4, dashes: false, pageNumbers: true };
  const BUILTINS = [
    { code: 'pendirian-pt', name: 'Pendirian Perseroan Terbatas', kind: 'akta', nature: 'Pendirian {{nama_pt}}', services: 'PT-DIRI', action: '', paper: DEED,
      fields: [{ name: 'nama_pt', label: 'Nama PT', type: 'text', required: 1 }, { name: 'kedudukan', label: 'Kedudukan (kota/kabupaten)', type: 'text' }, { name: 'maksud', label: 'Maksud & tujuan / KBLI (satu per baris)', type: 'list', columns: 'kegiatan:text' },
        { name: 'modal_dasar', label: 'Modal dasar', type: 'money' }, { name: 'nominal', label: 'Nilai nominal per saham', type: 'money', default: 1000000 },
        { name: 'pemegang_saham', label: 'Pemegang saham', type: 'list', columns: 'nama:text;lembar:number' }, { name: 'direktur', label: 'Direktur', type: 'text' }, { name: 'komisaris', label: 'Komisaris', type: 'text' }],
      body: L('# AKTA PENDIRIAN PERSEROAN TERBATAS', '# {{nama_pt|besar}}', '# Nomor: {{nomor}}', '', '{{>pembuka}}', '{{>penghadap}}',
        'Para penghadap bertindak untuk diri sendiri dan menerangkan dengan ini mendirikan suatu perseroan terbatas dengan anggaran dasar sebagai berikut:',
        '# NAMA DAN TEMPAT KEDUDUKAN', '# Pasal 1', '1. Perseroan terbatas ini bernama {{nama_pt|besar}} (selanjutnya disebut "Perseroan"), berkedudukan di {{kedudukan}}.',
        '2. Perseroan dapat membuka kantor cabang atau perwakilan di tempat lain, baik di dalam maupun di luar wilayah Republik Indonesia sebagaimana ditetapkan oleh Direksi.',
        '# JANGKA WAKTU BERDIRINYA PERSEROAN', '# Pasal 2', 'Perseroan didirikan untuk jangka waktu yang tidak terbatas.',
        '# MAKSUD DAN TUJUAN SERTA KEGIATAN USAHA', '# Pasal 3', '1. Maksud dan tujuan Perseroan ialah berusaha dalam bidang:',
        '{{#each maksud}}', '{{@huruf}}. {{kegiatan}};', '{{/each}}',
        '# MODAL', '# Pasal 4', '1. Modal dasar Perseroan berjumlah {{modal_dasar|rupiah}}, terbagi atas {{= modal_dasar / nominal | angka}} ({{= modal_dasar / nominal | terbilang}}) saham, masing-masing saham bernilai nominal {{nominal|rupiah}}.',
        '2. Dari modal dasar tersebut telah ditempatkan dan disetor penuh sebesar {{= total(pemegang_saham.lembar) * nominal * 100 / modal_dasar | persen}} atau sejumlah {{= total(pemegang_saham.lembar) | angka}} ({{= total(pemegang_saham.lembar) | terbilang}}) saham dengan nilai nominal seluruhnya sebesar {{= total(pemegang_saham.lembar) * nominal | rupiah}} oleh para pendiri yang telah mengambil bagian saham dengan rincian serta nilai nominal yang disebutkan pada akhir akta ini.',
        '# [Pasal 5 sampai dengan Pasal 25 sesuai standar anggaran dasar kantor]', '',
        'Akhirnya, para penghadap bertindak dalam kedudukannya sebagaimana tersebut di atas menerangkan bahwa:',
        '1. Modal yang telah ditempatkan dan disetor penuh telah diambil bagian oleh para pendiri, yaitu:',
        '{{#each pemegang_saham}}', '{{@huruf}}. {{nama}}, sebanyak {{lembar|angka}} ({{lembar|terbilang}}) saham, dengan nilai nominal seluruhnya sebesar {{= lembar * nominal | rupiah}};', '{{/each}}',
        'sehingga seluruhnya berjumlah {{= total(pemegang_saham.lembar) | angka}} saham dengan nilai nominal seluruhnya sebesar {{= total(pemegang_saham.lembar) * nominal | rupiah}}.',
        '2. Menyimpang dari ketentuan anggaran dasar mengenai tata cara pengangkatan anggota Direksi dan Dewan Komisaris, untuk pertama kalinya diangkat: Direktur: {{direktur}}; Komisaris: {{komisaris}}.',
        '3. Para penghadap memberi kuasa kepada saya, Notaris, untuk mengajukan permohonan pengesahan badan hukum Perseroan kepada Menteri Hukum Republik Indonesia melalui Sistem Administrasi Badan Hukum, serta menyampaikan informasi pemilik manfaat Perseroan.',
        '{{>penutup}}') },
    { code: 'rups-tahunan', name: 'Pernyataan Keputusan RUPS Tahunan', kind: 'akta', nature: 'Pernyataan Keputusan RUPS Tahunan {{perseroan.name}}', services: 'PT-RUPST', action: 'rups', paper: DEED,
      fields: [{ name: 'company_id', label: 'Perseroan', type: 'perseroan', required: 1 }, { name: 'tahun_buku', label: 'Tahun buku', type: 'number', required: 1 }, { name: 'tgl_rups', label: 'Tanggal RUPS', type: 'date', required: 1 },
        { name: 'tempat_rups', label: 'Tempat RUPS', type: 'text', default: 'kantor Perseroan' }, { name: 'kehadiran', label: 'Saham hadir/diwakili (%)', type: 'number', default: 100 },
        { name: 'laba', label: 'Laba bersih tahun buku', type: 'money' }, { name: 'cadangan', label: 'Disisihkan untuk cadangan', type: 'money' },
        { name: 'kuasa_jabatan', label: 'Penghadap bertindak selaku', type: 'text', default: 'kuasa dari Rapat Umum Pemegang Saham Tahunan berdasarkan keputusan rapat tersebut' }],
      body: L('# AKTA PERNYATAAN KEPUTUSAN RAPAT UMUM PEMEGANG SAHAM TAHUNAN', '# {{perseroan.name|besar}}', '# Nomor: {{nomor}}', '', '{{>pembuka}}', '{{>penghadap}}',
        'Penghadap bertindak selaku {{kuasa_jabatan}}, dari dan karenanya untuk dan atas nama {{perseroan.name}}, berkedudukan di {{perseroan.kedudukan}}, yang anggaran dasarnya telah memperoleh pengesahan berdasarkan Keputusan Menteri Nomor {{perseroan.sk_no}} (selanjutnya disebut "Perseroan").',
        'Penghadap menerangkan bahwa pada hari {{tgl_rups|hari}}, tanggal {{tgl_rups|tanggal_terbilang}}, bertempat di {{tempat_rups}}, telah diselenggarakan Rapat Umum Pemegang Saham Tahunan Perseroan yang dihadiri oleh pemegang saham yang mewakili {{kehadiran|persen}} dari seluruh saham yang telah dikeluarkan, sehingga kuorum terpenuhi dan rapat berhak mengambil keputusan yang sah dan mengikat.',
        'Rapat dengan suara bulat memutuskan:',
        '1. Menyetujui Laporan Tahunan Perseroan untuk tahun buku yang berakhir pada tanggal {{akhir_tahun_buku|tanggal_terbilang}}, termasuk laporan kegiatan Perseroan dan laporan tugas pengawasan Dewan Komisaris;',
        '2. Mengesahkan Laporan Keuangan Perseroan untuk tahun buku {{tahun_buku}}{{#if laba > 0}}, dengan laba bersih sebesar {{laba|rupiah}}{{/if}};',
        '3. Memberikan pelunasan dan pembebasan tanggung jawab sepenuhnya (acquit et de charge) kepada anggota Direksi dan Dewan Komisaris Perseroan atas tindakan pengurusan dan pengawasan selama tahun buku {{tahun_buku}}, sepanjang tindakan tersebut tercermin dalam Laporan Tahunan;',
        '{{#if laba > 0}}', '4. Menetapkan penggunaan laba bersih: sebesar {{cadangan|rupiah}} disisihkan sebagai cadangan wajib, dan sisanya sebesar {{= laba - cadangan | rupiah}} dibukukan sebagai saldo laba;', '{{else}}', '4. Mencatat bahwa Perseroan tidak membukukan laba bersih sehingga tidak ada penggunaan laba;', '{{/if}}',
        '5. Memberi kuasa kepada Direksi Perseroan dan/atau Notaris untuk menyatakan keputusan rapat ini dalam akta notaris dan menyampaikan laporan tahunan melalui Sistem Administrasi Badan Hukum paling lambat 30 (tiga puluh) hari sejak tanggal akta ini.',
        '{{>penutup}}') },
    { code: 'perubahan-direksi', name: 'Perubahan Anggota Direksi', kind: 'akta', nature: 'Pernyataan Keputusan Pemegang Saham (perubahan direksi) {{perseroan.name}}', services: 'PT-UBAH', action: 'direksi', paper: DEED,
      fields: [{ name: 'company_id', label: 'Perseroan', type: 'perseroan', required: 1 }, { name: 'dasar', label: 'Dasar keputusan', type: 'select', options: 'Rapat Umum Pemegang Saham Luar Biasa|Keputusan Para Pemegang Saham di Luar Rapat' },
        { name: 'tgl_keputusan', label: 'Tanggal keputusan', type: 'date', required: 1 }, { name: 'direktur_lama', label: 'Direktur yang diberhentikan', type: 'text' }, { name: 'direktur_baru', label: 'Direktur baru', type: 'text', required: 1 },
        { name: 'alasan', label: 'Alasan pemberhentian', type: 'text', default: 'berakhirnya masa jabatan' }],
      body: L('# AKTA PERNYATAAN KEPUTUSAN PEMEGANG SAHAM', '# {{perseroan.name|besar}}', '# Nomor: {{nomor}}', '', '{{>pembuka}}', '{{>penghadap}}',
        'Penghadap bertindak berdasarkan {{dasar}} {{perseroan.name}} tertanggal {{tgl_keputusan|tanggal_terbilang}} (selanjutnya disebut "Perseroan"), yang anggaran dasarnya telah memperoleh pengesahan berdasarkan Keputusan Menteri Nomor {{perseroan.sk_no}}.',
        'Dengan ini menyatakan keputusan pemegang saham Perseroan sebagai berikut:',
        '1. Memberhentikan dengan hormat {{direktur_lama}} dari jabatannya selaku Direktur Perseroan karena {{alasan}}, dengan ucapan terima kasih atas jasa-jasanya, serta memberikan pelunasan dan pembebasan tanggung jawab (acquit et de charge) sepanjang tindakannya tercermin dalam pembukuan Perseroan;',
        '2. Mengangkat {{direktur_baru}} sebagai Direktur Perseroan terhitung sejak tanggal keputusan tersebut, untuk masa jabatan sesuai anggaran dasar Perseroan;',
        '3. Memberi kuasa kepada Notaris untuk menyampaikan pemberitahuan perubahan data Perseroan kepada Menteri Hukum melalui Sistem Administrasi Badan Hukum paling lambat 30 (tiga puluh) hari sejak tanggal keputusan.',
        '{{>penutup}}') },
    { code: 'kuasa-menjual', name: 'Kuasa Menjual', kind: 'akta', nature: 'Kuasa menjual', services: 'KUASA', action: '', paper: DEED,
      fields: [{ name: 'pemberi', label: 'Pemberi kuasa', type: 'text' }, { name: 'penerima', label: 'Penerima kuasa', type: 'text' }, { name: 'hak', label: 'Jenis & nomor hak (mis. SHM No. 1127)', type: 'text', required: 1 },
        { name: 'luas', label: 'Luas (m²)', type: 'number' }, { name: 'lokasi', label: 'Letak (kelurahan, kecamatan, kota)', type: 'text' }, { name: 'nib', label: 'NIB / surat ukur', type: 'text' }, { name: 'harga_min', label: 'Harga minimum (opsional)', type: 'money' }],
      body: L('# AKTA KUASA MENJUAL', '# Nomor: {{nomor}}', '', '{{>pembuka}}', '{{>penghadap}}',
        'Penghadap {{pemberi}} (selanjutnya disebut "Pemberi Kuasa") dengan ini menerangkan memberi kuasa kepada {{penerima}} (selanjutnya disebut "Penerima Kuasa"),', '# KHUSUS',
        'Untuk dan atas nama Pemberi Kuasa menjual, melepaskan, atau dengan cara lain mengalihkan kepada siapa pun, termasuk kepada Penerima Kuasa sendiri, sebidang tanah {{hak}}, seluas {{luas|angka}} m² ({{luas|terbilang}} meter persegi), terletak di {{lokasi}}{{#if nib}}, dengan {{nib}}{{/if}}, berikut segala sesuatu yang berdiri dan tertanam di atasnya{{#if harga_min > 0}}, dengan harga tidak kurang dari {{harga_min|rupiah}}{{/if}}.',
        'Untuk keperluan tersebut Penerima Kuasa dikuasakan untuk menghadap pejabat yang berwenang termasuk Pejabat Pembuat Akta Tanah, memberikan keterangan, menandatangani akta jual beli dan surat-surat lain yang diperlukan, menerima uang harga penjualan dan memberikan tanda penerimaannya, serta melakukan segala tindakan yang dipandang perlu.',
        'Kuasa ini diberikan dengan hak substitusi dan merupakan bagian yang tidak terpisahkan dari perjanjian pengikatan jual beli antara para pihak, sehingga tidak dapat dicabut kembali dan tidak berakhir karena sebab-sebab yang tercantum dalam Pasal 1813 Kitab Undang-Undang Hukum Perdata.',
        '{{>penutup}}') },
    { code: 'pendirian-cv', name: 'Pendirian Persekutuan Komanditer (CV)', kind: 'akta', nature: 'Pendirian {{nama_badan}}', services: 'CV', action: '', paper: DEED,
      fields: [{ name: 'nama_badan', label: 'Nama CV', type: 'text', required: 1 }, { name: 'kedudukan', label: 'Kedudukan (kota/kabupaten)', type: 'text' }, { name: 'alamat', label: 'Alamat kantor', type: 'text' },
        { name: 'maksud', label: 'Maksud & tujuan / KBLI', type: 'list', columns: 'kegiatan:text' }, { name: 'jangka_waktu', label: 'Jangka waktu', type: 'text', default: 'tidak ditentukan lamanya' },
        { name: 'sekutu', label: 'Sekutu', type: 'list', columns: 'nama:text;peran:select(aktif|komanditer);inbreng:money' }],
      body: L('# AKTA PENDIRIAN PERSEKUTUAN KOMANDITER', '# {{nama_badan|besar}}', '# Nomor: {{nomor}}', '', '{{>pembuka}}', '{{>penghadap}}',
        'Para penghadap menerangkan dengan ini telah sepakat untuk mendirikan suatu persekutuan komanditer (commanditaire vennootschap) dengan memakai anggaran dasar sebagai berikut:',
        '# NAMA DAN TEMPAT KEDUDUKAN', '# Pasal 1', 'Persekutuan ini bernama {{nama_badan|besar}} (selanjutnya disebut "Persekutuan"), berkedudukan di {{kedudukan}} dan berkantor di {{alamat}}.',
        '# WAKTU', '# Pasal 2', 'Persekutuan dimulai pada tanggal akta ini dan didirikan untuk jangka waktu {{jangka_waktu}}.',
        '# MAKSUD DAN TUJUAN', '# Pasal 3', 'Maksud dan tujuan Persekutuan ialah menjalankan usaha dalam bidang:', '{{#each maksud}}', '{{@huruf}}. {{kegiatan}};', '{{/each}}',
        '# MODAL', '# Pasal 4', 'Modal Persekutuan adalah pemasukan (inbreng) para sekutu, yaitu:', '{{#each sekutu}}', '{{@huruf}}. {{nama}}, sekutu {{peran}}, sebesar {{inbreng|rupiah}};', '{{/each}}',
        'sehingga seluruhnya berjumlah {{= total(sekutu.inbreng) | rupiah}}.',
        '# PENGURUSAN DAN TANGGUNG JAWAB', '# Pasal 5', '1. Persekutuan diurus dan diwakili oleh sekutu aktif (sekutu komplementer), yang bertanggung jawab secara pribadi untuk seluruh perikatan Persekutuan.',
        '2. Sekutu komanditer hanya bertanggung jawab sebatas jumlah pemasukannya dan tidak berhak melakukan tindakan pengurusan.',
        '# KEUNTUNGAN DAN KERUGIAN', '# Pasal 6', 'Keuntungan dan kerugian Persekutuan dibagi di antara para sekutu menurut perbandingan pemasukan masing-masing, dengan ketentuan kerugian sekutu komanditer tidak melebihi pemasukannya.',
        '# [Pasal 7 dan seterusnya sesuai standar kantor]', '',
        'Akhirnya para penghadap memberi kuasa kepada saya, Notaris, untuk mendaftarkan Persekutuan dalam Sistem Administrasi Badan Usaha paling lambat 60 (enam puluh) hari sejak tanggal akta ini.',
        '{{>penutup}}') },
    { code: 'pendirian-firma', name: 'Pendirian Persekutuan Firma', kind: 'akta', nature: 'Pendirian {{nama_badan}}', services: 'FIRMA', action: '', paper: DEED,
      fields: [{ name: 'nama_badan', label: 'Nama Firma', type: 'text', required: 1 }, { name: 'kedudukan', label: 'Kedudukan (kota/kabupaten)', type: 'text' }, { name: 'alamat', label: 'Alamat kantor', type: 'text' },
        { name: 'maksud', label: 'Maksud & tujuan / KBLI', type: 'list', columns: 'kegiatan:text' }, { name: 'jangka_waktu', label: 'Jangka waktu', type: 'text', default: 'tidak ditentukan lamanya' },
        { name: 'sekutu', label: 'Sekutu', type: 'list', columns: 'nama:text;jabatan:text;inbreng:money' }],
      body: L('# AKTA PENDIRIAN PERSEKUTUAN FIRMA', '# {{nama_badan|besar}}', '# Nomor: {{nomor}}', '', '{{>pembuka}}', '{{>penghadap}}',
        'Para penghadap menerangkan dengan ini telah sepakat untuk mendirikan suatu persekutuan firma dengan anggaran dasar sebagai berikut:',
        '# NAMA DAN TEMPAT KEDUDUKAN', '# Pasal 1', 'Persekutuan ini bernama {{nama_badan|besar}} (selanjutnya disebut "Firma"), berkedudukan di {{kedudukan}} dan berkantor di {{alamat}}.',
        '# WAKTU', '# Pasal 2', 'Firma dimulai pada tanggal akta ini dan didirikan untuk jangka waktu {{jangka_waktu}}.',
        '# MAKSUD DAN TUJUAN', '# Pasal 3', 'Maksud dan tujuan Firma ialah menjalankan usaha dalam bidang:', '{{#each maksud}}', '{{@huruf}}. {{kegiatan}};', '{{/each}}',
        '# MODAL', '# Pasal 4', 'Modal Firma adalah pemasukan para sekutu, yaitu:', '{{#each sekutu}}', '{{@huruf}}. {{nama}}, selaku {{jabatan}}, sebesar {{inbreng|rupiah}};', '{{/each}}',
        'sehingga seluruhnya berjumlah {{= total(sekutu.inbreng) | rupiah}}.',
        '# PENGURUSAN DAN TANGGUNG JAWAB', '# Pasal 5', '1. Setiap sekutu berhak bertindak untuk dan atas nama Firma serta mengikat Firma terhadap pihak ketiga, kecuali ditentukan lain dalam akta ini.',
        '2. Para sekutu bertanggung jawab secara tanggung renteng untuk seluruh perikatan Firma.',
        '# KEUNTUNGAN DAN KERUGIAN', '# Pasal 6', 'Keuntungan dan kerugian Firma dibagi di antara para sekutu menurut perbandingan pemasukan masing-masing.',
        '# [Pasal 7 dan seterusnya sesuai standar kantor]', '',
        'Akhirnya para penghadap memberi kuasa kepada saya, Notaris, untuk mendaftarkan Firma dalam Sistem Administrasi Badan Usaha paling lambat 60 (enam puluh) hari sejak tanggal akta ini.',
        '{{>penutup}}') },
    { code: 'pernyataan-pt-perorangan', name: 'Pernyataan Pendirian PT Perorangan (lembar data)', kind: 'dokumen', nature: 'Pernyataan pendirian {{nama_pt}}', services: 'PT-PRG', action: '', paper: DOC,
      fields: [{ name: 'nama_pt', label: 'Nama PT Perorangan', type: 'text', required: 1 }, { name: 'pendiri', label: 'Pendiri (satu orang, WNI)', type: 'text', required: 1 }, { name: 'nik_pendiri', label: 'NIK pendiri', type: 'text' },
        { name: 'kedudukan', label: 'Kedudukan (kota/kabupaten)', type: 'text' }, { name: 'alamat', label: 'Alamat lengkap', type: 'text' }, { name: 'maksud', label: 'Kegiatan usaha / KBLI', type: 'list', columns: 'kegiatan:text' },
        { name: 'modal_dasar', label: 'Modal dasar', type: 'money' }, { name: 'modal_disetor', label: 'Modal ditempatkan & disetor', type: 'money' }, { name: 'kategori', label: 'Kriteria usaha', type: 'select', options: 'Usaha Mikro|Usaha Kecil' }],
      body: L('# PERNYATAAN PENDIRIAN PERSEROAN PERORANGAN', '# {{nama_pt|besar}}', '', 'Lembar data untuk pengisian pernyataan pendirian secara elektronik melalui Sistem Administrasi Badan Hukum (PP 8/2021). Dokumen ini bukan akta notaris.', '',
        '# A. PENDIRI', 'Nama: {{pendiri}}', 'NIK: {{nik_pendiri}}', 'Pendiri adalah Warga Negara Indonesia, berusia paling rendah 17 (tujuh belas) tahun, dan cakap melakukan perbuatan hukum.', '',
        '# B. PERSEROAN', 'Nama Perseroan: {{nama_pt|besar}}', 'Kedudukan: {{kedudukan}}', 'Alamat: {{alamat}}', 'Jangka waktu: tidak terbatas', '',
        '# C. MAKSUD, TUJUAN, DAN KEGIATAN USAHA', '{{#each maksud}}', '{{@no}}. {{kegiatan}}', '{{/each}}', '',
        '# D. MODAL', 'Modal dasar: {{modal_dasar|rupiah}}', 'Modal ditempatkan dan disetor: {{modal_disetor|rupiah}} ({{= modal_disetor * 100 / modal_dasar | persen}} dari modal dasar)', 'Kriteria: {{kategori}} — modal usaha tidak melebihi batas Usaha Mikro dan Kecil (PP 7/2021).', '',
        '# E. PERNYATAAN', 'Pendiri menyatakan bahwa data di atas benar, Perseroan memenuhi kriteria Usaha Mikro dan Kecil, pendiri bertanggung jawab atas kebenaran pernyataan ini, serta wajib menyampaikan laporan keuangan paling lambat 6 (enam) bulan setelah akhir periode akuntansi.', '',
        '{{kota}}, {{tanggal|tanggal}}', 'Pendiri,', '', '', '{{pendiri}}') }
  ];

  // Seed / restore built-ins — call inside DB.write
  function seed(DB, only) {
    let n = 0;
    BUILTINS.filter((t) => !only || t.code === only).forEach((t) => {
      const row = { code: t.code, name: t.name, kind: t.kind, nature: t.nature, services: t.services, action: t.action, paper: JSON.stringify(t.paper), fields: JSON.stringify(t.fields), body: t.body, builtin: 1, active: 1, updated_at: F().nowStamp() };
      const ex = DB.get('SELECT id FROM akta_templates WHERE code=?', [t.code]);
      if (ex && only) { DB.update('akta_templates', ex.id, row); n++; } else if (!ex) { DB.insert('akta_templates', row); n++; }
    });
    return n;
  }
  function load(row) { if (!row) return null; return Object.assign({}, row, { paper: Object.assign({}, NK.paper ? NK.paper.DEFAULT_DEED : {}, JSON.parse(row.paper || '{}')), fields: JSON.parse(row.fields || '[]') }); }
  function columns(spec) { return String(spec || '').split(';').map((c) => c.trim()).filter(Boolean).map((c) => { const [name, type] = c.split(':'); const m = (type || 'text').match(/^select\((.*)\)$/); return { name: name.trim(), type: m ? 'select' : (type || 'text').trim(), options: m ? m[1].split('|') : null }; }); }

  NK.tpl = { render, evalExpr, FILTERS, PARTIALS, BUILTINS, seed, load, columns, parse: parseFull };
})();
