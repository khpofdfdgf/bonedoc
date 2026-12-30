const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

const pad = (n) => String(n).padStart(2, '0');
const localNow = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

async function setup() {
  const t = await start();
  const doc = await t.login('doctor');
  await t.admin.put(`/api/users/${doc.userId}`, { practice_license_no: 'CCHN-COMP-1' });
  const tech = await t.login('technician');
  await t.admin.put(`/api/users/${tech.userId}`, { practice_license_no: 'KTV-COMP-1' });
  const tech2 = await t.login('technician');
  await t.admin.put(`/api/users/${tech2.userId}`, { practice_license_no: 'KTV-COMP-2' });
  const nurse = await t.login('nurse');
  const db = t.db;
  let n = 0;
  const patient = () => db.run('INSERT INTO patients(code, full_name, dob, gender) VALUES (?,?,?,?)', `BNC${++n}`, 'Bệnh nhân completion', '1980-01-01', 'M').id;
  const visit = (pid, doctorId = doc.userId) => db.run('INSERT INTO visits(code, patient_id, doctor_id, status, reason) VALUES (?,?,?,?,?)', `LKC${++n}`, pid, doctorId, 'waiting', 'Đau đầu').id;
  const service = (category = 'lab') => db.run('INSERT INTO services(code, name, category, price) VALUES (?,?,?,?)', `SVC${++n}`, `Dịch vụ ${category}`, category, 100000).id;
  const begin = async (pid, c = doc) => {
    const v = visit(pid);
    const s = await c.post(`/api/clinical/visits/${v}/start`);
    assert.equal(s.status, 200, JSON.stringify(s.data));
    return { v, e: s.data.encounter_id };
  };
  const setDx = (c, e) => c.put(`/api/clinical/encounters/${e}`, { dx_primary_icd: 'J06.9', reason: 'Ho, sốt' });
  const order = async (category = 'lab') => {
    const pid = patient();
    const { e, v } = await begin(pid);
    const svc = service(category);
    const o = await doc.post(`/api/clinical/encounters/${e}/orders`, { service_id: svc });
    assert.equal(o.status, 200, JSON.stringify(o.data));
    return { id: o.data.id, e, v, pid, svc };
  };
  return { t, db, doc, tech, tech2, nurse, patient, visit, service, begin, setDx, order };
}

const events = (db, type) => db.all('SELECT * FROM completion_events WHERE event_type = ? ORDER BY id', type);
const credits = (db, eventId) => db.all('SELECT * FROM completion_credits WHERE event_id = ? ORDER BY id', eventId);
const svc = (t) => t.app.ctx.services.completions;

test('CE-01: direct result ghi một event/credit, double-click không nhân đôi', async () => {
  const s = await setup();
  try {
    const { id } = await s.order('procedure');
    const r = await s.doc.post(`/api/clinical/orders/${id}/result`, { result: 'Bình thường' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(r.data, { ok: true });
    const ev = events(s.db, 'service_completed');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].source_type, 'direct_result');
    assert.equal(s.db.get('SELECT status FROM visit_services WHERE id = ?', id).status, 'done');
    const cr = credits(s.db, ev[0].id);
    assert.ok(cr.some(x => x.credit_role === 'performer' && x.user_id === s.doc.userId && x.work_qty === 1));
    assert.ok(cr.some(x => x.credit_role === 'orderer' && x.user_id === s.doc.userId && x.work_qty === 0 && x.pay_eligible === 1));
    assert.equal((await s.doc.post(`/api/clinical/orders/${id}/result`, { result: 'Sửa' })).status, 409);
    assert.equal(events(s.db, 'service_completed').length, 1);
  } finally { await s.t.stop(); }
});

