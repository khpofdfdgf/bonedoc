// I4: phân công KTV manual/random, idempotency, scope/CCHN/leave, worklist mine, push, đóng assignment khi completion.
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');
const { vnDay, vnNow } = require('../core/time');
const PUSH = require('../modules/push/sources/ktv.js');

const day = () => vnDay(new Date().toISOString());
const pushNew = () => PUSH.find(s => s.key === 'ktv_new');

async function setup() {
  const t = await start();
  const db = t.db;
  db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
  db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
  const mgr = await t.login('manager');
  const doc = await t.login('doctor');
  await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-I4-DOC' });
  let seq = 0;
  const tech = async ({ branch = 1, license = true, label = 'KTV' } = {}) => {
    const c = await t.login('technician');
    const body = { branch_id: branch, full_name: `${label} ${++seq}` };
    if (license) body.practice_license_no = `KTV-I4-${seq}`;
    await t.admin.put(`/api/users/${c.userId}`, body);
    return c;
  };
  const tech1 = await tech({ label: 'KTV A' });
  const tech2 = await tech({ label: 'KTV B' });
  const tech3 = await tech({ label: 'KTV C' });
  const techNoLicense = await tech({ license: false, label: 'KTV không CCHN' });
  const techBranch2 = await tech({ branch: 2, label: 'KTV chi nhánh 2' });
  const mgrBranch2 = await t.login('manager');
  await t.admin.put(`/api/users/${mgrBranch2.userId}`, { branch_id: 2 });

  const employee = (userId, code) => db.run(`INSERT INTO hr_employees(
      code, user_id, branch_id, full_name, dob, national_id_enc, national_id_hash, position, join_date)
    VALUES (?,?,?,?,?,?,?,?,?)`, code, userId, 1, code, '1990-01-01', 'enc', `hash-${code}`, 'KTV', '2020-01-01').id;
  // Ca active phủ hôm nay cho tech1 -> candidate có shift_id.
  const emp1 = employee(tech1.userId, 'EMP-I4-1');
  db.run(`INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time, kind, status)
    VALUES (?,?, '00:00', '23:59', 'technician', 'active')`, emp1, day());
  // tech3 nghỉ phép đã duyệt phủ hôm nay -> không đủ điều kiện.
  const emp3 = employee(tech3.userId, 'EMP-I4-3');
  db.run(`INSERT INTO hr_leaves(employee_id, type, from_date, to_date, days, status)
    VALUES (?, 'annual', ?, ?, 1, 'approved')`, emp3, day(), day());

  let n = 0;
  const order = (category = 'lab', { branch = 1 } = {}) => {
    const k = ++n;
    const pid = db.run('INSERT INTO patients(code, full_name, dob, gender, branch_id) VALUES (?,?,?,?,?)',
      `BNI4-${k}`, 'Nguyễn Văn Mẫu', '1980-05-05', 'male', branch).id;
    const vid = db.run("INSERT INTO visits(code, patient_id, branch_id, status, reason) VALUES (?,?,?,?,?)",
      `LKI4-${k}`, pid, branch, 'waiting', 'Khám').id;
    const sid = db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)',
      `SVI4-${k}`, category === 'lab' ? 'Xét nghiệm máu' : 'Siêu âm ổ bụng', category, 100000).id;
    const id = db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,?,?,?)',
      vid, sid, 1, 100000, doc.userId).id;
    db.run('INSERT INTO clinical_order_codes(visit_service_id, code) VALUES (?,?)', id, `KB-I4-${k}`);
    db.run('INSERT INTO clinical_order_notes(visit_service_id, note, dx_hint) VALUES (?,?,?)', id, 'Nhịn ăn sáng', 'Thiếu máu');
    return { id, visit_id: vid, patient_id: pid, service_id: sid, branch };
  };
  return { t, db, mgr, mgrBranch2, doc, tech1, tech2, tech3, techNoLicense, techBranch2, order };
}

