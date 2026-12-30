// Mô-đun nền tảng "patient_records": hồ sơ khám và kết quả cho app bệnh nhân (/api/patient/records, /api/patient/results).
// Không chép bệnh án lên nền tảng: gọi dịch vụ ctx.services.pa_records của từng phòng khám qua pctx.patient (modules/pa_records.js).
// patient_id LUÔN lấy từ pa_links của hồ sơ người thuộc tài khoản đang đăng nhập (profileFromQ kiểm tra chủ sở hữu), không nhận từ trình duyệt.
const KINDS = new Set(['lab', 'imaging', 'ext_lab', 'ext_imaging']);

function routes(pr, pctx) {
  const { fail } = pctx;
  const PT = () => pctx.patient;
  const svc = (s) => { if (!s.pa_records) fail(501, 'Phòng khám chưa hỗ trợ xem hồ sơ trên app'); return s.pa_records; };
  const num = (v, label) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) fail(400, `${label} không hợp lệ`); return n; };
  // Hồ sơ người đang chọn + liên kết với phòng khám :code (phải là của chính tài khoản)
  const own = (q, code) => {
    const profile = PT().profileFromQ(q);
    const link = PT().linkFor(profile.id, String(code).toUpperCase());
    if (!link) fail(404, 'Hồ sơ này chưa liên kết với phòng khám đó');
    return { profile, link };
  };
  const who = (q, profile) => ({ accountId: q.patient.id, profileId: profile.id });
  const fileUrl = (code, kind, id, fileId, profileId) => `/api/patient/results/${code}/${kind}/${id}/files/${fileId}?profile_id=${profileId}`;
  const byDate = (key) => (a, b) => String(b[key] ?? '').localeCompare(String(a[key] ?? '')) || (b.id ?? 0) - (a.id ?? 0);

  pr.get('/api/patient/records', 'patient', (q) => {
    const profile = PT().profileFromQ(q), o = who(q, profile);
    const { items, errors } = PT().gather(profile.id, (s, l) => svc(s).visits({ ...o, patientId: l.patient_id }));
    return { items: items.sort(byDate('date')), errors };
  });
  pr.get('/api/patient/records/:code/journey', 'patient', (q) => {
    const { profile, link } = own(q, q.params.code);
    const j = PT().callTenant(link.tenant_code, (s) => svc(s).journey({
      ...who(q, profile), patientId: link.patient_id,
      from: q.query.from, to: q.query.to, cursor: q.query.cursor, limit: q.query.limit,
    }));
    return { ...j, tenant_code: link.tenant_code, tenant_name: link.tenant_name };
  });
  pr.get('/api/patient/records/:code/visits/:id', 'patient', (q) => {
    const { profile, link } = own(q, q.params.code), id = num(q.params.id, 'Mã lượt khám');
    const v = PT().callTenant(link.tenant_code, (s) => svc(s).visit({ ...who(q, profile), patientId: link.patient_id, visitId: id }));
    return { ...v, tenant_code: link.tenant_code, tenant_name: link.tenant_name };
  });
  pr.get('/api/patient/results', 'patient', (q) => {
    const profile = PT().profileFromQ(q), o = who(q, profile);
    const { items, errors } = PT().gather(profile.id, (s, l) => svc(s).results({ ...o, patientId: l.patient_id }));
    return { items: items.sort(byDate('approved_at')), errors };
  });
  pr.get('/api/patient/results/:code/:kind/:id', 'patient', (q) => {
    const { profile, link } = own(q, q.params.code), kind = q.params.kind;
    if (!KINDS.has(kind)) fail(404, 'Không thấy kết quả');
    const id = num(q.params.id, 'Mã kết quả');
    const r = PT().callTenant(link.tenant_code, (s) => svc(s).result({ ...who(q, profile), patientId: link.patient_id, kind, id }));
    const url = (f) => ({ ...f, url: fileUrl(link.tenant_code, kind, id, f.id, profile.id) });
    return { ...r, series: r.series.map(s => ({ ...s, files: s.files.map(url) })), documents: r.documents.map(url), tenant_code: link.tenant_code, tenant_name: link.tenant_name };
  });
  pr.get('/api/patient/results/:code/:kind/:id/files/:fileId', 'patient', (q) => {
    const { profile, link } = own(q, q.params.code), kind = q.params.kind;
    if (!KINDS.has(kind)) fail(404, 'Không thấy kết quả');
    const id = num(q.params.id, 'Mã kết quả');
    if (!/^\d{1,12}$/.test(q.params.fileId)) fail(400, 'Mã tệp không hợp lệ');
    const f = PT().callTenant(link.tenant_code, (s) => svc(s).file({ ...who(q, profile), patientId: link.patient_id, kind, id, fileId: q.params.fileId }));
    return q.file(f.buffer, f.mime, f.name, { inline: true });
  });
}

module.exports = { name: 'patient_records', migrate() {}, routes };
