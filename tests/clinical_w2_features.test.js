// Đợt 2 module clinical: KB-07 răng/hình vẽ, KB-22 CĐHA+PACS, KB-27 ký hàng loạt, KB-29 báo cáo, KB-30 ngoại tuyến.
const test = require('node:test');
const assert = require('node:assert');
const { setup, item, A2, twoRegions, link } = require('./clinical_w2_helper');

test('KB-07: sơ đồ răng FDI theo mặt, lịch sử, vô hiệu có lý do, hình vẽ, in', async () => {
  const s = await setup();
  try {
    const pid = s.patient(); const { e } = await s.begin(pid);
    const bad = (marks) => s.doc.post(`${A2}/encounters/${e}/dental`, { marks });
    assert.equal((await bad([{ tooth: '19', surface: 'O', condition: 'caries' }])).status, 400);
    assert.equal((await bad([{ tooth: '56', surface: 'W', condition: 'caries' }])).status, 400, 'răng sữa chỉ 51-85, số 1-5');
    assert.equal((await bad([{ tooth: '11', surface: 'O', condition: 'caries' }])).status, 400, 'răng cửa không có mặt nhai');
    assert.equal((await bad([{ tooth: '16', surface: 'I', condition: 'caries' }])).status, 400);
    assert.equal((await bad([{ tooth: '16', surface: 'O', condition: 'missing' }])).status, 400, 'mất răng áp cho cả răng');
    const r1 = await bad([{ tooth: '16', surface: 'O', condition: 'caries', note: 'sâu' }, { tooth: '11', surface: 'I', condition: 'fracture' }, { tooth: '55', surface: 'W', condition: 'extracted' }]);
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    await bad([{ tooth: '16', surface: 'O', condition: 'filled', procedure: 'Trám composite' }]);
    const d = (await s.doc.get(`${A2}/patients/${pid}/dental`)).data;
    assert.equal(d.current.find(x => x.tooth === '16' && x.surface === 'O').condition, 'filled');
    assert.equal(d.history.filter(x => x.tooth === '16').length, 2, 'lịch sử giữ cả hai lần');
    assert.match(d.svg, /data-t="16" data-s="O"/);
    assert.equal((await s.nurse.get(`${A2}/patients/${pid}/dental`)).status, 200);
    const id = d.history.find(x => x.tooth === '11').id;
    assert.equal((await s.doc.post(`${A2}/dental/${id}/void`, {})).status, 400);
    assert.equal((await s.doc.post(`${A2}/dental/${id}/void`, { reason: 'Ghi nhầm răng' })).status, 200);
    assert.equal((await s.doc.get(`${A2}/patients/${pid}/dental`)).data.current.some(x => x.tooth === '11'), false);
    assert.equal((await s.doc.post(`${A2}/encounters/${e}/drawings`, { base: 'body_front', strokes: [{ pts: [[10, 10], [200, 20]] }] })).status, 400);
    const dr = await s.doc.post(`${A2}/encounters/${e}/drawings`, { base: 'body_front', title: 'Vết bầm', strokes: [{ color: 'red', pts: [[40, 50], [45, 55], [50, 52]] }], labels: [{ x: 55, y: 50, text: 'Bầm 3cm <b>' }] });
    assert.equal(dr.status, 200, JSON.stringify(dr.data));
    const list = (await s.doc.get(`${A2}/encounters/${e}/drawings`)).data;
    assert.equal(list.length, 1); assert.ok(!list[0].svg.includes('<b>'), 'chú thích được escape');
    assert.equal((await s.doc.get(`${A2}/encounters/${e}`)).data.drawings.length, 1);
    const pr = await s.doc.get(`${A2}/encounters/${e}/dental/print`);
    assert.equal(pr.status, 200); assert.match(pr.data, /SƠ ĐỒ RĂNG/); assert.match(pr.data, /polyline/);
    assert.equal((await s.recep.get(`${A2}/patients/${pid}/dental`)).status, 403);
    await s.setDx(s.doc, e); await s.doc.post(`${A2}/encounters/${e}/finish`);
    assert.equal((await bad([{ tooth: '16', surface: 'O', condition: 'caries' }])).status, 409, 'bệnh án đã khóa');
  } finally { await s.t.stop(); }
});