const createBody = (o, over = {}) => ({
  visit_service_id: o.id, method: 'manual', assignee_user_id: o.tech1.userId,
  reason: null, idempotency_key: `key-${o.id}-1`, ...over,
});
const assignmentOf = (db, id) => db.get('SELECT * FROM work_assignments WHERE id = ?', id);
const activeOf = (db, vsId) => db.get("SELECT * FROM work_assignments WHERE visit_service_id = ? AND status = 'active'", vsId);

test('AS-01: manual đúng role/branch/CCHN, có candidate snapshot, event và audit', async () => {
  const s = await setup();
  try {
    const o = s.order('lab');
    const cand = await s.mgr.get(`/api/clinical/assignments/candidates?visit_service_id=${o.id}`);
    assert.equal(cand.status, 200, JSON.stringify(cand.data));
    const ids = cand.data.items.map(x => x.user_id);
    assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
    assert.ok(ids.includes(s.tech1.userId) && ids.includes(s.tech2.userId));
    assert.ok(!ids.includes(s.tech3.userId), 'KTV nghỉ phép không đủ điều kiện');
    assert.ok(!ids.includes(s.techNoLicense.userId), 'thiếu CCHN không đủ điều kiện');
    assert.ok(!ids.includes(s.techBranch2.userId), 'khác chi nhánh không đủ điều kiện');
    assert.ok(!ids.includes(s.doc.userId), 'bác sĩ không phải ứng viên KTV');
    assert.ok(cand.data.items.find(x => x.user_id === s.tech1.userId).shift_id, 'ghi shift active nếu có');
    for (const c of cand.data.items) assert.deepEqual(Object.keys(c).sort(), ['active_load', 'branch_id', 'full_name', 'shift_id', 'user_id']);

    const r = await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id }));
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.assignment.status, 'active');
    assert.equal(r.data.assignment.method, 'manual');
    assert.equal(r.data.assignee_user_id, s.tech1.userId);
    assert.equal(r.data.candidate_count, cand.data.eligible_count);
    const a = assignmentOf(s.db, r.data.assignment.id);
    assert.equal(a.assignee_user_id, s.tech1.userId);
    assert.equal(a.assigned_by, s.mgr.userId);
    assert.match(a.assigned_at, /Z$/);
    const snapshot = JSON.parse(a.candidate_json);
    assert.deepEqual(snapshot.map(x => x.user_id), ids);
    assert.ok(!a.candidate_json.includes('KTV-I4'), 'snapshot không chứa CCHN');
    const ev = s.db.get('SELECT * FROM work_assignment_events WHERE assignment_id = ?', a.id);
    assert.equal(ev.type, 'created');
    assert.equal(ev.event_key, `assign:${a.id}:created:v1`);
    const audit = s.db.get("SELECT * FROM audit_log WHERE action = 'assignment_create' AND entity_id = ?", String(a.id));
    assert.ok(audit);
    assert.equal(JSON.parse(audit.detail).to_user_id, s.tech1.userId);
  } finally { await s.t.stop(); }
});

