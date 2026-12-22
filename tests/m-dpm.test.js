// Đợt 5, nhóm DPM: app Đọc phim trên điện thoại (/m). Phần thuần (web/src/staff/dp/lib.js) + khung app + các route mà app dựa vào.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { start } = require('./helper');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);
const NOW = Date.parse('2026-12-22T10:00:00Z');
const ago = (min) => new Date(NOW - min * 60000).toISOString().slice(0, 19).replace('T', ' ');   // dạng UTC của SQLite

test('DPM: gộp 2 nguồn, Khẩn -> Ưu tiên -> Thường, chờ lâu trước, đối tác trước khi hòa', async () => {
  const L = await imp('staff/dp/lib.js');
  const ptl = [
    { id: 1, code: 'CD-A', priority: 'routine', modality: 'CT', body_part: 'Sọ não', patient: { full_name: 'A', dob: '1980-01-02' }, waiting_minutes: 10, ready_images: 3 },
    { id: 2, code: 'CD-B', priority: 'stat', modality: 'MR', patient: { full_name: 'B', dob: '1970-05-05' }, waiting_minutes: 5, ready_images: 1 },
    { id: 3, code: 'CD-C', priority: 'urgent', modality: 'CT', patient: { full_name: 'C' }, waiting_minutes: 90, draft_by_me: true },
    { id: 4, code: 'CD-D', priority: 'bogus', modality: 'CT', patient: { full_name: 'D' }, waiting_minutes: 60 },
  ].map((o) => L.fromPtl(o, NOW));
  const inn = L.internalOpen([
    { id: 7, service_name: 'Chụp CT ngực', full_name: 'E', birth_year: 1990, patient_code: 'BN1', created_at: ago(60), report_status: 'pending', studies: 2 },
    { id: 8, service_name: 'X-quang gối', full_name: 'F', patient_code: 'BN2', created_at: ago(300), report_status: 'draft', studies: 0 },
  ], [], NOW);
  const m = L.mergeItems(ptl, inn);
  assert.deepEqual(m.map((x) => x.key), ['ptl:2', 'ptl:3', 'in:8', 'ptl:4', 'in:7', 'ptl:1'], 'Khẩn, Ưu tiên, rồi Thường theo chờ lâu (đối tác trước khi hòa)');
  assert.equal(m[0].priority, 'stat'); assert.equal(L.priorityOf('bogus'), 'routine');
  assert.equal(m.find((x) => x.key === 'ptl:3').draftMine, true);
  assert.deepEqual(L.countBy(m), { all: 6, ptl: 4, in: 2, urgent: 2 });
  assert.equal(L.filterSrc(m, 'in').length, 2); assert.equal(L.filterSrc(m, 'all').length, 6);
  assert.equal(L.waitText(5), '5 phút'); assert.equal(L.waitText(125), '2 giờ 5 phút'); assert.equal(L.waitText(null), '');
  assert.equal(L.waitMinutes(ago(30), NOW), 30);
  assert.match(L.rowSub(m.find((x) => x.key === 'ptl:1')), /Sinh 1980 · CT · Sọ não · 3 ảnh · chờ 10 phút/);
});

test('DPM: nội bộ bỏ chỉ định đã gửi đối tác (trừ ca hủy), ca đã ký, ca chưa có ảnh (trừ nháp)', async () => {
  const L = await imp('staff/dp/lib.js');
  const reports = [
    { id: 1, report_status: 'pending', studies: 1, service_name: 'CT sọ' }, { id: 2, report_status: 'pending', studies: 1, service_name: 'MRI' },
    { id: 3, report_status: 'approved', studies: 1 }, { id: 4, report_status: 'pending', studies: 0 }, { id: 5, report_status: 'draft', studies: 0 }, { id: 6, report_status: 'pending', studies: 2 },
  ];
  const orders = [{ visit_service_id: 2, status: 'sent' }, { visit_service_id: 6, status: 'cancelled' }, { visit_service_id: 1, status: 'completed' }];
  assert.deepEqual(L.sentIds(orders), [2, 1]);
  assert.deepEqual(L.internalOpen(reports, L.sentIds(orders), NOW).map((x) => x.id), [5, 6]);
  assert.equal(L.internalOpen(reports, [], NOW).find((x) => x.id === 5).state, 'draft');
  assert.equal(L.guessModality('Chụp cộng hưởng từ sọ não'), 'MR'); assert.equal(L.guessModality('Siêu âm bụng'), 'US'); assert.equal(L.guessModality('X-quang ngực'), 'CR');
});