test('KB-22: báo cáo CĐHA theo mẫu; bản nháp ẩn với người không có quyền đọc; duyệt có ký; liên kết PACS', async () => {
  const s = await setup();
  try {
    const sv = s.db.run("INSERT INTO services(code, name, category, price) VALUES ('XQ1', 'X-quang ngực thẳng', 'imaging', 150000)").id;
    const { e } = await s.begin(s.patient());
    const o = await s.doc.post(`${A2}/encounters/${e}/orders`, { service_id: sv }); assert.equal(o.status, 200, JSON.stringify(o.data));
    const id = o.data.id;
    assert.ok((await s.doc.get(`${A2}/imaging/templates`)).data.length >= 5);
    assert.equal((await s.doc.post(`${A2}/imaging/${id}/report`, { template_key: 'xr_chest' })).status, 200);
    const rep = await s.doc.get(`${A2}/imaging/${id}/report`);
    assert.equal(rep.data.report_status, 'draft'); assert.match(rep.data.report.conclusion, /X-quang ngực/);
    assert.equal((await s.nurse.get(`${A2}/imaging/${id}/report`)).data.report, null, 'bản nháp không hiển thị');
    assert.equal((await s.nurse.get(`${A2}/encounters/${e}`)).data.imaging[0].report, null);
    assert.equal((await s.nurse.post(`${A2}/imaging/${id}/report`, { template_key: 'xr_chest' })).status, 403);
    assert.equal((await s.doc2.post(`${A2}/imaging/${id}/approve`)).status, 403, 'chưa đủ điều kiện hành nghề');
    const ap = await s.doc.post(`${A2}/imaging/${id}/approve`); assert.equal(ap.status, 200, JSON.stringify(ap.data));
    assert.match(ap.data.signature, /^MOCK-SIG-/);
    assert.equal((await s.doc.post(`${A2}/imaging/${id}/approve`)).status, 409);
    assert.equal((await s.doc.post(`${A2}/imaging/${id}/report`, { description: 'sửa lại mô tả', conclusion: 'khác' })).status, 409);
    const view = (await s.nurse.get(`${A2}/encounters/${e}`)).data.imaging[0];
    assert.equal(view.report_status, 'approved'); assert.match(view.report.conclusion, /Chưa thấy bất thường/);
    assert.equal((await s.doc.post(`${A2}/imaging/${id}/studies`, { kind: 'pacs', study_uid: 'abc' })).status, 400);
    assert.equal((await s.doc.post(`${A2}/imaging/${id}/studies`, { kind: 'pacs', study_uid: '1.2.840.113619.2.55.3' })).status, 200);
    assert.equal((await s.doc.get(`${A2}/imaging/${id}/report`)).data.studies[0].open_url, null, 'chưa cấu hình PACS');
    assert.equal((await s.t.admin.post(`${A2}/imaging/config`, { pacs_url_template: 'javascript:alert({study_uid})' })).status, 400);
    assert.equal((await s.t.admin.post(`${A2}/imaging/config`, { pacs_url_template: 'https://pacs.example.vn/viewer?uid={study_uid}' })).status, 200);
    assert.equal((await s.nurse.get(`${A2}/encounters/${e}`)).data.imaging[0].studies[0].open_url, 'https://pacs.example.vn/viewer?uid=1.2.840.113619.2.55.3');
  } finally { await s.t.stop(); }
});

test('KB-27: chứng thư hết hạn/thu hồi chặn ký; ký hàng loạt 50 tài liệu một lượt, lỗi từng tài liệu không ảnh hưởng', async () => {
  const s = await setup();
  try {
    const ids = [];
    for (let i = 0; i < 50; i++) {
      const pid = s.patient(); const v = s.visit(pid, s.doc.userId);
      ids.push(s.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, dx_primary_icd, reason) VALUES (?,?,?,'completed','J06.9','Ho')", v, pid, s.doc.userId).id);
    }
    const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
    const add = (o) => s.t.admin.post(`${A2}/certs`, { user_id: s.doc.userId, serial: 'CERT-0001', not_before: day(-400), not_after: day(-1), ...o });
    assert.equal((await add({})).status, 200);
    const blocked = await s.doc.post(`${A2}/sign-batch`, { encounters: ids.slice(0, 2) });
    assert.equal(blocked.status, 409); assert.match(blocked.data.error, /hết hạn/);
    assert.equal((await s.doc.post(`${A2}/encounters/${ids[0]}/sign`)).status, 409);
    assert.equal(s.db.get('SELECT status FROM clinical_encounters WHERE id = ?', ids[0]).status, 'completed', 'ký thất bại không làm mất tài liệu');
    const c2 = await add({ serial: 'CERT-0002', not_after: day(300) });
    await s.t.admin.post(`${A2}/certs/${c2.data.id}/revoke`, { reason: 'Mất token' });
    assert.equal((await s.doc.post(`${A2}/sign-batch`, { encounters: [ids[0]] })).status, 409);
    await add({ serial: 'CERT-0003', not_after: day(300) });
    const t0 = Date.now();
    const res = await s.doc.post(`${A2}/sign-batch`, { encounters: [...ids, 999999] });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.signed, 50); assert.equal(res.data.failed, 1); assert.equal(res.data.pin_prompts, 1);
    assert.equal(res.data.results.find(x => !x.ok).status, 404);
    assert.ok(Date.now() - t0 < 30000);
    assert.equal(s.db.all("SELECT 1 FROM clinical_encounters WHERE status = 'signed'").length, 50);
    assert.equal((await s.nurse.post(`${A2}/sign-batch`, { encounters: [ids[0]] })).status, 403);
  } finally { await s.t.stop(); }
});