test('AS-02: manual ngoài scope/partner/procedure/dịch vụ done bị chặn, không tạo assignment', async () => {
  const s = await setup();
  try {
    const o = s.order('lab');
    // manager chi nhánh 2 không có scope staff chi nhánh 1
    const outScope = await s.mgrBranch2.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id }));
    assert.equal(outScope.status, 403);
    // KTV chi nhánh 2 không đủ điều kiện cho dịch vụ chi nhánh 1
    const otherBranch = await s.mgr.post('/api/clinical/assignments', createBody(s, {
      visit_service_id: o.id, assignee_user_id: s.techBranch2.userId, idempotency_key: 'as02-branch',
    }));
    assert.equal(otherBranch.status, 409);
    // tài khoản partner không phải ứng viên
    const partner = await s.t.login('technician');
    await s.t.admin.put(`/api/users/${partner.userId}`, { practice_license_no: 'KTV-PARTNER' });
    s.db.run("UPDATE users SET kind = 'partner', roles = 'partner' WHERE id = ?", partner.userId);
    const asPartner = await s.mgr.post('/api/clinical/assignments', createBody(s, {
      visit_service_id: o.id, assignee_user_id: partner.userId, idempotency_key: 'as02-partner',
    }));
    assert.equal(asPartner.status, 409);
    // procedure không thuộc phạm vi assignment
    const proc = s.order('procedure');
    const asProc = await s.mgr.post('/api/clinical/assignments', createBody(s, {
      visit_service_id: proc.id, idempotency_key: 'as02-proc',
    }));
    assert.equal(asProc.status, 409);
    // dịch vụ đã done
    const done = s.order('lab');
    s.db.run("UPDATE visit_services SET status = 'done' WHERE id = ?", done.id);
    const asDone = await s.mgr.post('/api/clinical/assignments', createBody(s, {
      visit_service_id: done.id, idempotency_key: 'as02-done',
    }));
    assert.equal(asDone.status, 409);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM work_assignments').n, 0);
  } finally { await s.t.stop(); }
});

test('AS-03: cùng idempotency key/body replay; key khác body 409', async () => {
  const s = await setup();
  try {
    const o = s.order('lab');
    const body = createBody(s, { visit_service_id: o.id, idempotency_key: 'as03-key' });
    const a = await s.mgr.post('/api/clinical/assignments', body);
    const b = await s.mgr.post('/api/clinical/assignments', body);
    assert.equal(a.status, 200, JSON.stringify(a.data));
    assert.equal(b.status, 200, JSON.stringify(b.data));
    assert.deepEqual(b.data, a.data);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM work_assignments').n, 1);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM work_assignment_events').n, 1);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM work_assignment_requests').n, 1);
    const conflict = await s.mgr.post('/api/clinical/assignments', {
      ...body, assignee_user_id: s.tech2.userId,
    });
    assert.equal(conflict.status, 409);
    assert.match(conflict.data.error, /idempotency_key_conflict/);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM work_assignments').n, 1);
    assert.equal(activeOf(s.db, o.id).assignee_user_id, s.tech1.userId);
  } finally { await s.t.stop(); }
});