test('DPM: kiểm báo cáo trước khi ký: độ dài, nguy kịch cần ghi chú, CCHN, đối chiếu người bệnh', async () => {
  const L = await imp('staff/dp/lib.js');
  const ok = { description: 'Nhu mô não không thấy tổn thương khu trú.', conclusion: 'Chưa thấy bất thường.', critical: false };
  assert.equal(L.checkReport(ok).ok, true);
  assert.ok(L.checkReport({ ...ok, description: 'abc' }).errors.description);
  assert.ok(L.checkReport({ ...ok, description: 'x'.repeat(4001) }).errors.description);
  assert.ok(L.checkReport({ ...ok, conclusion: '' }).errors.conclusion);
  assert.ok(L.checkReport({ ...ok, critical: true, critical_note: '  ' }).errors.critical_note, 'nguy kịch bắt buộc ghi chú');
  assert.ok(L.checkReport({ ...ok, critical: true, critical_note: 'abcd' }).errors.critical_note);
  assert.equal(L.checkReport({ ...ok, critical: true, critical_note: 'Đã gọi BS. Nam 14:05' }).ok, true);
  assert.equal(L.checkReport({ ...ok, critical_note: '' }).ok, true, 'không nguy kịch thì không cần ghi chú');
  const s = L.checkReport(ok, { forSign: true, identityOk: false, licenseNo: '' });
  assert.ok(s.errors.identity && s.errors.license && !s.ok, 'ký: cần CCHN + đối chiếu 2 yếu tố');
  assert.equal(L.checkReport(ok, { forSign: true, identityOk: true, licenseNo: 'CCHN-1' }).ok, true);
  assert.equal(L.checkReport(ok).errors.identity, undefined, 'lưu nháp không đòi đối chiếu');
  // kết luận + phần nguy kịch gộp vào văn bản nội bộ không vượt 2000
  assert.ok(L.checkReport({ ...ok, conclusion: 'k'.repeat(1990), critical: true, critical_note: 'Đã báo BS. Nam' }).errors.conclusion);
});

test('DPM: nguy kịch nội bộ ghi vào đầu kết luận và đọc lại được', async () => {
  const L = await imp('staff/dp/lib.js');
  const p = L.packCritical('Xuất huyết não.', true, 'BS. Nam, 14:05');
  assert.equal(p, "[NGUY KỊCH] Đã báo cho: BS. Nam, 14:05\nXuất huyết não.");
  assert.deepEqual(L.unpackCritical(p), { critical: true, note: 'BS. Nam, 14:05', conclusion: 'Xuất huyết não.' });
  assert.equal(L.packCritical('Bình thường.', false, 'x'), 'Bình thường.');
  assert.deepEqual(L.unpackCritical('Bình thường.'), { critical: false, note: '', conclusion: 'Bình thường.' });
});