test('CE-02: lab cần duyệt chỉ ghi completion khi approve, credit đúng vai trò', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
    const { id } = await s.order('lab');
    await s.tech.post(`/api/clinical/lab/${id}/collect`);
    await s.tech.post(`/api/clinical/lab/${id}/start`);
    assert.equal((await s.tech.post(`/api/clinical/lab/${id}/result`, { values: [{ name: 'Glucose', value: '5' }] })).status, 200);
    assert.equal(events(s.db, 'service_completed').length, 0, 'resulted chưa completion');
    assert.equal((await s.tech2.post(`/api/clinical/lab/${id}/approve`)).status, 200);
    const ev = events(s.db, 'service_completed');
    assert.equal(ev.length, 1);
    const cr = credits(s.db, ev[0].id);
    const role = (r) => cr.find(x => x.credit_role === r);
    assert.equal(role('collector').user_id, s.tech.userId);
    assert.equal(role('starter').user_id, s.tech.userId);
    assert.equal(role('performer').user_id, s.tech.userId);
    assert.equal(role('approver').user_id, s.tech2.userId);
    assert.equal(role('orderer').user_id, s.doc.userId);
    assert.equal(s.db.get('SELECT result_by FROM clinical_order_results WHERE visit_service_id = ?', id).result_by, s.tech.userId);
    assert.equal(svc(s.t).summary({ from: '2000-01-01', to: '2999-12-31', userId: s.tech.userId }).items[0].work_count, 1);
  } finally { await s.t.stop(); }
});

test('CE-03: tự duyệt bị chặn và không có event', async () => {
  const s = await setup();
  try {
    s.db.run("INSERT INTO settings(key, value) VALUES ('clinical.lab_require_approval', '1')");
    const { id } = await s.order('lab');
    await s.tech.post(`/api/clinical/lab/${id}/collect`);
    await s.tech.post(`/api/clinical/lab/${id}/result`, { values: [{ name: 'Glucose', value: '5' }] });
    assert.equal((await s.tech.post(`/api/clinical/lab/${id}/approve`)).status, 403);
    assert.equal(events(s.db, 'service_completed').length, 0);
  } finally { await s.t.stop(); }
});

test('CE-04: lab không cần duyệt release một event, một người nhiều vai trò tính một việc', async () => {
  const s = await setup();
  try {
    const { id } = await s.order('lab');
    await s.tech.post(`/api/clinical/lab/${id}/collect`);
    const r = await s.tech.post(`/api/clinical/lab/${id}/result`, { values: [{ name: 'Glucose', value: '5' }] });
    assert.equal(r.status, 200); assert.equal(r.data.stage, 'approved');
    const ev = events(s.db, 'service_completed');
    assert.equal(ev.length, 1);
    const cr = credits(s.db, ev[0].id);
    assert.ok(cr.some(x => x.credit_role === 'performer' && x.user_id === s.tech.userId));
    assert.ok(cr.some(x => x.credit_role === 'approver' && x.user_id === s.tech.userId));
    const sum = svc(s.t).summary({ from: '2000-01-01', to: '2999-12-31', userId: s.tech.userId }).items[0];
    assert.equal(sum.work_count, 1);
    assert.equal(sum.work_qty, 1);
    assert.equal(sum.by_role.performer, 1);
    assert.equal(sum.by_role.approver, 1);
  } finally { await s.t.stop(); }
});

test('CE-06: imaging approve ghi event nhưng không đặt visit_services.done', async () => {
  const s = await setup();
  try {
    const { id } = await s.order('imaging');
    assert.equal((await s.doc.post(`/api/clinical/imaging/${id}/report`, { description: 'Mô tả hình ảnh', conclusion: 'Bình thường' })).status, 200);
    assert.equal((await s.doc.post(`/api/clinical/imaging/${id}/approve`)).status, 200);
    const ev = events(s.db, 'service_completed');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].source_type, 'imaging_report');
    assert.equal(s.db.get('SELECT status FROM visit_services WHERE id = ?', id).status, 'ordered');
    const cr = credits(s.db, ev[0].id);
    assert.ok(cr.some(x => x.credit_role === 'reporter' && x.user_id === s.doc.userId && x.work_qty === 1));
    assert.ok(cr.some(x => x.credit_role === 'approver' && x.user_id === s.doc.userId && x.work_qty === 1));
    assert.ok(cr.every(x => x.pay_eligible === 0));
    assert.equal((await s.doc.post(`/api/clinical/imaging/${id}/approve`)).status, 409);
    assert.equal(events(s.db, 'service_completed').length, 1);
  } finally { await s.t.stop(); }
});