test('AS-04: hai request đồng thời cùng dịch vụ chỉ có một assignment active', async () => {
  const s = await setup();
  try {
    const o = s.order('lab');
    const mk = (key, assignee) => s.mgr.post('/api/clinical/assignments', {
      visit_service_id: o.id, method: 'random', idempotency_key: key, assignee_user_id: assignee,
    });
    const [a, b] = await Promise.all([mk('as04-a', s.tech1.userId), mk('as04-b', s.tech2.userId)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(s.db.get("SELECT COUNT(*) AS n FROM work_assignments WHERE visit_service_id = ? AND status = 'active'", o.id).n, 1);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM work_assignments').n, 1);
  } finally { await s.t.stop(); }
});

test('AS-05: random hai lần trên cùng key; GET lại không random lại, snapshot giữ nguyên', async () => {
  const s = await setup();
  try {
    const o = s.order('lab');
    const body = { visit_service_id: o.id, method: 'random', idempotency_key: 'as05-key' };
    const a = await s.mgr.post('/api/clinical/assignments', body);
    const b = await s.mgr.post('/api/clinical/assignments', body);
    assert.equal(a.status, 200, JSON.stringify(a.data));
    assert.deepEqual(b.data, a.data);
    assert.equal(a.data.method, 'random');
    assert.ok(a.data.candidate_count >= 2);
    const stored = assignmentOf(s.db, a.data.assignment.id);
    assert.equal(stored.assignee_user_id, a.data.assignee_user_id);
    const before = stored.candidate_json;
    const list = await s.mgr.get(`/api/clinical/assignments?date=${day()}`);
    assert.equal(list.status, 200, JSON.stringify(list.data));
    const row = list.data.items.find(x => x.visit_service_id === o.id);
    assert.ok(row);
    assert.equal(row.assignee_user_id, a.data.assignee_user_id);
    assert.equal(row.method, 'random');
    assert.equal(row.candidate_count, a.data.candidate_count);
    assert.equal(assignmentOf(s.db, a.data.assignment.id).candidate_json, before, 'GET không random lại');
    assert.ok(!before.includes('KTV-I4'), 'candidate snapshot không có CCHN');
  } finally { await s.t.stop(); }
});

test('AS-06: reassign/cancel bắt buộc reason; lịch sử from/to đầy đủ', async () => {
  const s = await setup();
  try {
    const o = s.order('lab');
    const created = await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id }));
    const oldId = created.data.assignment.id;
    const noReason = await s.mgr.post(`/api/clinical/assignments/${oldId}/reassign`, {
      assignee_user_id: s.tech2.userId, method: 'manual', idempotency_key: 'as06-r0',
    });
    assert.equal(noReason.status, 400);
    const rr = await s.mgr.post(`/api/clinical/assignments/${oldId}/reassign`, {
      assignee_user_id: s.tech2.userId, method: 'manual', reason: 'Đổi ca', idempotency_key: 'as06-r1',
    });
    assert.equal(rr.status, 200, JSON.stringify(rr.data));
    const old = assignmentOf(s.db, oldId);
    const neu = assignmentOf(s.db, rr.data.assignment.id);
    assert.equal(old.status, 'cancelled');
    assert.equal(old.end_reason, 'Đổi ca');
    assert.equal(neu.status, 'active');
    assert.equal(neu.version, old.version + 1);
    assert.equal(neu.assignee_user_id, s.tech2.userId);
    const ev = s.db.get('SELECT * FROM work_assignment_events WHERE event_key = ?', `assign:${neu.id}:reassigned:v1`);
    assert.equal(ev.from_user_id, s.tech1.userId);
    assert.equal(ev.to_user_id, s.tech2.userId);
    assert.equal(ev.reason, 'Đổi ca');

    const cancelNo = await s.mgr.post(`/api/clinical/assignments/${neu.id}/cancel`, { idempotency_key: 'as06-c0' });
    assert.equal(cancelNo.status, 400);
    const cc = await s.mgr.post(`/api/clinical/assignments/${neu.id}/cancel`, { reason: 'Không cần nữa', idempotency_key: 'as06-c1' });
    assert.equal(cc.status, 200, JSON.stringify(cc.data));
    assert.equal(assignmentOf(s.db, neu.id).status, 'cancelled');
    const ce = s.db.get('SELECT * FROM work_assignment_events WHERE event_key = ?', `assign:${neu.id}:cancelled:v1`);
    assert.equal(ce.from_user_id, s.tech2.userId);
    assert.equal(ce.reason, 'Không cần nữa');
    assert.equal(activeOf(s.db, o.id), undefined);
  } finally { await s.t.stop(); }
});