test('DPM: chi tiết ca hai nguồn, mẫu báo cáo theo loại chụp, mã băm rút gọn', async () => {
  const L = await imp('staff/dp/lib.js');
  const d = L.ptlDetail({ id: 9, code: 'CD-X', modality: 'CT', body_part: 'Ngực', contrast: 1, priority: 'stat', status: 'in_progress', patient: { full_name: 'Nguyễn A', dob: '1975-03-04', gender: 'male' },
    clinical_info: 'Ho ra máu', safety_note: 'Dị ứng cản quang', can_sign: true, report: { description: 'd', conclusion: 'c', critical: true, critical_note: 'n', return_reason: 'Thiếu mô tả', returned_at: '2026-12-22' } },
  [{ key: 'ct_head', label: 'CT sọ', modality: 'CT', description: 'a', conclusion: 'b' }, { key: 'xr', label: 'XQ', modality: 'XR' }]);
  assert.equal(d.head.year, '1975'); assert.equal(d.head.code, 'CD-X'); assert.equal(d.canSign, true); assert.equal(d.signed, false);
  assert.equal(d.returned, 'Thiếu mô tả'); assert.equal(d.report.critical, true); assert.match(d.title, /CT · Ngực · có cản quang/);
  assert.equal(L.ptlDetail({ id: 1, status: 'submitted', patient: {}, report: { sign_hash: 'abc' } }, []).signed, true);
  assert.equal(L.ptlDetail({ id: 1, status: 'sent', patient: {}, can_sign: false }, []).canSign, false);
  const i = L.internalDetail({ order: { service_name: 'CT sọ não', patient_code: 'BN9', full_name: 'Lê B', accession: 'ACC1', dx_hint: 'Đau đầu' }, report_status: 'draft', can_report: true,
    report: { description: 'dd', conclusion: "[NGUY KỊCH] Đã báo cho: BS A\nKết luận", status: 'draft' }, templates: [{ key: 'ct_head', name: 'CT sọ', modality: 'CT' }], studies: [
      { id: 1, kind: 'attachment', viewer_url: '/api/clinical/attachments/1/download', modality: 'CT' }, { id: 2, kind: 'pacs', open_url: 'https://pacs/x' }, { id: 3, kind: 'partner', viewer_url: '/x' }] }, { id: 5, year: '1990' });
  assert.equal(i.head.patientCode, 'BN9'); assert.equal(i.head.year, '1990'); assert.equal(i.report.critical, true); assert.equal(i.report.conclusion, 'Kết luận'); assert.equal(i.templates[0].label, 'CT sọ');
  assert.equal(L.internalSeries(i.studies).length, 1); assert.deepEqual(L.pacsLinks(i.studies), [{ url: 'https://pacs/x', label: 'Mở PACS 1' }]);
  const T = [{ key: 'a', modality: 'CR' }, { key: 'b', modality: 'US' }, { key: 'c', modality: 'CT' }, { key: 'd', modality: 'MR' }];
  assert.deepEqual(L.templatesFor(T, 'XR').map((t) => t.key), ['a']);
  assert.deepEqual(L.templatesFor(T, 'CT').map((t) => t.key), ['c']);
  assert.equal(L.templatesFor(T, 'OT').length, 4, 'loại lạ: hiện hết mẫu'); assert.equal(L.templatesFor(T, 'MG').length, 4, 'không có mẫu hợp: hiện hết');
  assert.equal(L.shortHash('a'.repeat(64)), 'aaaaaaaa…aaaa'); assert.equal(L.shortHash('abc'), 'abc'); assert.equal(L.shortHash(null), '');
});

test('DPM: danh sách đã ký của tôi', async () => {
  const L = await imp('staff/dp/lib.js');
  assert.equal(L.isMineSigned({ report_state: 'signed', read_by_name: 'BS. Một' }, 'BS. Một'), true);
  assert.equal(L.isMineSigned({ report_state: 'signed', read_by_name: 'BS. Hai' }, 'BS. Một'), false);
  assert.equal(L.isMineSigned({ report_state: 'signed' }, 'BS. Một'), true, 'thiếu tên người đọc: coi là của đối tác');
  assert.equal(L.isMineSigned({ report_state: 'pdf', read_by_name: 'BS. Một' }, 'BS. Một'), false, 'nộp bằng PDF của trung tâm không phải tôi ký');
  assert.equal(L.isMineSigned({ status: 'submitted' }, 'BS. Một'), false, 'chưa có report_state (DPS chưa xong): không đoán');
  const r = L.sortRecent([{ id: 1, signedAt: '2026-12-20 10:00:00' }, { id: 2, signedAt: '2026-12-22 09:00:00' }, { id: 3, signedAt: '' }]);
  assert.deepEqual(r.map((x) => x.id), [2, 1, 3]);
});

test('DPM: app Đọc phim: ai dùng được, tab, màn hình có đủ', async () => {
  const A = await imp('staff/apps.js');
  const partner = (role) => ({ kind: 'partner', partner_type: 'imaging', partner_role: role, roles: [], perms: [] });
  const keys = (u) => A.appsFor(u).map((a) => a.key);
  assert.deepEqual(keys(partner('doctor')), ['dp', 'cd'], 'bác sĩ đọc phim đối tác: Đọc phim mặc định, đổi được sang Ca chụp');
  assert.deepEqual(keys(partner('staff')), ['cd'], 'tiếp nhận không có app Đọc phim');
  assert.deepEqual(keys({ kind: 'staff', roles: ['doctor'], perms: ['clinical.imaging_report'] }), ['bs', 'dp'], 'bác sĩ có quyền CĐHA: app bs mặc định, đổi sang dp');
  assert.deepEqual(keys({ kind: 'staff', roles: ['doctor'], perms: [] }), ['bs'], 'bác sĩ thiếu quyền CĐHA không thấy dp');
  assert.deepEqual(A.APPS.find((a) => a.key === 'dp').tabs.map((t) => t.key), ['dp_work', 'dp_done', 'me']);
  assert.equal(A.appOfScreen('dp_read').key, 'dp');
  const dir = path.join(__dirname, '..', 'web', 'src', 'staff', 'screens');
  for (const k of ['dp_work', 'dp_read', 'dp_done']) assert.ok(fs.existsSync(path.join(dir, k + '.jsx')), k);
});

