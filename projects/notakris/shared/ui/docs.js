/* NotaKris — business documents (penawaran, invoice, kwitansi, PO, slip gaji) laid out on real A4 sheets
   (kwitansi: half A4 landscape by default). Long tables continue on the next page with a short header.
   Preview and PDF come from the same sheets (NK.paper), so they match page for page.
   doc = { kind:'standard'|'kwitansi', title, no, meta:[[k,v]], to:{label, lines:[]}, head:[...], rows:[[...]], numCols:[idx],
           colW:[%], totals:[[label, value, bold]], terbilang, notes:[], sign:{city,date,name,title}, stamp, meterai, kw:{from,amount,for,method}, paper } */
(function () {
  const NK = (window.NK = window.NK || {});
  const esc = (s) => NK.fmt.esc(s);
  function office() { return NK.db.get('SELECT * FROM office WHERE id=1') || {}; }

  function headHTML(doc, o, cont, page) {
    return `<div class="dv-head"><div><b class="dv-name">${esc(o.notary_name || o.name || '')}${o.notary_title ? ', ' + esc(o.notary_title) : ''}</b>
      ${cont ? '' : `<div>${esc(o.roles || 'Notaris')}${o.wilayah ? ' · ' + esc(o.wilayah) : ''}</div><div>${esc([o.address, o.city].filter(Boolean).join(', '))}</div>
      <div>${esc([o.phone, o.email].filter(Boolean).join(' · '))}${o.npwp ? ' · NPWP ' + esc(o.npwp) : ''}</div>`}</div>
      <div class="dv-title"><b>${esc(doc.title)}</b><div>${esc(doc.no || '')}</div>${cont ? `<div class="dv-cont">lanjutan · hal. ${page}</div>` : ''}</div></div>`;
  }
  function signHTML(doc, o) {
    if (!doc.sign) return '';
    return `<div class="dv-sign">${esc(doc.sign.city || o.city || '')}, ${NK.fmt.tgl(doc.sign.date || NK.fmt.today(), 'long')}<br>${esc(doc.sign.title || '')}
      ${doc.meterai ? '<div class="dv-meterai">e-Meterai<br>Rp 10.000</div>' : '<div class="dv-space"></div>'}<b>${esc(doc.sign.name || o.notary_name || '')}</b></div>`;
  }

  function build(doc) {
    const o = office(); const P = NK.paper;
    const paper = doc.paper || (doc.kind === 'kwitansi' ? NK.db.setting('kertas_kwitansi', 'A5L') || 'A5L' : NK.db.setting('kertas_dokumen', 'A4') || 'A4');
    const margins = doc.kind === 'kwitansi' ? { top: 12, right: 14, bottom: 12, left: 14 } : { top: 16, right: 16, bottom: 16, left: 18 };
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-30000px;top:0;visibility:hidden'; document.body.appendChild(host);
    const pages = []; let c, tbody;
    const fits = () => c.scrollHeight <= c.clientHeight + 1;
    const nc = new Set(doc.numCols || []);
    const tableHTML = () => `<table class="dv-items"><colgroup>${(doc.colW || doc.head.map((h, i) => (i === 0 && /^no$/i.test(h) ? 6 : /^qty|jml$/i.test(h) ? 8 : nc.has(i) ? (i === doc.head.length - 1 ? 18 : 16) : ''))).map((w) => `<col${w ? ` style="width:${w}%"` : ''}>`).join('')}</colgroup>
      <thead><tr>${doc.head.map((h, i) => `<th class="${nc.has(i) ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody></tbody></table>`;
    const newPage = (cont) => {
      const sh = P.sheet(paper, margins, 'biz'); host.appendChild(sh); pages.push(sh); c = sh.firstChild;
      c.innerHTML = headHTML(doc, o, cont, pages.length);
      if (!cont && doc.kind !== 'kwitansi') c.insertAdjacentHTML('beforeend', `<div class="dv-meta"><div>${doc.to ? `<div class="dv-lbl">${esc(doc.to.label || 'Kepada')}</div>${doc.to.lines.filter(Boolean).map((l, i) => (i ? `<div>${esc(l)}</div>` : `<b>${esc(l)}</b>`)).join('')}` : ''}</div>
        <table>${(doc.meta || []).map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</table></div>`);
      tbody = null;
    };
    const addBlock = (html) => { c.insertAdjacentHTML('beforeend', html); if (!fits() && c.children.length > 2) { c.lastElementChild.remove(); newPage(true); c.insertAdjacentHTML('beforeend', html); } };
    newPage(false);
    if (doc.kind === 'kwitansi') {
      const k = doc.kw;
      c.insertAdjacentHTML('beforeend', `<table class="dv-kw"><tr><td>Telah terima dari</td><td>:</td><td><b>${esc(k.from)}</b></td></tr>
        <tr><td>Uang sejumlah</td><td>:</td><td><i class="dv-wordsbox">${esc(NK.fmt.terbilangRupiah(k.amount))}</i></td></tr>
        <tr><td>Untuk pembayaran</td><td>:</td><td>${esc(k.for)}</td></tr><tr><td>Cara bayar</td><td>:</td><td>${esc(k.method || '-')}</td></tr></table>
        <div class="dv-foot"><div><div class="dv-amount">${esc(NK.fmt.rp(k.amount))}</div>${(doc.notes || []).map((n) => `<div class="dv-notes">${esc(n)}</div>`).join('')}</div>${signHTML(doc, o)}</div>`);
    } else {
      (doc.rows || []).forEach((r) => {
        const tr = `<tr>${r.map((v, i) => `<td class="${nc.has(i) ? 'num' : ''}">${esc(v)}</td>`).join('')}</tr>`;
        if (!tbody) { c.insertAdjacentHTML('beforeend', tableHTML()); tbody = c.querySelector('.dv-items:last-of-type tbody'); }
        tbody.insertAdjacentHTML('beforeend', tr);
        if (!fits() && tbody.children.length > 1) { tbody.lastElementChild.remove(); newPage(true); c.insertAdjacentHTML('beforeend', tableHTML()); tbody = c.querySelector('.dv-items:last-of-type tbody'); tbody.insertAdjacentHTML('beforeend', tr); }
      });
      if (doc.totals && doc.totals.length) addBlock(`<table class="dv-tot">${doc.totals.map(([k, v, b]) => `<tr class="${b ? 'b' : ''}"><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`);
      if (doc.terbilang) addBlock(`<div class="dv-words">Terbilang: <i>${esc(doc.terbilang)}</i></div>`);
      addBlock(`<div class="dv-foot"><div class="dv-notes">${(doc.notes || []).map((n) => `<div>${esc(n)}</div>`).join('')}</div>${signHTML(doc, o)}</div>`);
    }
    if (doc.stamp) pages[pages.length - 1].insertAdjacentHTML('beforeend', `<div class="dv-stamp" data-pdf-stamp="16">${esc(doc.stamp)}</div>`);
    pages.forEach((p) => host.removeChild(p)); host.remove();
    return pages;
  }

  const fname = (doc) => NK.exp.fileName(doc.title + ' ' + (doc.no || ''), 'pdf');
  async function pdf(doc, filename) { await NK.paper.toPdf(build(doc), filename || fname(doc)); }
  function html(doc) { const d = document.createElement('div'); build(doc).forEach((p) => d.appendChild(p)); return d.innerHTML; }

  function show(doc, filename) {
    let v = document.querySelector('.docview');
    if (!v) { v = document.createElement('div'); v.className = 'docview'; document.body.appendChild(v); }
    v.innerHTML = `<div class="dv-wrap"><div class="dv-bar no-print"><b>${esc(doc.title)} ${esc(doc.no || '')}</b><span class="spacer"></span><button class="btn" data-dv="pdf">⬇ PDF</button><button class="btn" data-dv="print">Cetak</button><button class="btn primary" data-dv="close">Tutup</button></div><div class="dv-view"></div></div>`;
    v.classList.add('open'); document.body.classList.add('dv-open');
    const pages = build(doc);
    const paperKey = Object.keys(NK.paper.SIZES).find((k) => String(NK.paper.SIZES[k]) === [pages[0].dataset.w, pages[0].dataset.h].join(','));
    NK.paper.viewer(v.querySelector('.dv-view'), pages, { label: NK.paper.SIZE_LABEL[paperKey] || '' });
    v.onclick = (e) => { const b = e.target.closest('[data-dv]'); if (!b) return; if (b.dataset.dv === 'pdf') NK.paper.toPdf(pages, filename || fname(doc)); else if (b.dataset.dv === 'print') window.print(); else close(); };
  }
  function close() { const v = document.querySelector('.docview'); if (v) v.classList.remove('open'); document.body.classList.remove('dv-open'); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('.docview.open')) { e.stopImmediatePropagation(); close(); } }, true);

  NK.docs = { build, html, pdf, show, close };
})();