test('AS-07: mine=1 chỉ việc của mình; DTO KTV đúng allowlist, không lộ KTV khác', async () => {
  const s = await setup();
  try {
    const a = s.order('lab');
    const b = s.order('imaging');
    const ca = await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: a.id, idempotency_key: 'as07-a' }));
    const cb = await s.mgr.post('/api/clinical/assignments', createBody(s, {
      visit_service_id: b.id, assignee_user_id: s.tech2.userId, idempotency_key: 'as07-b',
    }));
    const wl = await s.tech1.get('/api/clinical/lab/worklist?mine=1');
    assert.equal(wl.status, 200, JSON.stringify(wl.data));
    assert.deepEqual(wl.data.map(x => x.id), [a.id]);
    assert.equal(wl.data[0].assigned_to_me, true);
    assert.equal(wl.data[0].assignment_id, ca.data.assignment.id);
    assert.ok(wl.data[0].assigned_at);
    for (const k of ['dob', 'phone', 'email', 'address', 'national_id_enc', 'insurance_no', 'allergy', 'medical_history', 'prescriptions', 'diagnosis', 'result', 'values', 'assignee_user_id', 'assignee_name']) {
      assert.ok(!(k in wl.data[0]), `worklist mine không có ${k}`);
    }
    const wl2 = await s.tech2.get('/api/clinical/lab/worklist?mine=1');
    assert.deepEqual(wl2.data.map(x => x.id), [b.id]);

    const mine = await s.tech1.get('/api/clinical/assignments');
    assert.equal(mine.status, 200);
    assert.deepEqual(mine.data.items.map(x => x.visit_service_id), [a.id]);
    assert.equal(mine.data.items[0].assigned_to_me, true);
    assert.ok(!('assignee_user_id' in mine.data.items[0]), 'KTV không thấy ID KTV khác');
    assert.ok(!('candidate_count' in mine.data.items[0]), 'KTV không thấy dữ liệu manager');
    for (const k of ['dob', 'phone', 'address', 'insurance_no', 'allergy', 'medical_history', 'diagnosis', 'result']) {
      assert.ok(!(k in mine.data.items[0]), `DTO assignment không có ${k}`);
    }
    assert.equal((await s.tech1.get('/api/clinical/assignments?assignee=all')).status, 403);
    const all = await s.mgr.get(`/api/clinical/assignments?date=${day()}&assignee=all`);
    assert.equal(all.status, 200);
    assert.deepEqual(all.data.items.map(x => x.visit_service_id).sort(), [a.id, b.id].sort());
    const rowB = all.data.items.find(x => x.visit_service_id === b.id);
    assert.equal(rowB.assignee_user_id, s.tech2.userId);
    assert.equal(rowB.assignee_name, 'KTV B 2');
    assert.equal(rowB.candidate_count, 2);
    assert.equal(cb.status, 200);
  } finally { await s.t.stop(); }
});

test('AS-08: push ktv_new có assignment chỉ gửi assignee; chưa assignment gửi cả chi nhánh', async () => {
  const s = await setup();
  try {
    const k = pushNew();
    const mark = k.start(s.db);
    const o = s.order('lab');
    const before = k.scan(s.db, mark);
    assert.deepEqual(before, [{ id: o.id, roles: ['technician'], branch_id: 1 }]);
    await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id, idempotency_key: 'as08-key' }));
    const after = k.scan(s.db, mark);
    assert.deepEqual(after, [{ id: o.id, users: [s.tech1.userId], branch_id: 1 }]);
    assert.ok(!('roles' in after[0]), 'không gửi thêm cho toàn chi nhánh');
    for (const text of [k.title, k.body(1), k.body(5)]) assert.ok(!/Nguyễn Văn|Xét nghiệm máu|KTV A/.test(text));
  } finally { await s.t.stop(); }
});

