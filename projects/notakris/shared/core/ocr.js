/* NotaKris — on-device KTP reading. Tesseract.js is loaded from a CDN only when first needed (the browser blocks
   loading local worker/WASM files from file://). The photo never leaves the device; only the library and the
   Indonesian language model are downloaded. Without internet, read() rejects and the caller falls back to manual entry. */
(function () {
  const NK = (window.NK = window.NK || {});
  const LIB = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let loading = null, worker = null;

  function loadLib() {
    if (window.Tesseract) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = LIB; s.async = true;
      const t = setTimeout(() => rej(new Error('waktu habis memuat pustaka OCR')), 20000);
      s.onload = () => { clearTimeout(t); res(); }; s.onerror = () => { clearTimeout(t); loading = null; rej(new Error('pustaka OCR tidak dapat dimuat — periksa koneksi internet')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  async function read(blob, onStatus) {
    const st = onStatus || (() => {});
    st('Memuat pustaka OCR…'); await loadLib();
    if (!worker) {
      st('Memuat model bahasa Indonesia…');
      const logger = (m) => { if (m.status) st(({ 'loading tesseract core': 'Memuat mesin OCR', 'loading language traineddata': 'Mengunduh model bahasa', 'initializing api': 'Menyiapkan', 'recognizing text': 'Membaca teks' }[m.status] || m.status) + (m.progress ? ' ' + Math.round(m.progress * 100) + '%' : '') + '…'); };
      worker = await Promise.race([window.Tesseract.createWorker('ind', 1, { logger }), new Promise((_, rej) => setTimeout(() => rej(new Error('waktu habis memuat model bahasa')), 60000))]);
    }
    st('Membaca teks…');
    const r = await worker.recognize(blob);
    return r.data.text || '';
  }

  const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MEI: 5, JUN: 6, JUL: 7, AGU: 8, AGS: 8, SEP: 9, OKT: 10, NOV: 11, DES: 12 };
  /* Heuristic parser for Indonesian e-KTP text. Returns {nik, name, birth_place, birth_date, gender, address, raw}. */
  function parseKTP(text) {
    const raw = String(text || '');
    const lines = raw.split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const after = (re) => { for (let i = 0; i < lines.length; i++) { if (re.test(lines[i])) { const v = lines[i].replace(re, '').replace(/^[\s:;.=\-]+/, '').trim(); return v || (lines[i + 1] || ''); } } return ''; };
    const out = { raw };
    const digits = raw.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[Ss](?=\d)/g, '5').replace(/[Bb](?=\d)/g, '8');
    const nik = digits.match(/\b\d{16}\b/) || digits.replace(/\s/g, '').match(/\d{16}/); if (nik) out.nik = nik[0];
    const name = after(/^nama\b/i); if (name) out.name = name.replace(/[^A-Za-z.,' ]/g, '').trim().toUpperCase();
    const ttl = after(/^tempat\s*\/?\s*tgl\.?\s*lahir|^tempat.*lahir/i);
    if (ttl) {
      const m = ttl.match(/^([A-Za-z .]+)[,\s]+(\d{1,2})[-\s./]+(\d{1,2}|[A-Za-z]{3})[-\s./]+(\d{4})/);
      if (m) { out.birth_place = m[1].trim().toUpperCase(); const mo = /\d/.test(m[3]) ? Number(m[3]) : MON[m[3].toUpperCase()]; if (mo) out.birth_date = `${m[4]}-${String(mo).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`; }
      else out.birth_place = ttl.split(',')[0].trim().toUpperCase();
    }
    if (/PEREMPUAN/i.test(raw)) out.gender = 'P'; else if (/LAKI/i.test(raw)) out.gender = 'L';
    const addr = after(/^alamat\b/i); const rt = after(/^rt\s*\/?\s*rw/i); const kel = after(/^kel\s*\/?\s*desa/i); const kec = after(/^kecamatan/i);
    out.address = [addr, rt ? 'RT/RW ' + rt.replace(/[^\d/]/g, '') : '', kel ? 'Kel. ' + kel : '', kec ? 'Kec. ' + kec : ''].filter(Boolean).join(', ');
    return out;
  }

  NK.ocr = { read, parseKTP, LIB };
})();
