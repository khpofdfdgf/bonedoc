// Module app Điều dưỡng trên điện thoại (/m, nhóm DD đợt 4). KHÔNG có menu. Chỉ phần API sẵn có (clinical) chưa đủ:
//  - hàng chờ kèm "đã đo sinh hiệu chưa" + số thứ tự hiển thị (clinical/queue không có),
//  - thông tin nhận diện người bệnh (họ tên + năm sinh + mã) cho màn hình đo sinh hiệu / thủ thuật,
//  - danh sách thủ thuật (dịch vụ nhóm 'procedure') kèm nhận diện người bệnh (clinical/orders không có năm sinh).
// Ghi dữ liệu vẫn qua API clinical (PUT encounters/:id/vitals, POST encounters/:id/allergy, POST orders/:id/result) để giữ đúng quyền + nhật ký.
// Quyền xem = quyền "queue" của clinical.accessReason cho điều dưỡng: cùng chi nhánh, lượt đang chờ/đang khám.
const NURSE = ['nurse'];
const VITAL_KEYS = ['temp', 'pulse', 'bp_sys', 'bp_dia', 'resp', 'spo2', 'weight', 'height', 'waist', 'glucose'];

module.exports = {
  name: 'm_dd',
  routes(r, ctx) {
    const { db } = ctx;
    const branchOf = (q) => q.user.branch_id ?? 1;
    const json = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
    const todayStr = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
    const hasVitals = (s) => { const v = json(s, {}); return VITAL_KEYS.some((k) => v[k] != null); };
    const minutesSince = (s) => { const t = Date.parse(String(s || '').replace(' ', 'T')); return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null; };
    const person = (x) => ({ patient_id: x.patient_id, patient_code: x.patient_code, full_name: x.full_name, dob: x.dob, gender: x.gender });

    // Hàng chờ của chi nhánh: người đang chờ/đang khám hôm nay, kèm việc đã đo sinh hiệu chưa. ?room= lọc phòng.
    r.get('/api/m/dd/queue', NURSE, (q) => {
      const room = q.query.room ? String(q.query.room) : null;
      const rows = db.all(`SELECT v.id AS visit_id, v.code, v.room, v.queue_no, v.priority, v.status, v.registered_at, rq.display_no,
          p.id AS patient_id, p.code AS patient_code, p.full_name, p.dob, p.gender, (p.allergy IS NOT NULL AND p.allergy <> '') AS has_allergy,
          e.id AS encounter_id, e.vitals AS vitals
        FROM visits v JOIN patients p ON p.id = v.patient_id LEFT JOIN reception_queue rq ON rq.visit_id = v.id
        LEFT JOIN clinical_encounters e ON e.visit_id = v.id
        WHERE v.status IN ('waiting','examining') AND substr(v.registered_at,1,10) = ? AND COALESCE(v.branch_id, 1) = ? AND (? IS NULL OR v.room = ?)
        ORDER BY (v.status = 'examining') ASC, v.priority DESC, v.queue_no, v.id LIMIT 200`, todayStr(), branchOf(q), room, room);
      const items = rows.map(({ vitals, registered_at, ...x }) => ({ ...x, has_allergy: !!x.has_allergy, vitals_done: hasVitals(vitals), wait_minutes: minutesSince(registered_at) }));
      const rooms = [...new Set(items.map((x) => x.room).filter(Boolean))].sort();
      q.audit('view', 'queue', 0, { via: 'm_dd' });
      return { items, rooms, pending: items.filter((x) => !x.vitals_done).length };
    });

    // Một lượt khám: nhận diện + dị ứng + sinh hiệu hiện có (encounter_id null nếu chưa mở bệnh án: gọi POST /api/clinical/visits/:id/open).
    r.get('/api/m/dd/visits/:id', NURSE, (q) => {
      const v = db.get(`SELECT v.id AS visit_id, v.code, v.room, v.queue_no, v.status, v.branch_id, v.priority, rq.display_no,
          p.id AS patient_id, p.code AS patient_code, p.full_name, p.dob, p.gender, p.allergy
        FROM visits v JOIN patients p ON p.id = v.patient_id LEFT JOIN reception_queue rq ON rq.visit_id = v.id WHERE v.id = ?`, Number(q.params.id));
      if (!v) q.fail(404, 'Không thấy lượt khám');
      if ((v.branch_id ?? 1) !== branchOf(q) || !['waiting', 'examining'].includes(v.status)) q.fail(403, 'Lượt khám không thuộc chi nhánh của bạn hoặc không còn chờ/đang khám');
      const e = db.get('SELECT id, status, vitals FROM clinical_encounters WHERE visit_id = ?', v.visit_id);
      q.audit('view', 'patient_record', v.patient_id, { via: 'm_dd', visit_id: v.visit_id });
      return { ...person(v), visit_id: v.visit_id, code: v.code, room: v.room, queue_no: v.queue_no, display_no: v.display_no, status: v.status, allergy: v.allergy || '',
        encounter_id: e?.id ?? null, locked: e ? ['completed', 'signed'].includes(e.status) : false, vitals: e ? json(e.vitals, {}) : {} };
    });

    // Thủ thuật giao điều dưỡng = dịch vụ nhóm 'procedure'. state=open (chờ làm, lượt đang chờ/khám) | done (đã xong hôm nay)
    const taskRows = (q, state, id) => db.all(`SELECT vs.id, vs.visit_id, vs.status, vs.quantity, vs.result, vs.result_at, s.name AS service_name, n.note,
        v.room, v.queue_no, v.status AS visit_status, rq.display_no, p.id AS patient_id, p.code AS patient_code, p.full_name, p.dob, p.gender
      FROM visit_services vs JOIN services s ON s.id = vs.service_id AND s.category = 'procedure'
      JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id LEFT JOIN reception_queue rq ON rq.visit_id = v.id
      LEFT JOIN clinical_order_notes n ON n.visit_service_id = vs.id
      WHERE COALESCE(v.branch_id, 1) = ? AND (? IS NULL OR vs.id = ?) AND
        -- Như GET /api/clinical/orders (accessReason): điều dưỡng chỉ xem lượt đang chờ/đang khám, kể cả thủ thuật đã xong
        v.status IN ('waiting','examining') AND
        (CASE WHEN ? = 'done' THEN vs.status = 'done' AND substr(COALESCE(vs.result_at, ''), 1, 10) = ?
              ELSE vs.status = 'ordered' END)
      ORDER BY vs.id LIMIT 200`, branchOf(q), id ?? null, id ?? null, state, todayStr());
    r.get('/api/m/dd/tasks', NURSE, (q) => {
      const state = q.query.state === 'done' ? 'done' : 'open';
      const items = taskRows(q, state).map((x) => ({ id: x.id, visit_id: x.visit_id, status: x.status, quantity: x.quantity, service_name: x.service_name, note: x.note ?? null,
        room: x.room, display_no: x.display_no, result_at: x.result_at, ...person(x) }));
      q.audit('view', 'orders', 0, { via: 'm_dd', state });
      return { state, items };
    });
    r.get('/api/m/dd/tasks/:id', NURSE, (q) => {
      const row = db.get('SELECT status FROM visit_services WHERE id = ?', Number(q.params.id));
      if (!row) q.fail(404, 'Không thấy thủ thuật');
      const x = taskRows(q, row.status === 'done' ? 'done' : 'open', Number(q.params.id))[0];
      if (!x) q.fail(403, 'Thủ thuật không thuộc chi nhánh của bạn hoặc không còn ở trạng thái thao tác được');
      q.audit('view', 'patient_record', x.patient_id, { via: 'm_dd', visit_service_id: x.id });
      return { id: x.id, visit_id: x.visit_id, status: x.status, quantity: x.quantity, service_name: x.service_name, note: x.note ?? null, result: x.result ?? null,
        result_at: x.result_at, room: x.room, display_no: x.display_no, ...person(x) };
    });
  },
};