test('KB-29: báo cáo chuyên môn khớp dữ liệu gốc, lọc theo bác sĩ/chi nhánh/khu vực, xuất CSV 10.000 dòng nhanh', async () => {
  const s = await setup();
  try {
    const abx = s.drug({ name: 'Amoxicillin', ai: 'Amoxicillin', cls: 'antibiotic' }), para = s.drug({ name: 'Paracetamol', ai: 'Paracetamol' });
    const mk = async (icd, drugs) => {
      const { e } = await s.begin(s.patient());
      await s.doc.put(`${A2}/encounters/${e}`, { dx_primary_icd: icd, reason: 'khám' });
      if (drugs.length) assert.equal((await s.doc.post(`${A2}/encounters/${e}/prescribe`, { items: drugs.map(d => item(d)) })).status, 200);
      await s.doc.post(`${A2}/encounters/${e}/finish`);
    };
    await mk('J06.9', [abx, para]); await mk('J06.9', [para]); await mk('I10', []);
    const mgr = await s.t.login('manager');
    const rep = (await mgr.get(`${A2}/reports/summary`)).data;
    assert.equal(rep.totals.encounters, 3); assert.equal(rep.totals.prescriptions, 2);
    assert.equal(rep.top_icd[0].icd, 'J06.9'); assert.equal(rep.top_icd[0].n, 2);
    assert.equal(rep.antibiotic.with_antibiotic, 1); assert.equal(rep.antibiotic.rate, 50);
    assert.equal(rep.top_drugs[0].name, 'Paracetamol'); assert.equal(rep.top_drugs[0].rx, 2);
    assert.equal(rep.totals.encounters, s.db.get("SELECT COUNT(*) AS n FROM clinical_encounters WHERE status IN ('completed','signed')").n, 'khớp dữ liệu gốc');
    assert.equal((await s.doc2.get(`${A2}/reports/summary`)).data.totals.encounters, 0, 'bác sĩ chỉ thấy số liệu của mình');
    assert.equal((await s.nurse.get(`${A2}/reports/summary`)).status, 403);
    assert.equal((await mgr.get(`${A2}/reports/summary?doctor_id=${s.doc.userId}`)).data.totals.encounters, 3);
    assert.equal((await mgr.get(`${A2}/reports/summary?from=2000-01-01&to=2000-01-02`)).data.totals.encounters, 0);
    assert.equal((await mgr.get(`${A2}/reports/summary?from=xx`)).status, 400);
    assert.equal((await mgr.get(`${A2}/reports/summary?branch_id=99`)).status, 403);
    assert.match((await mgr.get(`${A2}/reports/summary?format=csv`)).data, /Lượt khám hoàn tất/);
    assert.match((await mgr.get(`${A2}/reports/summary?format=html`)).data, /BÁO CÁO CHUYÊN MÔN/);
    await twoRegions(s);
    assert.equal((await mgr.get(`${A2}/reports/summary`)).data.totals.encounters, 3, 'chưa liên kết reports: không gồm KV2');
    link(s, 'reports', [1, 2]);
    assert.equal((await mgr.get(`${A2}/reports/summary`)).data.totals.encounters, 4);
    assert.equal((await mgr.get(`${A2}/reports/summary?branch_id=3`)).data.totals.encounters, 1);
    const pid = s.patient();
    s.db.tx(() => { for (let i = 0; i < 10000; i++) {
      const v = s.db.run("INSERT INTO visits(code, patient_id, status, started_at, finished_at) VALUES (?,?,'done','2026-12-01T08:00','2026-12-01T08:20')", `BULK${i}`, pid).id;
      s.db.run("INSERT INTO clinical_encounters(visit_id, patient_id, doctor_id, status, dx_primary_icd, completed_at) VALUES (?,?,?,'completed','J06.9','2026-12-01T08:20')", v, pid, s.doc.userId);
    } });
    const t0 = Date.now();
    const csv = await mgr.get(`${A2}/reports/summary?format=csv&detail=1&from=2026-12-01&to=2026-12-01`);
    assert.ok(Date.now() - t0 < 30000);
    assert.equal(csv.data.trim().split('\r\n').length, 10001);
    const big = (await mgr.get(`${A2}/reports/summary?from=2026-12-01&to=2026-12-01`)).data;
    assert.equal(big.totals.encounters, 10000); assert.equal(big.totals.avg_exam_minutes, 20);
  } finally { await s.t.stop(); }
});