test('AS-09: completion bởi KTV khác vẫn đóng assignment; credit thuộc actor thật', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
    const o = s.order('lab');
    const created = await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id, idempotency_key: 'as09-a' }));
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const aid = created.data.assignment.id;
    assert.equal((await s.tech2.post(`/api/clinical/lab/${o.id}/collect`)).status, 200);
    assert.equal((await s.tech2.post(`/api/clinical/lab/${o.id}/start`)).status, 200);
    assert.equal((await s.tech2.post(`/api/clinical/lab/${o.id}/result`, { values: [{ name: 'Glucose', value: '5' }] })).status, 200);
    assert.equal((await s.tech3.post(`/api/clinical/lab/${o.id}/approve`)).status, 200);
    const a = assignmentOf(s.db, aid);
    assert.equal(a.status, 'completed');
    assert.equal(a.ended_by, s.tech3.userId);
    const ev = s.db.get('SELECT * FROM work_assignment_events WHERE assignment_id = ? AND type = ?', aid, 'completed');
    assert.equal(ev.actor_user_id, s.tech3.userId);
    assert.equal(ev.from_user_id, s.tech1.userId);
    assert.equal(ev.event_key, `assign:${aid}:completed:v1`);
    const audit = s.db.get("SELECT * FROM audit_log WHERE action = 'assignment_complete' AND entity_id = ?", String(aid));
    assert.equal(JSON.parse(audit.detail).actor, s.tech3.userId);
    const ce = s.db.get("SELECT * FROM completion_events WHERE visit_service_id = ? AND event_type = 'service_completed'", o.id);
    const credits = s.db.all('SELECT * FROM completion_credits WHERE event_id = ?', ce.id);
    assert.ok(credits.some(c => c.credit_role === 'performer' && c.user_id === s.tech2.userId));
    assert.ok(credits.some(c => c.credit_role === 'approver' && c.user_id === s.tech3.userId));
    assert.ok(credits.some(c => c.credit_role === 'collector' && c.user_id === s.tech2.userId));
    assert.ok(!credits.some(c => c.user_id === s.tech1.userId), 'assignee không làm thì không có credit');
    const mine = await s.tech1.get('/api/clinical/lab/worklist?mine=1');
    assert.deepEqual(mine.data.map(x => x.id), [o.id], 'việc completed trong ngày vẫn nằm trong mine=1');
    assert.equal(mine.data[0].stage, 'approved');
  } finally { await s.t.stop(); }
});

test('I4-CĐHA: completeService của I2 (đường imaging) đóng assignment trong cùng transaction', async () => {
  const s = await setup();
  try {
    const o = s.order('imaging');
    const created = await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id, idempotency_key: 'as-img-a' }));
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const aid = created.data.assignment.id;
    const at = new Date().toISOString();
    const q = { user: { id: s.tech2.userId }, audit: () => {} };
    s.t.app.ctx.services.completions.completeService(q, {
      visit_service_id: o.id, source_type: 'imaging_report', source_id: 1,
      transition: 'imaging_approve', actor_user_id: s.tech2.userId, occurred_at: at,
      credits: [{ user_id: s.tech2.userId, credit_role: 'approver', work_qty: 1 }],
    });
    const a = assignmentOf(s.db, aid);
    assert.equal(a.status, 'completed');
    assert.equal(a.ended_by, s.tech2.userId);
    const ev = s.db.get('SELECT * FROM work_assignment_events WHERE assignment_id = ? AND type = ?', aid, 'completed');
    assert.equal(ev.actor_user_id, s.tech2.userId);
    assert.equal(s.db.get("SELECT status FROM visit_services WHERE id = ?", o.id).status, 'ordered', 'CĐHA không đổi visit_services.done');
  } finally { await s.t.stop(); }
});

test('AS-10: không thêm route done; assignment không random bác sĩ', async () => {
  const s = await setup();
  try {
    const o = s.order('lab');
    const cand = await s.mgr.get(`/api/clinical/assignments/candidates?visit_service_id=${o.id}`);
    assert.ok(cand.data.items.every(x => x.user_id !== s.doc.userId));
    const created = await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id, idempotency_key: 'as10-a' }));
    assert.equal(created.status, 200);
    const done = await s.mgr.post(`/api/clinical/assignments/${created.data.assignment.id}/done`, {});
    assert.equal(done.status, 404);
    // pickDoctor/lịch bác sĩ nằm ở reception; không bị module assignment chạm vào.
    assert.equal(s.db.get('SELECT assignee_user_id FROM work_assignments WHERE id = ?', created.data.assignment.id).assignee_user_id, s.tech1.userId);
  } finally { await s.t.stop(); }
});

