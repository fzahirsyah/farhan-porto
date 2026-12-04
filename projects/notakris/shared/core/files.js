/* NotaKris — file handling: pick, compress (images → JPEG ≤ 1600 px), size limit, store & open. */
(function () {
  const NK = (window.NK = window.NK || {});
  const MAX = 2 * 1024 * 1024; // 2 MB per file (stored inside SQLite)

  function pick(accept) {
    return new Promise((res) => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = accept || 'image/*,application/pdf';
      i.onchange = () => res(i.files[0] || null); i.click();
    });
  }

  function loadImage(file) {
    return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => rej(new Error('Gambar tidak bisa dibaca')); img.src = URL.createObjectURL(file); });
  }
  function canvasBlob(canvas, q) { return new Promise((res) => canvas.toBlob(res, 'image/jpeg', q)); }

  /* Returns {bytes, mime, size, filename}. Images are resized/compressed; other files must already be ≤ 2 MB. */
  async function prepare(file) {
    if (!file) return null;
    if (/^image\//.test(file.type) && !/svg/.test(file.type)) {
      const img = await loadImage(file);
      let w = img.naturalWidth, h = img.naturalHeight; const lim = 1600;
      if (Math.max(w, h) > lim) { const r = lim / Math.max(w, h); w = Math.round(w * r); h = Math.round(h * r); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
      let q = 0.82, blob = await canvasBlob(c, q);
      while (blob.size > MAX && q > 0.35) { q -= 0.12; blob = await canvasBlob(c, q); }
      if (blob.size > MAX) throw new Error('Gambar terlalu besar walau sudah dikompresi.');
      return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg', size: blob.size, filename: file.name.replace(/\.\w+$/, '') + '.jpg' };
    }
    if (file.size > MAX) throw new Error('File melebihi 2 MB. Kompres PDF terlebih dahulu.');
    return { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type || 'application/octet-stream', size: file.size, filename: file.name };
  }

  // Must be called inside DB.write
  function store(prep, meta) {
    return NK.db.insert('documents', Object.assign({
      name: meta.name || prep.filename, filename: prep.filename, mime: prep.mime, size: prep.size, data: prep.bytes,
      uploaded_by: meta.uploaded_by || 'kantor', uploaded_at: NK.fmt.nowStamp(), status: meta.status || 'diterima'
    }, { client_id: meta.client_id || null, job_id: meta.job_id || null, checklist_id: meta.checklist_id || null, ocr_json: meta.ocr_json || null, note: meta.note || null }));
  }

  function open(docId) {
    const d = NK.db.get('SELECT filename,mime,data FROM documents WHERE id=?', [docId]);
    if (!d || !d.data) { NK.ui.toast('File tidak tersedia (data demo tanpa lampiran)', 'err'); return; }
    const url = URL.createObjectURL(new Blob([d.data], { type: d.mime }));
    const w = window.open(url, '_blank');
    if (!w) { const a = document.createElement('a'); a.href = url; a.download = d.filename; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const sizeTxt = (n) => (n ? (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB') : '');

  NK.files = { pick, prepare, store, open, sizeTxt, MAX };
})();
