'use strict';
// TD-16: phòng khám, thiết bị đi kèm, lịch bảo trì, dịch vụ cần thiết bị riêng.
// Không giữ trạng thái ở cấp module: make(db) trả về hàm gắn với một CSDL (một phòng khám).

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS reception_equipment(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,   -- type: ultrasound, endoscope, xray, ecg, lab_analyzer...
    room TEXT, status TEXT NOT NULL DEFAULT 'active',      -- active | maintenance | retired
    note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_equip_room ON reception_equipment(room, type);
  -- Lịch bảo trì của phòng hoặc thiết bị: trong khoảng from_at..to_at đối tượng không dùng được.
  CREATE TABLE IF NOT EXISTS reception_maintenance(
    id INTEGER PRIMARY KEY, target_type TEXT NOT NULL, target TEXT NOT NULL,   -- target_type: room (target = mã phòng) | equipment (target = mã thiết bị)
    from_at TEXT NOT NULL, to_at TEXT NOT NULL, kind TEXT DEFAULT 'scheduled', reason TEXT,   -- kind: scheduled | repair
    status TEXT NOT NULL DEFAULT 'planned',                 -- planned | done | cancelled
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, done_at TEXT, done_note TEXT);
  CREATE INDEX IF NOT EXISTS ix_maint_target ON reception_maintenance(target_type, target, from_at);
  -- Dịch vụ (bảng services của tài chính) cần loại thiết bị nào.
  CREATE TABLE IF NOT EXISTS reception_service_equipment(
    service_id INTEGER NOT NULL, equip_type TEXT NOT NULL, PRIMARY KEY(service_id, equip_type));
  `);
  for (const [col, ddl] of [['status', "TEXT NOT NULL DEFAULT 'active'"], ['capacity', 'INTEGER DEFAULT 1'], ['kind', "TEXT DEFAULT 'general'"]])
    if (!db.hasColumn('reception_rooms', col)) db.exec(`ALTER TABLE reception_rooms ADD COLUMN ${col} ${ddl}`);
}

const ROOM_KINDS = ['general', 'ultrasound', 'lab', 'procedure', 'other'];
const isLocal = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

function make(db) {
  const maintOverlap = (type, target, start, end) => db.get(
    "SELECT id, reason FROM reception_maintenance WHERE target_type = ? AND target = ? AND status = 'planned' AND from_at < ? AND to_at > ? LIMIT 1", type, target, end, start);
  // Lý do phòng không dùng được trong khoảng start..end (null = dùng được). Phòng chưa khai báo coi như dùng được.
  function roomBlocked(code, start, end) {
    if (!code) return null;
    const rm = db.get('SELECT active, status FROM reception_rooms WHERE code = ?', code);
    if (rm) {
      if (!rm.active) return 'Phòng ' + code + ' đang tắt';
      if (rm.status === 'maintenance') return 'Phòng ' + code + ' đang bảo trì';
    }
    return maintOverlap('room', code, start, end) ? 'Phòng ' + code + ' có lịch bảo trì trong khung giờ này' : null;
  }
  const requiredTypes = (serviceId) => serviceId ? db.all('SELECT equip_type FROM reception_service_equipment WHERE service_id = ?', Number(serviceId)).map(x => x.equip_type) : [];
  // Thiết bị loại `type` ở phòng `room` còn rảnh trong start..end?
  function equipmentFree(room, type, start, end, excludeApptId = null) {
    const eq = db.all("SELECT code FROM reception_equipment WHERE room = ? AND type = ? AND status = 'active'", room, type)
      .filter(e => !maintOverlap('equipment', e.code, start, end));
    if (!eq.length) return false;
    const services = db.all('SELECT service_id FROM reception_service_equipment WHERE equip_type = ?', type).map(x => x.service_id);
    if (!services.length) return true;
    const used = db.get(`SELECT COUNT(*) n FROM appointments WHERE room = ? AND service_id IN (${services.map(() => '?').join(',')}) AND status IN ('pending','confirmed','arrived','in_progress')
      AND start_at < ? AND end_at > ? AND (? IS NULL OR id <> ?)`, room, ...services, end, start, excludeApptId, excludeApptId).n;
    return used < eq.length;
  }
  // Kiểm tra đặt dịch vụ vào phòng. Trả { room } (có thể là phòng được chọn tự động) hoặc { error }.
  function serviceRoom(serviceId, room, start, end, excludeApptId = null) {
    const types = requiredTypes(serviceId);
    if (room) { const b = roomBlocked(room, start, end); if (b) return { error: b }; }
    if (!types.length) return { room: room || null };
    const okIn = (rm) => !roomBlocked(rm, start, end) && types.every(t => equipmentFree(rm, t, start, end, excludeApptId));
    if (room) return okIn(room) ? { room } : { error: `Phòng ${room} không có thiết bị cần cho dịch vụ này (${types.join(', ')}) hoặc thiết bị đang bận/bảo trì` };
    const cand = db.all('SELECT DISTINCT room FROM reception_equipment WHERE room IS NOT NULL AND type = ?', types[0]).map(x => x.room).find(okIn);
    return cand ? { room: cand } : { error: `Không có phòng nào có thiết bị rảnh cho dịch vụ này (${types.join(', ')})` };
  }
  return { roomBlocked, requiredTypes, equipmentFree, serviceRoom };
}

// h: { db, fail, RW, MGR } từ reception.js
function routes(r, h) {
  const { db, fail } = h;
  const MGR = ['manager'], VIEW = ['manager', 'receptionist', 'nurse', 'doctor'];
  const equipView = (e) => ({ ...e, under_maintenance: !!db.get("SELECT 1 FROM reception_maintenance WHERE target_type = 'equipment' AND target = ? AND status = 'planned' AND from_at <= ? AND to_at > ?", e.code, h.nowLocal(), h.nowLocal()) });
  r.get('/api/reception/equipment', VIEW, () => db.all('SELECT * FROM reception_equipment ORDER BY room, code').map(equipView));
  r.post('/api/reception/equipment', MGR, (q) => {
    const b = q.body, code = String(b.code ?? '').trim().toUpperCase(), name = String(b.name ?? '').trim(), type = String(b.type ?? '').trim().toLowerCase();
    if (!/^[A-Z0-9_-]{2,30}$/.test(code)) fail(400, 'code: 2-30 ký tự chữ/số/gạch', { field: 'code' });
    if (!name || name.length > 120) fail(400, 'name: bắt buộc, tối đa 120 ký tự', { field: 'name' });
    if (!/^[a-z0-9_]{2,30}$/.test(type)) fail(400, 'type: 2-30 ký tự chữ thường/số/gạch dưới (vd. ultrasound)', { field: 'type' });
    if (b.room && !db.get('SELECT 1 FROM reception_rooms WHERE code = ?', String(b.room))) fail(400, 'room: phòng chưa có trong danh mục', { field: 'room' });
    const { id } = db.run('INSERT INTO reception_equipment(code, name, type, room, note, created_by) VALUES (?,?,?,?,?,?)', code, name, type, b.room || null, b.note ? String(b.note).slice(0, 300) : null, q.user.id);
    q.audit('create', 'equipment', id, { code, type, room: b.room || null }); return { id };
  });
  r.put('/api/reception/equipment/:id', MGR, (q) => {
    const e = db.get('SELECT * FROM reception_equipment WHERE id = ?', Number(q.params.id)); if (!e) fail(404, 'Không thấy thiết bị');
    const b = q.body;
    if (b.status != null && !['active', 'maintenance', 'retired'].includes(b.status)) fail(400, 'status: active | maintenance | retired');
    if (b.room != null && b.room !== '' && !db.get('SELECT 1 FROM reception_rooms WHERE code = ?', String(b.room))) fail(400, 'room: phòng chưa có trong danh mục');
    db.run('UPDATE reception_equipment SET name = ?, type = ?, room = ?, status = ?, note = ? WHERE id = ?', b.name ? String(b.name).slice(0, 120) : e.name,
      b.type ? String(b.type).toLowerCase() : e.type, b.room === undefined ? e.room : (b.room || null), b.status ?? e.status, b.note === undefined ? e.note : b.note, e.id);
    q.audit('update', 'equipment', e.id, { status: b.status, room: b.room }); return { ok: true };
  });
  r.get('/api/reception/maintenance', VIEW, (q) => db.all("SELECT * FROM reception_maintenance WHERE (? IS NULL OR status = ?) ORDER BY from_at DESC LIMIT 300", q.query.status ?? null, q.query.status ?? null));
  r.post('/api/reception/maintenance', MGR, (q) => {
    const b = q.body;
    if (!['room', 'equipment'].includes(b.target_type)) fail(400, 'target_type: room | equipment', { field: 'target_type' });
    const target = String(b.target ?? '').trim();
    if (b.target_type === 'room' ? !db.get('SELECT 1 FROM reception_rooms WHERE code = ?', target) : !db.get('SELECT 1 FROM reception_equipment WHERE code = ?', target)) fail(404, 'Không thấy đối tượng bảo trì', { field: 'target' });
    if (!isLocal(b.from_at) || !isLocal(b.to_at) || b.to_at <= b.from_at) fail(400, 'from_at/to_at: YYYY-MM-DDTHH:mm, to_at sau from_at');
    const kind = b.kind === 'repair' ? 'repair' : 'scheduled';
    const { id } = db.run('INSERT INTO reception_maintenance(target_type, target, from_at, to_at, kind, reason, created_by) VALUES (?,?,?,?,?,?,?)', b.target_type, target, b.from_at, b.to_at, kind, b.reason ? String(b.reason).slice(0, 300) : null, q.user.id);
    // lịch hẹn đã đặt trùng khoảng bảo trì cần dời: trả về để lễ tân xử lý
    const col = b.target_type === 'room' ? 'room' : null;
    const affected = col ? db.all("SELECT id, code, doctor_id, start_at, status FROM appointments WHERE room = ? AND status IN ('pending','confirmed') AND start_at < ? AND end_at > ? ORDER BY start_at", target, b.to_at, b.from_at) : [];
    q.audit('create', 'maintenance', id, { target_type: b.target_type, target, from_at: b.from_at, to_at: b.to_at, affected: affected.length });
    return { id, affected_appointments: affected };
  });
  r.post('/api/reception/maintenance/:id/:action', MGR, (q) => {
    const m = db.get('SELECT * FROM reception_maintenance WHERE id = ?', Number(q.params.id)); if (!m) fail(404, 'Không thấy lịch bảo trì');
    if (!['done', 'cancel'].includes(q.params.action)) fail(404, 'Không có thao tác này');
    if (m.status !== 'planned') fail(409, 'Lịch bảo trì đã đóng');
    db.run('UPDATE reception_maintenance SET status = ?, done_at = ?, done_note = ? WHERE id = ?', q.params.action === 'done' ? 'done' : 'cancelled', h.nowLocal(), q.body.note ? String(q.body.note).slice(0, 300) : null, m.id);
    q.audit(q.params.action === 'done' ? 'maintenance_done' : 'maintenance_cancel', 'maintenance', m.id); return { ok: true };
  });
  r.get('/api/reception/service-requirements', VIEW, () => db.all('SELECT se.service_id, se.equip_type, s.name AS service_name FROM reception_service_equipment se LEFT JOIN services s ON s.id = se.service_id ORDER BY se.service_id'));
  r.post('/api/reception/service-requirements', MGR, (q) => {
    const sid = Number(q.body.service_id), type = String(q.body.equip_type ?? '').trim().toLowerCase();
    if (!db.get('SELECT 1 FROM services WHERE id = ?', sid)) fail(404, 'Không thấy dịch vụ', { field: 'service_id' });
    if (!/^[a-z0-9_]{2,30}$/.test(type)) fail(400, 'equip_type không hợp lệ', { field: 'equip_type' });
    db.run('INSERT OR IGNORE INTO reception_service_equipment(service_id, equip_type) VALUES (?,?)', sid, type);
    q.audit('create', 'service_requirement', sid, { equip_type: type }); return { ok: true };
  });
  r.del('/api/reception/service-requirements/:id/:type', MGR, (q) => {
    db.run('DELETE FROM reception_service_equipment WHERE service_id = ? AND equip_type = ?', Number(q.params.id), q.params.type);
    q.audit('delete', 'service_requirement', q.params.id, { equip_type: q.params.type }); return { ok: true };
  });
}

module.exports = { migrate, make, routes, ROOM_KINDS };