test('AS-11: worklist raw DTO không lộ ID KTV khác; cờ server thay thế so entered_by', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
    const o = s.order('lab');
    assert.equal((await s.tech1.post(`/api/clinical/lab/${o.id}/collect`)).status, 200);
    assert.equal((await s.tech1.post(`/api/clinical/lab/${o.id}/start`)).status, 200);
    assert.equal((await s.tech1.post(`/api/clinical/lab/${o.id}/result`, { values: [{ name: 'Glucose', value: '5' }] })).status, 200);

    const other = await s.tech2.get('/api/clinical/lab/worklist');
    assert.equal(other.status, 200, JSON.stringify(other.data));
    const row = other.data.find(x => x.id === o.id);
    assert.ok(row);
    for (const k of ['entered_by', 'collected_by', 'approved_by', 'assignee_user_id', 'assignee_name', 'assigned_by']) {
      assert.ok(!(k in row), `worklist không có ${k}`);
    }
    assert.deepEqual(Object.keys(row).filter(k => /^assignee/.test(k)), []);
    assert.equal(row.is_enterer, false);
    assert.equal(row.can_approve, true);
    const detail = await s.tech2.get(`/api/clinical/lab/${o.id}`);
    assert.equal(detail.status, 200, JSON.stringify(detail.data));
    assert.ok(!('entered_by' in detail.data));
    assert.equal(detail.data.is_enterer, false);
    assert.equal(detail.data.can_approve, true);

    const own = await s.tech1.get('/api/clinical/lab/worklist');
    const ownRow = own.data.find(x => x.id === o.id);
    assert.equal(ownRow.is_enterer, true);
    assert.equal(ownRow.can_approve, false);
    assert.equal(ownRow.entered_by, s.tech1.userId, 'chỉ trả ID của chính người xem để UI cũ ẩn tự duyệt');
    assert.equal((await s.tech1.post(`/api/clinical/lab/${o.id}/approve`)).status, 403);
  } finally { await s.t.stop(); }
});

