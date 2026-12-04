/* NotaKris — jobs: create from service templates, stages, steps, workload & assignment suggestions. */
(function () {
  const NK = (window.NK = window.NK || {});
  const F = NK.fmt;

  const STAGES = [['draft', 'Draft akta'], ['ttd', 'Tanda tangan'], ['instansi', 'Proses instansi'], ['selesai', 'Selesai']];
  const STAGE_LABEL = Object.fromEntries(STAGES.concat([['batal', 'Batal']]));
  const CAT = { N: 'Notaris', P: 'PPAT', U: 'Pengurusan', K: 'Keuangan' };
  const CAT_ROLES = { N: ['staf'], P: ['staf_ppat'], U: ['kurir', 'staf_ppat'], K: ['keuangan'] }; // the notary is never auto-suggested

  // Must be called inside DB.write. o: {service_id, client_id, company_id, title, subtitle, pic_user_id, due_date, value, notes}
  function create(o) {
    const DB = NK.db;
    const s = DB.get('SELECT * FROM services WHERE id=?', [o.service_id]);
    if (!s) throw new Error('Layanan tidak ditemukan');
    const today = F.today();
    const id = DB.insert('jobs', {
      no: NK.num.next('JOB', today).no, service_id: s.id, title: o.title || s.name, subtitle: o.subtitle || null, category: s.category,
      client_id: o.client_id || null, company_id: o.company_id || null, stage: 'draft', pic_user_id: o.pic_user_id || null,
      due_date: o.due_date || F.addDays(today, s.sla_days || 14), value: o.value || s.default_fee || 0, created_at: F.nowStamp(), notes: o.notes || null
    });
    JSON.parse(s.steps).forEach((name, i) => DB.insert('job_steps', { job_id: id, seq: i + 1, name }));
    JSON.parse(s.checklist).forEach(([name, req, up, ocr]) => DB.insert('job_checklist', { job_id: id, name, required: req, client_upload: up, ocr: ocr || 0, done: 0 }));
    DB.log('membuat pekerjaan', 'jobs', id, (o.title || s.name) + (o.subtitle ? ' — ' + o.subtitle : ''));
    if (o.pic_user_id) notifyAssigned(id, o.pic_user_id);
    return id;
  }

  function notifyAssigned(jobId, userId) {
    const j = NK.db.get('SELECT title,subtitle FROM jobs WHERE id=?', [jobId]);
    NK.db.notify('kantor', 'Pekerjaan ditugaskan kepada Anda', j.title + (j.subtitle ? ' — ' + j.subtitle : ''), { user_id: userId, link: '#/pekerjaan/' + jobId });
  }

  function load(userId) {
    return NK.db.val("SELECT COUNT(*) FROM jobs WHERE pic_user_id=? AND stage NOT IN ('selesai','batal')", [userId]) || 0;
  }
  function onLeave(userId, date) {
    return !!NK.db.val("SELECT 1 FROM leaves WHERE user_id=? AND status='disetujui' AND start_date<=? AND end_date>=?", [userId, date || F.today(), date || F.today()]);
  }
  // Staff who fit the job category, lowest workload ratio first, not on leave today.
  function suggest(category) {
    const roles = CAT_ROLES[category] || ['staf'];
    return NK.db.all('SELECT * FROM users WHERE active=1').filter((u) => roles.includes(u.role) && !onLeave(u.id))
      .map((u) => Object.assign(u, { load: load(u.id) }))
      .sort((a, b) => a.load / a.capacity - b.load / b.capacity)[0] || null;
  }

  function progress(jobId) {
    const r = NK.db.get('SELECT COUNT(*) n, SUM(done) d, SUM(required) req, SUM(CASE WHEN required=1 AND done=1 THEN 1 ELSE 0 END) reqd FROM job_checklist WHERE job_id=?', [jobId]);
    return { total: r.n || 0, done: r.d || 0, required: r.req || 0, requiredDone: r.reqd || 0 };
  }
  function currentStep(jobId) {
    return NK.db.get('SELECT * FROM job_steps WHERE job_id=? AND done_date IS NULL ORDER BY seq LIMIT 1', [jobId]);
  }

  NK.jobs = { STAGES, STAGE_LABEL, CAT, create, notifyAssigned, load, onLeave, suggest, progress, currentStep };

  // Working-day arithmetic (Mon–Fri), used for PPATK 3-working-day deadlines
  F.addWorkdays = function (date, n) { let d = F.parse(date); while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; } return F.iso(d); };
})();