// ---------- phần máy chủ mà app nội bộ dựa vào ----------
test('DPM: route nội bộ: danh sách chờ đọc có ảnh, lưu nháp ghi đè, duyệt cần CCHN, báo cáo đã ký không sửa', async () => {
  const t = await start();
  try {
    const db = t.db;
    const doc = await t.login('doctor');
    await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-DPM-1' });
    const pid = db.run('INSERT INTO patients(code, full_name, dob, gender, branch_id) VALUES (?,?,?,?,1)', 'BNDPM1', 'Võ Thị Đọc', '1988-02-03', 'female').id;
    const vid = db.run("INSERT INTO visits(code, patient_id, branch_id, status, reason) VALUES ('LKDPM1', ?, 1, 'waiting', 'Khám')", pid).id;
    const sid = db.run("INSERT INTO services(code, name, category, price) VALUES ('IMGDPM', 'Chụp CT ngực', 'imaging', 100000)").id;
    const vs = db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,1,100000,?)', vid, sid, doc.userId).id;
    const list = (await doc.get('/api/clinical/imaging/reports')).data;
    const row = list.find((x) => x.id === vs);
    assert.ok(row, 'có trong danh sách'); assert.equal(row.report_status, 'pending'); assert.equal(row.studies, 0); assert.equal(row.birth_year, '1988');
    const templates = (await doc.get('/api/clinical/imaging/templates')).data;
    assert.ok(templates.some((x) => x.key === 'ct_head' && x.name && x.modality === 'CT'), 'mẫu nội bộ có name + modality');
    const L = await imp('staff/dp/lib.js');
    assert.equal(L.templatesFor(templates, 'CT')[0].key, 'ct_head');
    // lưu nháp: ghi đè an toàn (gửi lại cùng nội dung hoặc bản mới)
    const body = { template_key: 'ct_head', description: 'Nhu mô não không thấy tổn thương khu trú.', conclusion: L.packCritical('Xuất huyết dưới nhện.', true, 'BS. Nam 14:05') };
    assert.equal((await doc.post(`/api/clinical/imaging/${vs}/report`, body)).status, 200);
    assert.equal((await doc.post(`/api/clinical/imaging/${vs}/report`, body)).status, 200, 'gửi lại không lỗi');
    assert.equal((await doc.post(`/api/clinical/imaging/${vs}/report`, { description: 'abc', conclusion: 'k' })).status, 400, 'kiểm tra ở máy chủ');
    const d1 = (await doc.get(`/api/clinical/imaging/${vs}/report`)).data;
    assert.equal(d1.report_status, 'draft'); assert.equal(L.unpackCritical(d1.report.conclusion).critical, true);
    const x = L.internalDetail(d1, { id: vs, year: row.birth_year });
    assert.equal(x.canSign, true); assert.equal(x.report.critical_note, 'BS. Nam 14:05'); assert.ok(x.templates.length);
    // duyệt: chữ ký mô phỏng, rồi không sửa trực tiếp
    const ap = await doc.post(`/api/clinical/imaging/${vs}/approve`, {});
    assert.equal(ap.status, 200); assert.ok(ap.data.hash && ap.data.signature);
    assert.equal((await doc.post(`/api/clinical/imaging/${vs}/report`, body)).status, 409, 'đã ký không sửa trực tiếp');
    const d2 = (await doc.get(`/api/clinical/imaging/${vs}/report`)).data;
    assert.equal(L.internalDetail(d2, { id: vs }).signed, true); assert.equal(L.internalDetail(d2, { id: vs }).canSign, false);
    assert.equal(d2.report.approved_by, doc.me?.full_name ?? d2.report.approved_by);
    // vai trò khác không thấy danh sách
    const nurse = await t.login('nurse');
    assert.equal((await nurse.get('/api/clinical/imaging/reports')).status, 403);
  } finally { await t.stop(); }
});