test('AS-12: bản đồ đóng assignment direct/lab release/lab approve/imaging/partner, retry không nhân đôi', async () => {
  const s = await setup();
  try {
    const assign = async (o, key) => {
      const r = await s.mgr.post('/api/clinical/assignments', createBody(s, { visit_service_id: o.id, idempotency_key: key }));
      assert.equal(r.status, 200, JSON.stringify(r.data));
      return r.data.assignment.id;
    };
    const assertClosedOnce = (vsId, aid, expectedCredits) => {
      assert.equal(s.db.get('SELECT status FROM work_assignments WHERE id = ?', aid).status, 'completed');
      assert.equal(s.db.get("SELECT COUNT(*) n FROM work_assignment_events WHERE assignment_id = ? AND type = 'completed'", aid).n, 1);
      assert.equal(s.db.get("SELECT COUNT(*) n FROM audit_log WHERE action = 'assignment_complete' AND entity_id = ?", String(aid)).n, 1);
      const ce = s.db.get("SELECT id FROM completion_events WHERE visit_service_id = ? AND event_type = 'service_completed'", vsId);
      assert.ok(ce);
      assert.equal(s.db.get("SELECT COUNT(*) n FROM completion_events WHERE visit_service_id = ? AND event_type = 'service_completed'", vsId).n, 1);
      assert.equal(s.db.get('SELECT COUNT(*) n FROM completion_credits WHERE event_id = ?', ce.id).n, expectedCredits);
    };
    const assertNotClosed = (aid) => {
      assert.equal(s.db.get('SELECT status FROM work_assignments WHERE id = ?', aid).status, 'active');
      assert.equal(s.db.get("SELECT COUNT(*) n FROM work_assignment_events WHERE assignment_id = ? AND type = 'completed'", aid).n, 0);
      assert.equal(s.db.get("SELECT COUNT(*) n FROM audit_log WHERE action = 'assignment_complete' AND entity_id = ?", String(aid)).n, 0);
    };

    // Direct result (imaging, chưa có dòng lab) đóng assignment; double-click không nhân đôi.
    const direct = s.order('imaging');
    const directAid = await assign(direct, 'as12-direct');
    assert.equal((await s.doc.post(`/api/clinical/orders/${direct.id}/result`, { result: 'Bình thường' })).status, 200);
    assertClosedOnce(direct.id, directAid, 2);
    assert.equal((await s.doc.post(`/api/clinical/orders/${direct.id}/result`, { result: 'Sửa' })).status, 409);
    assertClosedOnce(direct.id, directAid, 2);

    // Lab không cần duyệt: result tự release và đóng assignment.
    s.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('clinical.lab_require_approval', '0')");
    const release = s.order('lab');
    const releaseAid = await assign(release, 'as12-release');
    assert.equal((await s.tech2.post(`/api/clinical/lab/${release.id}/collect`)).status, 200);
    assert.equal((await s.tech2.post(`/api/clinical/lab/${release.id}/start`)).status, 200);
    assert.equal((await s.tech2.post(`/api/clinical/lab/${release.id}/result`, { values: [{ name: 'Glucose', value: '5' }] })).status, 200);
    assertClosedOnce(release.id, releaseAid, 5);
    assert.equal((await s.tech2.post(`/api/clinical/lab/${release.id}/result`, { values: [{ name: 'Glucose', value: '6' }] })).status, 409);
    assertClosedOnce(release.id, releaseAid, 5);

    // Lab cần duyệt: approve đóng assignment; retry không nhân đôi.
    s.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
    const approved = s.order('lab');
    const approvedAid = await assign(approved, 'as12-approved');
    assert.equal((await s.tech2.post(`/api/clinical/lab/${approved.id}/collect`)).status, 200);
    assert.equal((await s.tech2.post(`/api/clinical/lab/${approved.id}/start`)).status, 200);
    assert.equal((await s.tech2.post(`/api/clinical/lab/${approved.id}/result`, { values: [{ name: 'Glucose', value: '5' }] })).status, 200);
    assert.equal((await s.tech3.post(`/api/clinical/lab/${approved.id}/approve`)).status, 200);
    assertClosedOnce(approved.id, approvedAid, 5);
    assert.equal((await s.tech3.post(`/api/clinical/lab/${approved.id}/approve`)).status, 409);
    assertClosedOnce(approved.id, approvedAid, 5);

    // CĐHA approve qua route đóng assignment; retry không nhân đôi.
    const imaging = s.order('imaging');
    const imagingAid = await assign(imaging, 'as12-imaging');
    assert.equal((await s.doc.post(`/api/clinical/imaging/${imaging.id}/report`, { description: 'Mô tả', conclusion: 'Bình thường' })).status, 200);
    assert.equal((await s.doc.post(`/api/clinical/imaging/${imaging.id}/approve`)).status, 200);
    assertClosedOnce(imaging.id, imagingAid, 3);
    assert.equal((await s.doc.post(`/api/clinical/imaging/${imaging.id}/approve`)).status, 409);
    assertClosedOnce(imaging.id, imagingAid, 3);

    // Partner accept là realm ngoài: có completion nhưng assignment nội bộ vẫn active.
    const partner = s.order('imaging');
    const partnerAid = await assign(partner, 'as12-partner');
    const q = { user: { id: s.tech2.userId }, audit: () => {} };
    const input = {
      visit_service_id: partner.id, source_type: 'partner_accept', source_id: 987654,
      transition: 'partner_accept', actor_user_id: s.tech2.userId,
      occurred_at: new Date().toISOString(), external: true, credits: [],
    };
    s.t.app.ctx.services.completions.completeService(q, input);
    s.t.app.ctx.services.completions.completeService(q, input);
    assertNotClosed(partnerAid);
    const partnerEvent = s.db.get("SELECT id FROM completion_events WHERE visit_service_id = ? AND event_type = 'service_completed'", partner.id);
    assert.ok(partnerEvent);
    assert.equal(s.db.get("SELECT COUNT(*) n FROM completion_events WHERE visit_service_id = ? AND event_type = 'service_completed'", partner.id).n, 1);
    assert.equal(s.db.get('SELECT COUNT(*) n FROM completion_credits WHERE event_id = ?', partnerEvent.id).n, 1, 'partner chỉ có orderer amount-only, không nhân đôi');
  } finally { await s.t.stop(); }
});