test('CE-07: finish ghi exam + visit_closed; queue done chỉ visit_closed', async () => {
  const s = await setup();
  try {
    const pid = s.patient();
    const { e, v } = await s.begin(pid);
    await s.setDx(s.doc, e);
    assert.equal((await s.doc.post(`/api/clinical/encounters/${e}/finish`)).status, 200);
    assert.equal(events(s.db, 'exam_completed').length, 1);
    const closed = events(s.db, 'visit_closed');
    assert.equal(closed.length, 1);
    assert.equal(closed[0].source_type, 'encounter_finish');

    const pid2 = s.patient();
    const v2 = s.db.run("INSERT INTO visits(code, patient_id, doctor_id, status, reason, registered_at) VALUES (?,?,?,?,?,?)",
      `LKQ${Date.now()}`, pid2, s.doc.userId, 'examining', 'Đau', localNow()).id;
    s.db.run("INSERT INTO reception_queue(visit_id, display_no, seq, state) VALUES (?,?,?, 'waiting')", v2, 'A1', 1);
    assert.equal((await s.doc.post(`/api/reception/queue/${v2}/state`, { state: 'done' })).status, 200);
    const closed2 = events(s.db, 'visit_closed').filter(x => x.visit_id === v2);
    assert.equal(closed2.length, 1);
    assert.equal(closed2[0].source_type, 'queue_done');
    assert.equal(events(s.db, 'exam_completed').filter(x => x.visit_id === v2).length, 0);
  } finally { await s.t.stop(); }
});

test('CE-09: lab correction tạo version, không nhân completion/credit', async () => {
  const s = await setup();
  try {
    const { id } = await s.order('lab');
    await s.tech.post(`/api/clinical/lab/${id}/collect`);
    await s.tech.post(`/api/clinical/lab/${id}/result`, { values: [{ name: 'Glucose', value: '5' }] });
    const before = events(s.db, 'service_completed')[0];
    const n0 = credits(s.db, before.id).length;
    assert.equal((await s.tech.post(`/api/clinical/lab/${id}/correct`, { reason: 'Sai giá trị', values: [{ name: 'Glucose', value: '6' }] })).status, 200);
    assert.equal((await s.tech.post(`/api/clinical/lab/${id}/correct`, { reason: 'Sai lần hai', values: [{ name: 'Glucose', value: '7' }] })).status, 200);
    const corr = events(s.db, 'service_corrected');
    assert.deepEqual(corr.map(x => x.source_version), [1, 2]);
    assert.equal(events(s.db, 'service_completed').length, 1);
    assert.equal(credits(s.db, before.id).length, n0);
  } finally { await s.t.stop(); }
});

test('CE-10: lỗi sau record làm rollback event/credit cùng transaction', async () => {
  const s = await setup();
  try {
    const api = svc(s.t);
    assert.throws(() => s.db.tx(() => {
      api.record(null, {
        event_key: 'test:rollback:1', event_type: 'visit_closed', subject_type: 'visit', subject_id: 987654,
        source_type: 'test', transition: 'test', actor_user_id: s.doc.userId,
        occurred_at: new Date().toISOString(), payload_json: {}, credits: [{ user_id: s.doc.userId, credit_role: 'doctor', work_qty: 1 }],
      });
      throw new Error('boom');
    }), /boom/);
    assert.equal(s.db.get("SELECT COUNT(*) AS n FROM completion_events WHERE event_key = 'test:rollback:1'").n, 0);
    assert.equal(s.db.get("SELECT COUNT(*) AS n FROM completion_credits WHERE event_id IN (SELECT id FROM completion_events WHERE event_key = 'test:rollback:1')").n, 0);
  } finally { await s.t.stop(); }
});