test('KB-30: đồng bộ ngoại tuyến đủ dữ liệu, idempotent, xung đột chọn bản giữ, bệnh án khóa báo lỗi', async () => {
  const s = await setup();
  try {
    const { e } = await s.begin(s.patient());
    await s.doc.put(`${A2}/encounters/${e}`, { reason: 'ban đầu' });
    const pack = (await s.doc.get(`${A2}/offline/pack`)).data.items.find(x => x.encounter_id === e);
    assert.ok(pack && pack.can_edit_draft);
    const ops = [{ client_id: 'op-0001-aaa', type: 'vitals', encounter_id: e, base_rev: pack.base_rev, data: { temp: 38.2, pulse: 90 } },
      { client_id: 'op-0002-aaa', type: 'draft', encounter_id: e, base_rev: pack.base_rev, data: { history: 'Ho 3 ngày (ngoại tuyến)' } }];
    const r1 = await s.doc.post(`${A2}/sync`, { ops });
    assert.equal(r1.data.applied, 2, JSON.stringify(r1.data));
    assert.equal(s.db.get('SELECT history FROM clinical_encounters WHERE id = ?', e).history, 'Ho 3 ngày (ngoại tuyến)');
    assert.equal((await s.doc.post(`${A2}/sync`, { ops })).data.results.every(x => x.duplicate), true, 'gửi lại không ghi hai lần');
    const vit = () => JSON.parse(s.db.get('SELECT vitals FROM clinical_encounters WHERE id = ?', e).vitals);
    await s.nurse.put(`${A2}/encounters/${e}/vitals`, { temp: 36.9 });
    const stale = { client_id: 'op-0003-bbb', type: 'vitals', encounter_id: e, base_rev: pack.base_rev, data: { temp: 39 } };
    const r2 = (await s.doc.post(`${A2}/sync`, { ops: [stale] })).data.results[0];
    assert.equal(r2.status, 'conflict'); assert.equal(r2.server.vitals.temp, 36.9);
    assert.equal(vit().temp, 36.9, 'xung đột chưa ghi đè');
    assert.equal((await s.doc.post(`${A2}/sync/resolve`, { client_id: 'op-0003-bbb', keep: 'local' })).data.status, 'resolved_local');
    assert.equal(vit().temp, 39);
    assert.equal(s.db.get("SELECT payload FROM clinical_sync_log WHERE client_id = 'op-0003-bbb'").payload, null);
    await s.nurse.put(`${A2}/encounters/${e}/vitals`, { pulse: 70 });
    const stale2 = { client_id: 'op-0004-ccc', type: 'vitals', encounter_id: e, base_rev: pack.base_rev, data: { pulse: 120 } };
    assert.equal((await s.doc.post(`${A2}/sync`, { ops: [stale2] })).data.results[0].status, 'conflict');
    assert.equal((await s.doc.post(`${A2}/sync/resolve`, { client_id: 'op-0004-ccc', keep: 'server' })).data.status, 'resolved_server');
    assert.equal(vit().pulse, 70);
    const cur = (await s.doc.get(`${A2}/offline/pack`)).data.items.find(x => x.encounter_id === e).base_rev;
    const odd = (await s.doc.post(`${A2}/sync`, { ops: [{ client_id: 'op-0005-ddd', type: 'vitals', encounter_id: e, base_rev: cur, data: { temp: 80 } }] })).data.results[0];
    assert.equal(odd.status, 'needs_review');
    const nr = (await s.nurse.post(`${A2}/sync`, { ops: [{ client_id: 'op-0006-eee', type: 'draft', encounter_id: e, data: { reason: 'x' } }] })).data.results[0];
    assert.equal(nr.status, 'error'); assert.equal(nr.http, 403);
    await s.setDx(s.doc, e); await s.doc.post(`${A2}/encounters/${e}/finish`);
    const lk = (await s.doc.post(`${A2}/sync`, { ops: [{ client_id: 'op-0007-fff', type: 'draft', encounter_id: e, base_rev: 999, data: { reason: 'muộn' } }] })).data.results[0];
    assert.equal(lk.status, 'error'); assert.equal(lk.http, 409);
    assert.equal((await s.recep.post(`${A2}/sync`, { ops })).status, 403);
  } finally { await s.t.stop(); }
});
