// Route /api/pa-share/... cho bác sĩ/điều dưỡng (bên XEM): tóm tắt từ phòng khám khác, xin xem hồ sơ đầy đủ, khẩn cấp, nhập vào bệnh án.
// Mọi quyết định đồng ý, lượt khám mở, nhật ký nằm ở nền tảng (ctx.platform.services.patients.share); ở đây chỉ kiểm tra quyền xem lượt khám.
const { setting, resolvePatient, patientIds } = require('../pa/common');
const { IMPORT_MARK, localDay } = require('./service');

const MED = ['doctor', 'nurse'];

module.exports = function routes(r, ctx) {
  const { db } = ctx;
  const share = () => ctx.platform?.services?.patients?.share || null;
  const lg = (q, k, d) => q.legal?.patient_share?.[k] ?? d;
  const enabled = () => setting(db, 'patientapp.share_enabled') !== '0';
  const needEnabled = (q) => { if (!enabled()) q.fail(403, 'Phòng khám đã tắt chia sẻ hồ sơ giữa các phòng khám (Cài đặt app bệnh nhân)', { share_disabled: true }); };
  const needPlatform = (q) => share() || q.fail(503, 'Cần chạy chế độ nền tảng để chia sẻ giữa các phòng khám');
  const viewerOf = (q) => ({ id: q.user.id, name: q.user.full_name, role: q.user.roles.includes('doctor') ? 'doctor' : 'nurse' });
  const enc = (v) => (v == null || v === '' ? null : ctx.crypto.encField(String(v)));

  // Lượt khám còn "mở" để xem: đang chờ/đang khám (trong ngày đăng ký, cộng 12 giờ dự phòng qua đêm) hoặc đã xong chưa quá N giờ.
  function windowOf(q, v) {
    const t = (s) => { const x = Date.parse(String(s ?? '').replace(' ', 'T')); return Number.isNaN(x) ? null : x; };
    const hours = Number(lg(q, 'summary_hours_after_visit', 24));
    let until = null;
    if (v.status === 'waiting' || v.status === 'examining') {
      const reg = t(v.registered_at);
      if (reg != null) { const d = new Date(reg); until = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() + 36 * 3600e3; }
    } else if (v.status === 'done') {
      const f = t(v.finished_at) ?? t(v.registered_at);
      if (f != null) until = f + hours * 3600e3;
    }
    return { open: until != null && until > Date.now(), open_until: until != null ? new Date(until).toISOString() : null };
  }
  // Quyền xem lượt khám: bác sĩ của lượt khám, hoặc bác sĩ/điều dưỡng cùng chi nhánh khi lượt khám đang mở.
  function visitFor(q, id, { needOpen = true } = {}) {
    const v = db.get('SELECT * FROM visits WHERE id = ?', Number(id));
    if (!v) q.fail(404, 'Không thấy lượt khám');
    const e = db.get('SELECT doctor_id FROM clinical_encounters WHERE visit_id = ?', v.id);
    const mine = v.doctor_id === q.user.id || e?.doctor_id === q.user.id;
    const live = v.status === 'waiting' || v.status === 'examining';
    const sameBranch = (v.branch_id ?? 1) === (q.user.branch_id ?? 1);
    if (!mine && !(sameBranch && live)) q.fail(403, 'Chỉ bác sĩ của lượt khám, hoặc bác sĩ/điều dưỡng cùng chi nhánh khi lượt khám đang mở, được xem thông tin từ phòng khám khác');
    const p = resolvePatient(db, v.patient_id);
    if (!p) q.fail(404, 'Không thấy bệnh nhân');
    const w = windowOf(q, v);
    if (needOpen && !w.open) q.fail(409, 'Lượt khám đã đóng quá thời hạn xem thông tin từ phòng khám khác', { visit_closed: true });
    return { v, p, visit: { id: v.id, code: v.code, status: v.status, open: w.open, open_until: w.open_until }, ids: patientIds(db, p.id) };
  }
  const base = (q, f) => ({ viewerTenant: ctx.platform.code, viewerUser: viewerOf(q), patientId: f.p.id, patientIds: f.ids, visit: f.visit });
  const imported = (ids) => {
    const inIds = ids.map(() => '?').join(',');
    return {
      meds: db.all(`SELECT id, source_tenant, source_name, name, active_ingredient, since, until, status, imported_at FROM pa_external_meds WHERE patient_id IN (${inIds}) ORDER BY id DESC`, ...ids),
      conditions: db.all(`SELECT id, source_tenant, source_name, icd, name, status, imported_at FROM pa_external_conditions WHERE patient_id IN (${inIds}) ORDER BY id DESC`, ...ids),
    };
  };
  const sourcesOf = (res) => (res?.sources || []).map(s => s.tenant_code);

  // Trạng thái khung "Từ phòng khám khác" ở màn hình khám.
  r.get('/api/pa-share/visits/:visitId/external', MED, (q) => {
    const f = visitFor(q, q.params.visitId, { needOpen: false });
    if (!enabled()) return { enabled: false, visit: f.visit };
    const pid = f.p.id;
    const sh = share();
    if (!sh) return { enabled: true, platform: false, visit: f.visit, linked: false, patient_id: pid };
    if (!f.visit.open) return { enabled: true, platform: true, visit: f.visit, patient_id: pid, open: false, linked: null, imported: imported(f.ids) };
    const res = sh.summaryFor(base(q, f));
    if (res?.consent && res.sources?.length) q.audit('external_view', 'patient_record', f.p.id, { what: 'summary', basis: res.basis, sources: sourcesOf(res), visit_id: f.v.id });
    return { enabled: true, platform: true, open: true, visit: f.visit, patient_id: pid, ...res, requests: sh.requestsFor?.({ viewerTenant: ctx.platform.code, visitId: f.v.id }) || [], imported: imported(f.ids) };
  });

  // Xin bệnh nhân đồng ý xem tóm tắt (scope 'summary') hoặc xin xem hồ sơ đầy đủ một lần (scope 'full').
  r.post('/api/pa-share/visits/:visitId/request', MED, (q) => {
    needEnabled(q); needPlatform(q);
    const f = visitFor(q, q.params.visitId);
    const scope = q.body.scope === 'full' ? 'full' : q.body.scope === 'summary' ? 'summary' : q.fail(400, 'Mức xin xem: summary | full', { field: 'scope' });
    const reason = String(q.body.reason ?? '').trim();
    if (scope === 'full' && reason.length < 5) q.fail(400, 'Ghi lý do cần xem hồ sơ đầy đủ (ít nhất 5 ký tự)', { field: 'reason' });
    const res = share().requestAccess({ ...base(q, f), visitId: f.v.id, visitCode: f.v.code, scope, sourceTenant: q.body.source_tenant || null, reason: reason.slice(0, 500) });
    q.audit('external_request', 'patient_record', f.p.id, { scope, request_id: res.request_id, visit_id: f.v.id });
    return res;
  });

  r.get('/api/pa-share/requests/:id', MED, (q) => {
    needPlatform(q);
    const st = share().requestStatus({ viewerTenant: ctx.platform.code, requestId: Number(q.params.id) });
    if (!st) q.fail(404, 'Không thấy yêu cầu');
    return st;
  });

  // Xem hồ sơ đầy đủ sau khi bệnh nhân duyệt (hiệu lực 4 giờ). Chỉ người đã gửi yêu cầu.
  r.get('/api/pa-share/requests/:id/record', MED, (q) => {
    needEnabled(q); needPlatform(q);
    const res = share().fullRecord({ viewerTenant: ctx.platform.code, viewerUser: viewerOf(q), requestId: Number(q.params.id) });
    q.audit('external_view', 'patient_record', null, { what: 'full', request_id: Number(q.params.id), sources: (res.sources || []).map(s => s.tenant_code) });
    return res;
  });

  // Khẩn cấp (phá kính liên phòng khám): quyền clinical.break_glass + lý do. Báo ngay cho bệnh nhân.
  r.post('/api/pa-share/visits/:visitId/emergency', ['perm:clinical.break_glass'], (q) => {
    needEnabled(q); needPlatform(q);
    const f = visitFor(q, q.params.visitId);
    const reason = String(q.body.reason ?? '').trim();
    const min = Number(lg(q, 'emergency_min_reason', 10));
    if (reason.length < min) q.fail(400, `Cần ghi lý do khẩn cấp (ít nhất ${min} ký tự)`, { field: 'reason' });
    const res = share().emergency({ ...base(q, f), visitId: f.v.id, visitCode: f.v.code, reason: reason.slice(0, 500) });
    q.audit('external_emergency', 'patient_record', f.p.id, { level: 'high', reason: reason.slice(0, 300), visit_id: f.v.id, sources: sourcesOf(res) });
    return res;
  });

  // Nhập mục đã chọn từ tóm tắt vào bệnh án: dị ứng -> patients.allergy; thuốc -> pa_external_meds; bệnh mạn -> pa_external_conditions.
  r.post('/api/pa-share/visits/:visitId/import', ['doctor'], (q) => {
    needEnabled(q); needPlatform(q);
    const f = visitFor(q, q.params.visitId);
    const items = Array.isArray(q.body.items) ? q.body.items.slice(0, 60) : [];
    if (!items.length) q.fail(400, 'Chọn ít nhất một mục để nhập', { field: 'items' });
    let res;
    if (q.body.emergency === true) {
      if (!q.user.can('clinical.break_glass')) q.fail(403, 'Không có quyền truy cập khẩn cấp');
      const reason = String(q.body.reason ?? '').trim();
      if (reason.length < Number(lg(q, 'emergency_min_reason', 10))) q.fail(400, 'Cần ghi lý do khẩn cấp', { field: 'reason' });
      res = share().emergency({ ...base(q, f), visitId: f.v.id, visitCode: f.v.code, reason: reason.slice(0, 500) });
    } else res = share().summaryFor(base(q, f));
    if (!res?.consent && !res?.sources) q.fail(403, 'Bệnh nhân chưa đồng ý chia sẻ tóm tắt cho phòng khám này');
    const today = localDay(), now = new Date().toISOString();
    const done = { allergy: 0, med: 0, chronic: 0 }, skipped = [];
    db.tx(() => {
      for (const it of items) {
        const src = (res.sources || []).find(s => s.tenant_code === String(it.source ?? '').toUpperCase());
        const k = String(it.key ?? '');
        const hit = src && [...(src.allergies || []), ...(src.chronic || []), ...(src.meds || [])].find(x => x.key === k);
        if (!hit) { skipped.push({ source: it.source, key: k, reason: 'Không còn trong tóm tắt (hoặc không được chia sẻ)' }); continue; }
        if (k.startsWith('allergy:')) {
          const cur = db.get('SELECT allergy FROM patients WHERE id = ?', f.p.id)?.allergy || '';
          if (cur.toLowerCase().includes(hit.text.toLowerCase())) { skipped.push({ source: src.tenant_code, key: k, reason: 'Đã có trong hồ sơ' }); continue; }
          db.run('UPDATE patients SET allergy = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', (cur ? cur + '\n' : '') + `${IMPORT_MARK}${src.clinic} ngày ${today}] ${hit.text}`, f.p.id);
          done.allergy++;
        } else if (k.startsWith('med:')) {
          if (db.all("SELECT name FROM pa_external_meds WHERE patient_id = ? AND source_tenant = ? AND status = 'active'", f.p.id, src.tenant_code).some(m => String(m.name).toLowerCase() === String(hit.name).toLowerCase())) { skipped.push({ source: src.tenant_code, key: k, reason: 'Đã nhập' }); continue; }
          db.run(`INSERT INTO pa_external_meds(patient_id, source_tenant, source_name, name, active_ingredient, dose, frequency, since, until, as_of, visit_id, imported_at, imported_by, imported_by_name)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, f.p.id, src.tenant_code, src.clinic, enc(hit.name), enc(hit.active_ingredient), enc(hit.dose), enc(hit.frequency), hit.since, hit.until, src.as_of, f.v.id, now, q.user.id, q.user.full_name);
          done.med++;
        } else if (k.startsWith('chronic:')) {
          db.run('INSERT INTO pa_external_conditions(patient_id, source_tenant, source_name, icd, name, as_of, visit_id, imported_at, imported_by, imported_by_name) VALUES (?,?,?,?,?,?,?,?,?,?)',
            f.p.id, src.tenant_code, src.clinic, hit.icd, enc(hit.name), src.as_of, f.v.id, now, q.user.id, q.user.full_name);
          done.chronic++;
        } else skipped.push({ source: src.tenant_code, key: k, reason: 'Mục này không nhập được vào bệnh án' });
      }
    });
    const total = done.allergy + done.med + done.chronic;
    if (total) {
      share().logImport({ ...base(q, f), visitRef: f.v.code, items: done, reason: q.body.emergency === true ? 'emergency' : null });
      q.audit('external_import', 'patient_record', f.p.id, { visit_id: f.v.id, ...done });
    }
    return { ok: true, imported: total, detail: done, skipped };
  });

  // ---- Thuốc ngoài đã nhập ----
  const patientFor = (q, id) => {
    const p = resolvePatient(db, id);
    if (!p) q.fail(404, 'Không thấy bệnh nhân');
    if (!q.scope.has(p.branch_id ?? 1, 'records')) q.fail(403, 'Bệnh nhân ngoài phạm vi của bạn');
    return p;
  };
  r.get('/api/pa-share/patients/:id/external-meds', MED, (q) => {
    const p = patientFor(q, q.params.id);
    return imported(patientIds(db, p.id)).meds;
  });
  r.post('/api/pa-share/patients/:id/external-meds/:medId/stop', ['doctor'], (q) => {
    const p = patientFor(q, q.params.id);
    const ids = patientIds(db, p.id);
    const m = db.get(`SELECT * FROM pa_external_meds WHERE id = ? AND patient_id IN (${ids.map(() => '?').join(',')})`, Number(q.params.medId), ...ids);
    if (!m) q.fail(404, 'Không thấy thuốc');
    if (m.status !== 'active') q.fail(409, 'Thuốc này đã được đánh dấu ngừng');
    db.run("UPDATE pa_external_meds SET status = 'stopped', stopped_at = ?, stopped_by = ?, stop_reason = ? WHERE id = ?", new Date().toISOString(), q.user.id, String(q.body.reason ?? '').trim().slice(0, 200) || null, m.id);
    q.audit('external_med_stop', 'pa_external_med', m.id, { patient_id: p.id });
    return { ok: true };
  });
};