test('CE-11: void/refund reversal idempotent, event gốc không đổi', async () => {
  const s = await setup();
  try {
    const { id } = await s.order('procedure');
    await s.doc.post(`/api/clinical/orders/${id}/result`, { result: 'Xong' });
    const original = events(s.db, 'service_completed')[0];
    const api = svc(s.t);
    const v1 = s.db.tx(() => api.reverse(null, { kind: 'void', event_id: original.id, reason: 'Ghi nhầm', actor_user_id: s.doc.userId }));
    const v2 = s.db.tx(() => api.reverse(null, { kind: 'void', event_id: original.id, reason: 'Ghi nhầm', actor_user_id: s.doc.userId }));
    assert.equal(v1.event.id, v2.event.id);
    assert.equal(v2.created, false);
    const rev = events(s.db, 'service_reversed').find(x => x.reversal_kind === 'void');
    assert.ok(rev);
    const neg = credits(s.db, rev.id);
    assert.ok(neg.length > 0 && neg.every(x => x.work_qty <= 0 && x.amount <= 0));
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM completion_events WHERE id = ?', original.id).n, 1);

    const r1 = s.db.tx(() => api.reverse(null, {
      kind: 'refund', refund_id: 4242, actor_user_id: s.doc.userId, reason: 'Hoàn tiền',
      allocations: [{ visit_service_id: id, credits: [{ user_id: s.doc.userId, credit_role: 'performer', pay_eligible: 1, amount: 100000 }] }],
    }));
    const r2 = s.db.tx(() => api.reverse(null, {
      kind: 'refund', refund_id: 4242, actor_user_id: s.doc.userId, reason: 'Hoàn tiền',
      allocations: [{ visit_service_id: id, credits: [{ user_id: s.doc.userId, credit_role: 'performer', pay_eligible: 1, amount: 100000 }] }],
    }));
    assert.equal(r1.event.id, r2.event.id);
    const refundCredits = credits(s.db, r1.event.id);
    assert.equal(refundCredits.length, 1);
    assert.equal(refundCredits[0].work_qty, 0);
    assert.equal(refundCredits[0].amount, -100000);
  } finally { await s.t.stop(); }
});

test('CE-12: replay cùng event_key khác payload giữ bản đầu, không merge credit', async () => {
  const s = await setup();
  try {
    const api = svc(s.t);
    const input = {
      event_key: 'test:replay:1', event_type: 'visit_closed', subject_type: 'visit', subject_id: 654321,
      source_type: 'test', transition: 'test', actor_user_id: s.doc.userId,
      occurred_at: '2026-12-30T10:00:00.000Z', payload_json: { v: 1 },
      credits: [{ user_id: s.doc.userId, credit_role: 'doctor', work_qty: 1 }],
    };
    const a = api.record(null, input);
    const b = api.record(null, { ...input, payload_json: { v: 2 }, credits: [{ user_id: s.nurse.userId, credit_role: 'doctor', work_qty: 1 }] });
    assert.equal(a.id, b.id);
    assert.equal(JSON.parse(b.payload_json).v, 1);
    assert.deepEqual(credits(s.db, a.id).map(x => x.user_id), [s.doc.userId]);
  } finally { await s.t.stop(); }
});

test('CE-13: occurred_at UTC quy về đúng ngày VN cho summary', async () => {
  const s = await setup();
  try {
    s.db.run("UPDATE settings SET value = '2020-01-01T00:00:00.000Z' WHERE key = 'completion.go_live_at'");
    const api = svc(s.t);
    api.record(null, {
      event_key: 'test:tz:1', event_type: 'visit_closed', subject_type: 'visit', subject_id: 654322,
      source_type: 'test', transition: 'test', actor_user_id: s.doc.userId,
      occurred_at: '2026-12-30T23:30:00.000Z', payload_json: {},
      credits: [{ user_id: s.doc.userId, credit_role: 'doctor', work_qty: 1 }],
    });
    const yes = api.summary({ from: '2026-12-31', to: '2026-12-31', userId: s.doc.userId });
    assert.equal(yes.pre_contract, false);
    assert.equal(yes.items[0].work_count, 1);
    const no = api.summary({ from: '2026-12-30', to: '2026-12-30', userId: s.doc.userId });
    assert.equal(no.items.length, 0);
  } finally { await s.t.stop(); }
});

test('CE-14: response/cột legacy direct result giữ nguyên', async () => {
  const s = await setup();
  try {
    const { id } = await s.order('procedure');
    const r = await s.doc.post(`/api/clinical/orders/${id}/result`, { result: 'WBC 7.2' });
    assert.deepEqual(r.data, { ok: true });
    const vs = s.db.get('SELECT status, result, result_at FROM visit_services WHERE id = ?', id);
    assert.equal(vs.status, 'done');
    assert.equal(vs.result, 'WBC 7.2');
    assert.ok(vs.result_at);
    assert.equal(s.db.get('SELECT result_by FROM clinical_order_results WHERE visit_service_id = ?', id).result_by, s.doc.userId);
    const list = await s.doc.get('/api/clinical/orders?status=done');
    assert.equal(list.status, 200);
    assert.equal(list.data.find(x => x.id === id).result_by, s.doc.userId);
  } finally { await s.t.stop(); }
});
