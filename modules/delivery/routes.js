// API Giao thuốc. Vòng đời: packed -> assigned -> in_transit -> delivered | failed -> (assigned lại | returned); packed/assigned -> cancelled.
const runtime = require('../../core/runtime');
const crypto = require('node:crypto');
const L = require('./lib');
const { patientIds } = require('../pa/common');

const DISPATCH = ['perm:delivery.dispatch'];
const ACTORS = ['shipper', 'partner'];
const SHIP_COLS = 'd.id, d.code, d.branch_id, d.status, d.source_type, d.source_id, d.recipient_name, d.recipient_phone, d.address, d.note, d.courier_note, d.cod_amount, d.fee, d.requires_cold, d.assigned_to, d.carrier_partner_id, d.attempts, d.scheduled_at, d.picked_at, d.delivered_at, d.created_at, d.updated_at, d.temp_pickup, d.temp_pickup_reason, d.temp_deliver, d.temp_deliver_reason';

module.exports = function routes(r, ctx) {
  const { services } = ctx;   // db theo yêu cầu lấy từ q.db; ctx.db chỉ dùng cho timer
  const messenger = L.makeMessenger();
  const smsGw = () => ctx.platform?.services?.sms ?? null;   // cổng SMS dùng chung (không có nền tảng: undefined, giữ cách mô phỏng cũ)
  const clinicName = (q) => q.db.get("SELECT value FROM settings WHERE key = 'clinic_name'")?.value || ctx.tenant?.name || 'Phong kham';
  const isLogistics = (u) => u.kind === 'partner' && u.partner_type === 'logistics' && u.partner_id != null;
  const cfgOf = (q) => L.config(q.db, q.legal);

  // ---- Xóa ảnh và chữ ký quá thời hạn lưu. Mỗi phòng khám một timer (routes() chạy một lần cho mỗi phòng khám).
  function purgeExpired(now = new Date()) {
    const cfg = L.config(ctx.db, ctx.legal);
    const ago = (days) => L.localIso(new Date(now.getTime() - days * 86400e3));
    const at = L.localIso(now);
    // Ảnh: sau photo_retention_days. Chữ ký: sau signature_retention_days. Tọa độ: sau gps_retention_days. Bỏ qua ảnh có cờ giữ do khiếu nại.
    const photos = ctx.db.all('SELECT id FROM delivery_proofs WHERE legal_hold = 0 AND photo IS NOT NULL AND at < ?', ago(cfg.photo_retention_days));
    const sigs = ctx.db.all('SELECT id FROM delivery_proofs WHERE legal_hold = 0 AND signature IS NOT NULL AND at < ?', ago(cfg.signature_retention_days));
    const gps = ctx.db.all('SELECT id FROM delivery_proofs WHERE lat IS NOT NULL AND at < ?', ago(cfg.gps_retention_days));
    ctx.db.run('DELETE FROM delivery_client_refs WHERE at < ?', ago(30));   // client_ref chỉ cần nhớ đủ lâu để chống bấm trùng / gửi lại
    if (!photos.length && !sigs.length && !gps.length) return 0;
    ctx.db.tx(() => {
      for (const p of photos) ctx.db.run('UPDATE delivery_proofs SET photo = NULL, purged_at = ? WHERE id = ?', at, p.id);
      for (const p of sigs) ctx.db.run('UPDATE delivery_proofs SET signature = NULL, purged_at = COALESCE(purged_at, ?) WHERE id = ?', at, p.id);
      for (const p of gps) ctx.db.run('UPDATE delivery_proofs SET lat = NULL, lng = NULL WHERE id = ?', p.id);
      ctx.db.run('INSERT INTO audit_log(action, entity, detail) VALUES (?,?,?)', 'delivery.proof_purge', 'delivery_proof',
        JSON.stringify({ photos: photos.length, signatures: sigs.length, gps: gps.length, retention_days: cfg.photo_retention_days }));
    });
    return photos.length + sigs.length + gps.length;
  }
  const safePurge = runtime.leaderOnly(() => { try { purgeExpired(); } catch { /* CSDL đã đóng hoặc đang bận: lần sau */ } });   // xóa dữ liệu: chỉ tiến trình chủ
  setTimeout(safePurge, 5000).unref();
  setInterval(safePurge, 6 * 3600e3).unref();

  services.delivery = {
    statusOf: (id) => ctx.db.get('SELECT status FROM deliveries WHERE id = ?', Number(id))?.status ?? null,
    quoteFee: ({ branch_id, distance_km, order_value } = {}) => L.quoteFee(ctx.db, L.config(ctx.db, ctx.legal),
      { region_id: ctx.db.get('SELECT region_id FROM branches WHERE id = ?', Number(branch_id) || 1)?.region_id ?? 1, distance_km, order_value }),
    purgeNow: (now) => purgeExpired(now),
    mockOutbox: () => messenger.outbox.slice(),
  };

  // ---- Tiện ích
  const ev = (q, d, event, o = {}) => q.db.run(
    'INSERT INTO delivery_events(delivery_id, event, from_status, to_status, user_id, actor, detail, lat, lng, at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    d.id, event, o.from ?? null, o.to ?? null, q.user?.id ?? null, q.user?.full_name ?? null,
    o.detail == null ? null : (typeof o.detail === 'string' ? o.detail : JSON.stringify(o.detail)), null, null, L.localIso());
  const load = (q, id) => q.db.get('SELECT * FROM deliveries WHERE id = ?', Number(id)) || q.fail(404, 'Không thấy đơn giao');
  // Quyền trên một đơn: điều phối (quyền delivery.dispatch, trong phạm vi kho) hoặc người thực hiện (người giao được gán / đối tác vận chuyển của đơn).
  const who = (q, d) => {
    const u = q.user, partner = u.kind === 'partner';
    return {
      dispatch: !partner && u.can('delivery.dispatch') && q.scope.has(d.branch_id, 'pharmacy'),
      actor: partner ? (isLogistics(u) && d.carrier_partner_id === u.partner_id) : (u.roles.includes('shipper') && d.assigned_to === u.id),
    };
  };
  const mustDispatch = (q, d) => { if (!who(q, d).dispatch) q.fail(403, 'Đơn không thuộc phạm vi của bạn'); };
  // Người giao / đối tác vận chuyển: đơn không thuộc mình trả 404 giống đơn không tồn tại (không dò được id). Điều phối giữ 403.
  const notFound = (q) => { if (q.user.kind !== 'partner' && q.user.can('delivery.dispatch')) q.fail(403, 'Đơn không thuộc phạm vi của bạn'); q.fail(404, 'Không thấy đơn giao'); };
  const mustActor = (q, d) => { if (!who(q, d).actor) { if (q.user.kind !== 'partner' && q.user.can('delivery.dispatch')) q.fail(403, 'Đơn này không được giao cho bạn'); q.fail(404, 'Không thấy đơn giao'); } };
  // Người giao không được biết lý do pháp lý có tên thuốc, nhóm thuốc, mã đơn thuốc: chỉ nhận lời chung.
  const GENERIC_BLOCK = { code: 'not_deliverable', message: 'Đơn không giao được, liên hệ điều phối' };
  const blocksFor = (w, blocks) => (w.dispatch || !blocks.length ? blocks : [GENERIC_BLOCK]);
  // Sự kiện người giao được thấy kèm chi tiết; còn lại (lý do hủy, hoàn, phí, giữ ảnh...) là lời tự do của điều phối nên ẩn chi tiết.
  const ACTOR_EVENTS = new Set(['assign', 'reassign', 'redeliver', 'pickup', 'delivered', 'failed', 'otp_resend', 'otp_reset', 'otp_wrong', 'otp_locked', 'otp_failed', 'cod_submitted', 'cold_temp']);
  const move = (q, d, from, to, sets = {}) => {
    const cols = Object.keys(sets);
    const res = q.db.run(`UPDATE deliveries SET status = ?, updated_at = ?${cols.map(c => `, ${c} = ?`).join('')} WHERE id = ? AND status IN (${from.map(() => '?').join(',')})`,
      to, L.localIso(), ...cols.map(c => sets[c]), d.id, ...from);
    if (!res.changes) q.fail(409, 'Trạng thái đơn vừa thay đổi, hãy tải lại');
  };
  const reason = (q, v, field = 'reason') => { const s = String(v ?? '').trim(); if (s.length < 3) q.fail(400, 'Cần ghi lý do', { field }); return s.slice(0, 500); };
  const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;   // ngày có thật (không nhận 2026-02-31, 2026-13-01)
  const dayAdd = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

  // client_ref (app người giao): cùng người dùng, cùng client_ref, cùng thao tác + nội dung -> trả lại kết quả cũ (có replayed: true), không làm lại.
  // Khác thao tác / đơn / nội dung -> 409. Chỉ kết quả thành công được lưu, nên lỗi (ví dụ mã sai) vẫn thử lại được bằng cùng client_ref.
  // shortcut: ghi kết quả sau khi xử lý xong chứ không cùng giao dịch với thao tác; chỉ ảnh hưởng khi tiến trình dừng giữa hai lệnh, lúc đó bản gửi lại gặp 409 trạng thái như cũ.
  const REF_RE = /^[A-Za-z0-9_-]{8,64}$/;
  function once(q, d, action, run) {
    const ref = q.body?.client_ref;
    if (ref === undefined || ref === null || ref === '') return run();
    if (typeof ref !== 'string' || !REF_RE.test(ref)) q.fail(400, 'client_ref không hợp lệ (8-64 ký tự: chữ, số, gạch nối, gạch dưới)', { field: 'client_ref' });
    const { client_ref, ...rest } = q.body;
    const hash = crypto.createHash('sha256').update(JSON.stringify(Object.keys(rest).sort().map((k) => [k, rest[k]]))).digest('hex');
    const old = q.db.get('SELECT action, delivery_id, body_hash, response FROM delivery_client_refs WHERE user_id = ? AND client_ref = ?', q.user.id, String(ref));
    if (old) {
      if (old.action !== action || old.delivery_id !== d.id || old.body_hash !== hash) q.fail(409, 'client_ref này đã dùng cho thao tác khác hoặc nội dung khác. Mỗi lần bấm mới cần client_ref mới', { field: 'client_ref', conflict: true });
      return { ...JSON.parse(old.response), replayed: true };
    }
    const res = run();
    q.db.run('INSERT INTO delivery_client_refs(user_id, client_ref, action, delivery_id, body_hash, response, at) VALUES (?,?,?,?,?,?,?)', q.user.id, String(ref), action, d.id, hash, JSON.stringify(res), L.localIso());
    return res;
  }
  // GT-25: nhiệt độ lúc nhận / lúc giao của đơn cần lạnh. Trả null với đơn không cần lạnh (bỏ qua trường nhiệt độ).
  function coldReading(q, d, when) {
    if (!d.requires_cold) return null;
    const b = q.body, label = when === 'pickup' ? 'lúc nhận hàng' : 'lúc giao hàng';
    if (b.temp_c === undefined || b.temp_c === null || String(b.temp_c).trim() === '') q.fail(400, `Đơn cần bảo quản lạnh: nhập nhiệt độ ${label} (°C)`, { field: 'temp_c' });
    const temp = L.parseTemp(q.fail, b.temp_c, 'temp_c');
    let why = null;
    if (L.tempOut(temp)) {
      why = String(b.temp_reason ?? '').trim();
      if (why.length < 3) q.fail(400, `Nhiệt độ ${temp} °C ngoài khoảng ${L.COLD_MIN}-${L.COLD_MAX} °C: ghi lý do (ví dụ mở thùng lâu, đá hết lạnh)`, { field: 'temp_reason', out_of_range: true });
      why = why.slice(0, 300);
    }
    return { temp, why, out: !!why, label };
  }
  // Ghi sự kiện nhiệt độ; ngoài khoảng thì thêm sự kiện cảnh báo cho điều phối và nhật ký. Trả danh sách cảnh báo cho người giao.
  function logCold(q, d, when, c) {
    ev(q, d, 'cold_temp', { detail: { when, temp: c.temp, out: c.out, reason: c.why } });
    if (!c.out) return [];
    ev(q, d, 'cold_alert', { detail: { kind: 'temp_out', when, temp: c.temp, reason: c.why } });
    q.audit('delivery.cold_alert', 'delivery', d.id, { when, temp: c.temp, reason: c.why });
    return [{ code: 'cold_temp_out', message: `Nhiệt độ ${c.label} ${c.temp} °C ngoài khoảng ${L.COLD_MIN}-${L.COLD_MAX} °C. Đã báo điều phối` }];
  }
  const view = (d, cfg, forActor, dispatch = false) => ({
    cold: d.requires_cold ? { min: L.COLD_MIN, max: L.COLD_MAX, max_hours: cfg.cold_max_hours, temp_pickup: d.temp_pickup ?? null, temp_deliver: d.temp_deliver ?? null,
      ...(dispatch ? { temp_pickup_reason: d.temp_pickup_reason ?? null, temp_deliver_reason: d.temp_deliver_reason ?? null } : {}),
      alerts: L.coldAlerts(d, cfg).map(a => (dispatch ? a : { code: a.code, message: a.message })) } : null,
    id: d.id, code: d.code, branch_id: d.branch_id, status: d.status, source_type: d.source_type, recipient_name: d.recipient_name,
    recipient_phone: forActor ? d.recipient_phone : L.maskPhone(d.recipient_phone), address: d.address,
    // Đơn thuốc: người giao chỉ nhận courier_note do dược sĩ/điều phối đặt (không lộ ghi chú tự do). Đơn đối tác giữ note.
    note: dispatch || d.source_type !== 'prescription' ? d.note : (d.courier_note ?? null), courier_note: d.courier_note ?? null,
    cod_amount: d.cod_amount || 0, fee: d.fee || 0, requires_cold: d.requires_cold ? 1 : 0, has_seal: d.seal_code ? 1 : 0,
    assigned_to: d.assigned_to, carrier_partner_id: d.carrier_partner_id, attempts: d.attempts || 0, max_attempts: cfg.max_attempts,
    scheduled_at: d.scheduled_at, picked_at: d.picked_at, delivered_at: d.delivered_at, created_at: d.created_at, updated_at: d.updated_at,
    overdue: L.overdueOf(d, cfg),
  });

  // ---- Mã nhận hàng
  const recipientPhone = (q, d) => d.recipient_phone || (d.patient_id ? q.db.get('SELECT phone FROM patients WHERE id = ?', d.patient_id)?.phone : null);
  // mode: 'fresh' (nhận hàng, lượt giao mới: xóa cả hai bộ đếm nhập sai), 'unlock' (điều phối mở khóa: xóa số sai của mã, giữ tổng cả lượt), 'keep' (người giao gửi lại: không xóa gì).
  // Số lần gửi (sends) chỉ tăng khi cổng nhận gửi thành công (trong hàm trả về), không tăng khi gửi lỗi.
  // Kênh thông báo của phòng khám (settings 'reception.patient_channel'): app_then_sms (mặc định) | app_only | sms_only.
  const patientChannel = (q) => { const v = q.db.get("SELECT value FROM settings WHERE key = 'reception.patient_channel'")?.value; return ['app_only', 'sms_only'].includes(v) ? v : 'app_then_sms'; };
  const tenantCode = () => ctx.tenant?.code ?? ctx.platform?.code;
  // Hộp tin thử (giữ mã nhận thuốc trong bộ nhớ) chỉ khi không chạy thật VÀ cổng SMS không chạy thật.
  const keepMock = () => { let live = false; try { live = !!smsGw()?.live?.(); } catch { live = false; } return !require('../../core/app').PROD && !live; };
  const normPhone = (s) => { let p = String(s ?? '').replace(/[\s.\-()]/g, ''); if (p.startsWith('+84')) p = '0' + p.slice(3); else if (/^84\d{9}$/.test(p)) p = '0' + p.slice(2); return p; };
  // Đơn của người bệnh đã liên kết app (và phòng khám không để sms_only): mã nhận hàng gửi trong app.
  const viaApp = (q, d) => {
    if (!d.patient_id || patientChannel(q) === 'sms_only') return false;
    // Đơn giao cho người khác (số người nhận khác số hồ sơ): mã gửi SMS tới người nhận, không vào app bệnh nhân.
    const own = q.db.get('SELECT phone FROM patients WHERE id = ?', d.patient_id)?.phone;
    if (d.recipient_phone && normPhone(d.recipient_phone) !== normPhone(own)) return false;
    try {
      const linked = ctx.platform?.services?.patients?.linkedPatientIds?.(tenantCode()) || [];
      return patientIds(q.db, d.patient_id).some((x) => linked.includes(x));   // gồm hồ sơ đã gộp vào hồ sơ này
    } catch { return false; }
  };
  function issueOtp(q, d, cfg, mode = 'keep') {
    // Mã nhận hàng là mã xác nhận, không phải tin báo: chưa có app thì luôn gửi SMS, kể cả khi phòng khám để app_only
    // (không có mã thì đơn không giao được).
    const app = viaApp(q, d);
    const phone = recipientPhone(q, d);
    if (!app && !phone) q.fail(409, 'Đơn chưa có số điện thoại người nhận để gửi mã nhận hàng', { field: 'recipient_phone' });
    const code = L.newCode(), now = new Date();
    q.db.run('UPDATE deliveries SET otp_hash = ? WHERE id = ?', L.otpHash(q.crypto, d.id, code), d.id);
    q.db.run(`INSERT INTO delivery_otp(delivery_id, wrong, wrong_total, sends, channel, to_masked, issued_at, expires_at) VALUES (?,0,0,0,?,?,?,?)
      ON CONFLICT(delivery_id) DO UPDATE SET channel = excluded.channel, to_masked = excluded.to_masked, issued_at = excluded.issued_at, expires_at = excluded.expires_at`,
      d.id, app ? 'app' : 'sms', app ? 'app người bệnh' : L.maskPhone(phone), L.localIso(now), L.localIso(new Date(now.getTime() + cfg.otp_ttl_minutes * 60e3)));
    if (mode === 'fresh') q.db.run('UPDATE delivery_otp SET wrong = 0, wrong_total = 0 WHERE delivery_id = ?', d.id);
    else if (mode === 'unlock') q.db.run('UPDATE delivery_otp SET wrong = 0 WHERE delivery_id = ?', d.id);
    const counted = (res) => { if (res.ok) q.db.run('UPDATE delivery_otp SET sends = sends + 1, last_send_at = ? WHERE delivery_id = ?', L.localIso(), d.id); return res; };
    // Gửi sau khi ghi. Có nền tảng: qua cổng SMS dùng chung (mẫu delivery_otp, không có tên thuốc). Không có nền tảng: bộ gửi mô phỏng, chỉ giữ trong bộ nhớ.
    // Trả { ok, mode } hoặc { ok: false, status, error } (400 / 429 / 503 của cổng; lời báo không chứa mã).
    return () => {
      if (app) {   // trong app: hộp thư mã hóa + thông báo đẩy trung tính; không có tên thuốc
        let n = 0;
        try {
          n = ctx.platform.services.patients.notifyPatient({ tenantCode: tenantCode(), patientId: d.patient_id, patientIds: patientIds(q.db, d.patient_id), kind: 'delivery_otp', title: 'Mã nhận thuốc',
            body: `Mã nhận thuốc của đơn ${d.code}: ${code}. Chỉ đọc mã này cho người giao khi đã nhận đủ hàng.`, ref: `delivery:${d.id}` });
        } catch { n = 0; }
        if (n > 0) {
          // Hộp tin thử giữ mã để kịch bản lấy mã; chạy thật (PROD) thì không giữ.
          if (keepMock()) messenger.send({ channel: 'app', to: phone, delivery_id: d.id, text: `Ma nhan thuoc ${code} cho don ${d.code}.` });
          return counted({ ok: true, mode: 'app' });
        }
        if (!phone) return { ok: false, status: 503, error: 'Chưa gửi được mã nhận hàng. Thử gửi lại sau.' };
        q.db.run("UPDATE delivery_otp SET channel = 'sms', to_masked = ? WHERE delivery_id = ?", L.maskPhone(phone), d.id);   // app không nhận (tài khoản vừa gỡ liên kết): SMS dự phòng
      }
      const gw = smsGw();
      if (!gw) return counted(messenger.send({ channel: 'sms', to: phone, delivery_id: d.id,
        text: `Ma nhan thuoc ${code} cho don ${d.code}. Chi doc ma nay cho nhan vien giao khi ban da nhan du hang.` }));
      try {
        const res = gw.send({ to: phone, template: 'delivery_otp', vars: { clinic: clinicName(q), code } }, { tenant: ctx.tenant?.code ?? ctx.platform?.code, ref: `delivery:${d.id}` });
        // Cổng mô phỏng: giữ nội dung tin ở hộp thư thử của giao hàng để lấy mã khi kiểm thử (cổng chạy thật thì không giữ mã).
        const sent = keepMock() && res.mock && gw.mockOutbox().find((x) => x.id === res.id);
        if (sent) messenger.send({ channel: 'sms', to: phone, delivery_id: d.id, text: sent.text });
        return counted({ ok: true, mode: res.mock ? 'mock' : 'sms' });
      } catch (e) {
        if (e.status === 503) return { ok: false, status: 503, error: 'Chưa cấu hình SMS nên không gửi được mã nhận hàng. Báo điều phối hoặc quản trị hệ thống.' };
        if (e.status === 429 || e.status === 400) return { ok: false, status: e.status, error: e.message };
        return { ok: false, status: 503, error: 'Chưa gửi được mã nhận hàng. Thử gửi lại sau.' };
      }
    };
  }

  const courierNote = (q, v) => { const s = String(v ?? '').trim(); if (s.length > 200) q.fail(400, 'Ghi chú cho người giao tối đa 200 ký tự', { field: 'courier_note' }); return s || null; };

  // ---- Gán người giao / đối tác vận chuyển
  function assign(q, d, from, event) {
    const b = q.body, cfg = cfgOf(q);
    if (!from.includes(d.status)) q.fail(409, 'Đơn không ở trạng thái gán được');
    if (d.status === 'failed' && (d.attempts || 0) >= cfg.max_attempts) q.fail(409, `Đã giao ${d.attempts} lần (tối đa ${cfg.max_attempts}): hoàn về kho`);
    let sets = {};
    if (b.carrier_partner_id) {
      const pid = Number(b.carrier_partner_id);
      if (!q.db.get("SELECT 1 FROM users WHERE kind = 'partner' AND partner_type = 'logistics' AND partner_id = ? AND active = 1", pid)) q.fail(400, 'Không có tài khoản đối tác vận chuyển này', { field: 'carrier_partner_id' });
      sets = { carrier_partner_id: pid, assigned_to: null };
    } else if (b.user_id) {
      const u = q.db.get("SELECT id, kind, roles, branch_id, active, full_name FROM users WHERE id = ? AND kind <> 'partner'", Number(b.user_id));
      if (!u || !u.active || !String(u.roles).split(',').includes('shipper')) q.fail(400, 'Người được gán phải là nhân viên giao hàng đang hoạt động', { field: 'user_id' });
      const sc = ctx.scopeOf({ ...u, roles: String(u.roles).split(',') });
      if (!sc.has(d.branch_id, 'pharmacy')) q.fail(400, 'Người giao nằm ngoài phạm vi khu vực của đơn', { field: 'user_id' });
      sets = { assigned_to: u.id, carrier_partner_id: null };
    } else if (!(d.assigned_to || d.carrier_partner_id) || d.status === 'packed') q.fail(400, 'Chọn người giao hoặc đối tác vận chuyển', { field: 'user_id' });
    if (b.scheduled_at) {
      if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(String(b.scheduled_at))) q.fail(400, 'Giờ hẹn không hợp lệ', { field: 'scheduled_at' });
      sets.scheduled_at = String(b.scheduled_at);
    }
    if (b.courier_note !== undefined) sets.courier_note = courierNote(q, b.courier_note);
    const chk = L.legalCheck(q, ctx, d, cfg);
    if (chk.blocks.length) q.fail(409, chk.blocks[0].message, { blocks: chk.blocks });
    q.db.tx(() => {
      move(q, d, from, 'assigned', sets);
      ev(q, d, event, { from: d.status, to: 'assigned', detail: { user_id: sets.assigned_to ?? null, carrier_partner_id: sets.carrier_partner_id ?? null } });
    });
    q.audit('delivery.' + event, 'delivery', d.id, { user_id: sets.assigned_to ?? d.assigned_to, carrier_partner_id: sets.carrier_partner_id ?? d.carrier_partner_id });
    return { ok: true, status: 'assigned', warnings: chk.warnings };
  }

  // ======================= Cấu hình, phí =======================
  r.get('/api/delivery/config/public', ACTORS, (q) => {
    const c = cfgOf(q);
    return { cold_min: L.COLD_MIN, cold_max: L.COLD_MAX, cold_max_hours: c.cold_max_hours,
      photo_retention_days: c.photo_retention_days, max_attempts: c.max_attempts, require_signature: c.require_signature, capture_gps: c.capture_gps,
      photo_guidance: 'Chụp gói hàng tại nơi nhận (cửa, địa điểm giao). Không chụp mặt người nhận nếu không cần. Người nhận từ chối chụp thì chọn "Người nhận từ chối chụp": cần mã nhận hàng và chữ ký.',
      fail_reasons: L.FAIL_REASONS, relations: L.RELATIONS,
      notice: `Ảnh gói hàng chỉ dùng để xác nhận đã giao thuốc, không bắt buộc chụp mặt người nhận. Chỉ người giao, điều phối và quản lý xem được, được mã hóa khi lưu và tự xóa sau ${c.photo_retention_days} ngày. Hãy báo cho người nhận trước khi chụp.` };
  });
  r.get('/api/delivery/config', ['perm:delivery.dispatch', 'perm:delivery.config'], (q) => {
    const c = cfgOf(q);
    return { config: c, records_retention_years: c.records_retention_years, legal: L.legalOf(q.legal), fees: q.db.all('SELECT f.*, rg.name AS region_name FROM delivery_fees f LEFT JOIN regions rg ON rg.id = f.region_id ORDER BY f.active DESC, f.kind, f.region_id, f.km_from'),
      regions: q.db.all('SELECT id, code, name FROM regions WHERE active = 1 ORDER BY id'), mock: smsGw() ? !smsGw().live() : !process.env.OTP_PROVIDER, sms_gateway: !!smsGw(),
      // hộp tin thử (mã nhận hàng mô phỏng) chỉ cho người cấu hình, chỉ khi chạy thử
      test_outbox: keepMock() && q.user.can('delivery.config') };
  });
  const LABEL_VI = { max_attempts: 'Số lần giao tối đa', otp_max_wrong: 'Số lần nhập sai mã', otp_ttl_minutes: 'Hạn dùng mã (phút)', otp_max_sends: 'Số lần gửi lại mã', overdue_hours: 'Số giờ quá hạn',
    free_over: 'Ngưỡng miễn phí', default_fee: 'Phí mặc định', photo_retention_days: 'Số ngày lưu ảnh' };
  r.put('/api/delivery/config', ['perm:delivery.config'], (q) => {
    const saved = {};
    q.db.tx(() => {
      for (const k of L.NUMERIC) {
        if (q.body[k] === undefined) continue;
        const n = Number(q.body[k]);
        if (!Number.isInteger(n) || n < 0 || n > 1e9) q.fail(400, `Giá trị ${k} không hợp lệ`, { field: k });
        const bd = L.BOUNDS[k];
        if (bd && (n < bd[0] || n > bd[1])) q.fail(400, `${LABEL_VI[k] || k} phải từ ${bd[0]} đến ${bd[1]}`, { field: k });
        const cur = cfgOf(q);
        if (k === 'photo_retention_days' && (n < cur.photo_retention_days_min || n > cur.photo_retention_days_max)) q.fail(400, `Thời hạn lưu ảnh phải từ ${cur.photo_retention_days_min} đến ${cur.photo_retention_days_max} ngày (khóa pháp lý)`, { field: k });
        if (k === 'cold_max_hours' && (n < 1 || n > 72)) q.fail(400, 'Thời gian vận chuyển tối đa của hàng lạnh phải từ 1 đến 72 giờ', { field: k });
        if (k === 'prescription_valid_days' && (n < 1 || n > 365)) q.fail(400, 'Số ngày hiệu lực của đơn thuốc phải từ 1 đến 365', { field: k });
        if (['capture_gps', 'require_signature', 'require_signed_rx'].includes(k) && n > 1) q.fail(400, `${k} chỉ nhận 0 hoặc 1`, { field: k });
        q.db.run('INSERT INTO delivery_config(key, value, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at',
          k, String(n), q.user.id, L.localIso());
        saved[k] = n;
      }
    });
    q.audit('delivery.config', 'delivery_config', null, saved);
    return { ok: true, config: cfgOf(q) };
  });
  const feeBody = (q) => {
    const b = q.body, kind = b.kind;
    if (!['region', 'distance'].includes(kind)) q.fail(400, 'Loại phí phải là theo khu vực hoặc theo khoảng cách', { field: 'kind' });
    const fee = Number(b.fee);
    if (!Number.isInteger(fee) || fee < 0) q.fail(400, 'Phí phải là số nguyên VND không âm', { field: 'fee' });
    if (kind === 'region') {
      if (!q.db.get('SELECT 1 FROM regions WHERE id = ?', Number(b.region_id))) q.fail(400, 'Chọn khu vực', { field: 'region_id' });
      return { kind, region_id: Number(b.region_id), km_from: null, km_to: null, fee, note: b.note || null };
    }
    const from = Number(b.km_from ?? 0), to = b.km_to == null || b.km_to === '' ? null : Number(b.km_to);
    if (!Number.isFinite(from) || from < 0 || (to != null && (!Number.isFinite(to) || to <= from))) q.fail(400, 'Khoảng cách không hợp lệ (đến phải lớn hơn từ)', { field: 'km_to' });
    return { kind, region_id: null, km_from: from, km_to: to, fee, note: b.note || null };
  };
  r.post('/api/delivery/fees', ['perm:delivery.config'], (q) => {
    const f = feeBody(q);
    const { id } = q.db.run('INSERT INTO delivery_fees(kind, region_id, km_from, km_to, fee, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)',
      f.kind, f.region_id, f.km_from, f.km_to, f.fee, f.note, q.user.id, L.localIso());
    q.audit('delivery.fee_create', 'delivery_fee', id, f);
    return { id };
  });
  r.put('/api/delivery/fees/:id', ['perm:delivery.config'], (q) => {
    const cur = q.db.get('SELECT * FROM delivery_fees WHERE id = ?', Number(q.params.id));
    if (!cur) q.fail(404, 'Không thấy dòng phí');
    const active = q.body.active === undefined ? cur.active : (q.body.active ? 1 : 0);
    const f = q.body.fee === undefined && q.body.kind === undefined ? cur : feeBody(q);
    q.db.run('UPDATE delivery_fees SET kind = ?, region_id = ?, km_from = ?, km_to = ?, fee = ?, note = ?, active = ?, updated_at = ? WHERE id = ?',
      f.kind, f.region_id, f.km_from, f.km_to, f.fee, f.note, active, L.localIso(), cur.id);
    q.audit('delivery.fee_update', 'delivery_fee', cur.id, { ...f, active });
    return { ok: true };
  });
  r.post('/api/delivery/fee/quote', ['perm:delivery.dispatch', 'pharmacist', 'cashier', 'receptionist'], (q) => {
    const branch = Number(q.body.branch_id) || q.user.branch_id || 1;
    if (!q.scope.has(branch, 'pharmacy')) q.fail(403, 'Chi nhánh ngoài phạm vi');
    const region = q.db.get('SELECT region_id FROM branches WHERE id = ?', branch)?.region_id ?? 1;
    return L.quoteFee(q.db, cfgOf(q), { region_id: region, distance_km: q.body.distance_km, order_value: q.body.order_value });
  });
  // Tính lại phí của một đơn chưa đi giao.
  r.post('/api/delivery/:id/requote', DISPATCH, (q) => {
    const d = load(q, q.params.id); mustDispatch(q, d);
    if (!['packed', 'assigned'].includes(d.status)) q.fail(409, 'Chỉ tính lại phí cho đơn chưa đi giao');
    const region = q.db.get('SELECT region_id FROM branches WHERE id = ?', d.branch_id || 1)?.region_id ?? 1;
    const res = L.quoteFee(q.db, cfgOf(q), { region_id: region, distance_km: q.body.distance_km, order_value: q.body.order_value });
    q.db.run('UPDATE deliveries SET fee = ?, updated_at = ? WHERE id = ?', res.fee, L.localIso(), d.id);
    ev(q, d, 'fee', { detail: res }); q.audit('delivery.fee', 'delivery', d.id, res);
    return res;
  });

  // ======================= Điều phối =======================
  const listRows = (q, extra = '', params = []) => {
    const s = q.scope.sql('d.branch_id', 'pharmacy');
    return q.db.all(`SELECT ${SHIP_COLS}, u.full_name AS shipper_name FROM deliveries d LEFT JOIN users u ON u.id = d.assigned_to
      WHERE ${s.sql} ${extra} ORDER BY d.id DESC LIMIT 1000`, ...s.params, ...params);
  };
  r.get('/api/delivery/list', DISPATCH, (q) => {
    const cfg = cfgOf(q), st = q.query.status, text = String(q.query.q || '').trim().toLowerCase();
    let rows = listRows(q, st ? 'AND d.status = ?' : '', st ? [st] : []);
    if (q.query.assigned_to) rows = rows.filter(x => x.assigned_to === Number(q.query.assigned_to));
    if (q.query.carrier) rows = rows.filter(x => x.carrier_partner_id === Number(q.query.carrier));
    if (text) rows = rows.filter(x => [x.code, x.recipient_name, x.address, x.recipient_phone].some(v => String(v || '').toLowerCase().includes(text)));
    let out = rows.map(x => ({ ...view(x, cfg, false, true), shipper_name: x.shipper_name }));
    if (q.query.overdue === '1') out = out.filter(x => x.overdue);
    return out.slice(0, 500);
  });
  r.get('/api/delivery/stats', DISPATCH, (q) => {
    const cfg = cfgOf(q), rows = listRows(q), by = {};
    for (const x of rows) by[x.status] = (by[x.status] || 0) + 1;
    const today = L.localIso().slice(0, 10);
    return { by_status: by, cold_alerts: rows.filter(x => L.coldAlerts(x, cfg).length).length, overdue: rows.filter(x => L.overdueOf(x, cfg)).length, cold_active: rows.filter(x => x.requires_cold && L.ACTIVE.includes(x.status)).length,
      delivered_today: rows.filter(x => x.status === 'delivered' && String(x.delivered_at || '').startsWith(today)).length, to_assign: by.packed || 0 };
  });
  r.get('/api/delivery/shippers', DISPATCH, (q) => {
    const bid = Number(q.query.branch_id) || null;
    const users = q.db.all("SELECT id, full_name, roles, branch_id FROM users WHERE active = 1 AND kind <> 'partner'").filter(u => String(u.roles).split(',').includes('shipper'));
    const load = Object.fromEntries(q.db.all("SELECT assigned_to AS id, COUNT(*) AS n FROM deliveries WHERE status IN ('assigned','in_transit') AND assigned_to IS NOT NULL GROUP BY assigned_to").map(x => [x.id, x.n]));
    return users.filter(u => !bid || ctx.scopeOf({ ...u, roles: String(u.roles).split(',') }).has(bid, 'pharmacy'))
      .map(u => ({ id: u.id, full_name: u.full_name, branch_id: u.branch_id, open: load[u.id] || 0 }));
  });
  r.get('/api/delivery/carriers', DISPATCH, (q) => {
    const rows = q.db.all("SELECT partner_id, MIN(full_name) AS name, COUNT(*) AS accounts FROM users WHERE kind = 'partner' AND partner_type = 'logistics' AND active = 1 AND partner_id IS NOT NULL GROUP BY partner_id");
    return rows.map(x => {
      let n = null; try { n = q.db.get('SELECT name FROM ph_partners WHERE id = ?', x.partner_id)?.name; } catch { /* dược chưa có bảng đối tác */ }
      return { partner_id: x.partner_id, name: n || x.name, accounts: x.accounts };
    });
  });
  r.get('/api/delivery/report', DISPATCH, (q) => {
    const from = String(q.query.from || L.addDays(L.localIso(), -29).slice(0, 10)), to = String(q.query.to || L.localIso().slice(0, 10));
    const rows = listRows(q, 'AND substr(d.created_at, 1, 10) BETWEEN ? AND ?', [from, to]);
    const by = {}, ship = {};
    let mins = 0, nMin = 0, cod = 0, fee = 0;
    for (const x of rows) {
      by[x.status] = (by[x.status] || 0) + 1;
      const k = x.shipper_name || (x.carrier_partner_id ? `Đối tác #${x.carrier_partner_id}` : '(chưa gán)');
      const s = ship[k] ??= { name: k, delivered: 0, failed: 0, returned: 0, cod: 0 };
      if (x.status === 'delivered') { s.delivered++; s.cod += x.cod_amount || 0; cod += x.cod_amount || 0; fee += x.fee || 0; }
      if (x.status === 'failed') s.failed++;
      if (x.status === 'returned') s.returned++;
      if (x.status === 'delivered' && x.picked_at && x.delivered_at) { mins += (new Date(x.delivered_at) - new Date(x.picked_at)) / 60000; nMin++; }
    }
    const done = (by.delivered || 0) + (by.returned || 0) + (by.failed || 0);
    return { from, to, total: rows.length, by_status: by, success_rate: done ? Math.round(((by.delivered || 0) / done) * 1000) / 10 : null,
      avg_minutes: nMin ? Math.round(mins / nMin) : null, cod_collected: cod, fee_total: fee, per_shipper: Object.values(ship) };
  });

  // ======================= Người giao / đối tác vận chuyển =======================
  const mine = (q) => {
    const u = q.user, cfg = cfgOf(q), today = L.localIso().slice(0, 10);
    if (u.kind === 'partner' && !isLogistics(u)) q.fail(403, 'Chỉ tài khoản đối tác vận chuyển dùng được cổng này');
    // from / to (YYYY-MM-DD, tối đa 31 ngày): lấy đơn có cập nhật trong khoảng đó, mọi trạng thái. Không gửi: đơn đang làm + đơn cập nhật hôm nay.
    const ranged = q.query.from !== undefined || q.query.to !== undefined;
    let from, to;
    if (ranged) {
      to = String(q.query.to ?? today);
      if (!isDay(to)) q.fail(400, 'Ngày kết thúc (to) không hợp lệ, dạng YYYY-MM-DD', { field: 'to' });
      from = String(q.query.from ?? dayAdd(to, -30));
      if (!isDay(from)) q.fail(400, 'Ngày bắt đầu (from) không hợp lệ, dạng YYYY-MM-DD', { field: 'from' });
      if (from > to) q.fail(400, 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc', { field: 'from' });
      if (dayAdd(from, 30) < to) q.fail(400, 'Khoảng ngày tối đa 31 ngày', { field: 'to' });
    }
    const who = u.kind === 'partner' ? ['d.carrier_partner_id', u.partner_id] : ['d.assigned_to', u.id];
    const rows = q.db.all(`SELECT ${SHIP_COLS} FROM deliveries d WHERE ${who[0]} = ?${ranged ? ' AND substr(COALESCE(d.updated_at, d.created_at), 1, 10) BETWEEN ? AND ?' : ''} ORDER BY d.id DESC LIMIT 300`,
      who[1], ...(ranged ? [from, to] : []));
    return (ranged ? rows : rows.filter(x => L.ACTIVE.includes(x.status) || x.status === 'failed' || String(x.updated_at || '').startsWith(today))).map(x => view(x, cfg, true));
  };
  r.get('/api/delivery/mine', ACTORS, mine);
  r.get('/api/delivery/portal/orders', ['partner'], mine);

  // Thu hộ. "Ca" = khoảng ngày (mặc định hôm nay).
  const handedIds = (q, collectorId) => {
    const ids = new Set();
    for (const h of q.db.all("SELECT delivery_ids FROM cod_handovers WHERE shipper_id = ? AND status IN ('submitted','received')", collectorId))
      for (const id of JSON.parse(h.delivery_ids || '[]')) ids.add(Number(id));
    return ids;
  };
  const codRows = (q, from, to) => q.db.all(`SELECT c.delivery_id, c.amount, c.collected_at, d.code, d.recipient_name, d.branch_id FROM delivery_cod c JOIN deliveries d ON d.id = c.delivery_id
    WHERE c.collector_id = ? AND substr(c.collected_at, 1, 10) BETWEEN ? AND ? ORDER BY c.collected_at`, q.user.id, from, to);
  const range = (q) => {
    const today = L.localIso().slice(0, 10), from = String(q.query.from || q.body?.from || today), to = String(q.query.to || q.body?.to || from);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) q.fail(400, 'Khoảng ngày không hợp lệ');
    return { from, to };
  };
  r.get('/api/delivery/cod', ACTORS, (q) => {
    const { from, to } = range(q), handed = handedIds(q, q.user.id);
    const rows = codRows(q, from, to).map(x => ({ ...x, handed: handed.has(x.delivery_id) ? 1 : 0 }));
    const sum = (a) => a.reduce((s, x) => s + x.amount, 0);
    return { from, to, rows, collected: sum(rows), handed: sum(rows.filter(x => x.handed)), pending: sum(rows.filter(x => !x.handed)),
      handovers: q.db.all('SELECT id, code, amount, status, delivery_ids, created_at, received_at, received_amount FROM cod_handovers WHERE shipper_id = ? ORDER BY id DESC LIMIT 20', q.user.id) };
  });
  r.post('/api/delivery/cod/handover', ACTORS, (q) => {
    const { from, to } = range(q);
    const out = q.db.tx(() => {
      const handed = handedIds(q, q.user.id);
      let rows = codRows(q, from, to);
      if (Array.isArray(q.body.delivery_ids) && q.body.delivery_ids.length) {
        const want = new Set(q.body.delivery_ids.map(Number));
        const own = q.db.all('SELECT c.delivery_id, c.amount, c.collected_at, d.code, d.recipient_name, d.branch_id FROM delivery_cod c JOIN deliveries d ON d.id = c.delivery_id WHERE c.collector_id = ?', q.user.id)
          .filter(x => want.has(x.delivery_id));
        if (own.length !== want.size) q.fail(400, 'Có đơn không phải do bạn thu hộ');
        rows = own;
      }
      const dup = rows.filter(x => handed.has(x.delivery_id));
      if (q.body.delivery_ids?.length && dup.length) q.fail(409, `Đơn ${dup.map(x => x.code).join(', ')} đã nộp rồi`, { delivery_ids: dup.map(x => x.delivery_id) });
      rows = rows.filter(x => !handed.has(x.delivery_id));
      if (!rows.length) q.fail(409, 'Không có khoản thu hộ nào chưa nộp trong khoảng này');
      const byBranch = {};
      for (const x of rows) (byBranch[x.branch_id || 1] ??= []).push(x);
      const made = [];
      for (const [branch, list] of Object.entries(byBranch)) {
        const amount = list.reduce((s, x) => s + x.amount, 0);
        const { id } = q.db.run("INSERT INTO cod_handovers(code, branch_id, shipper_id, amount, delivery_ids, status, note) VALUES (?,?,?,?,?, 'submitted', ?)",
          'TMP' + Date.now() + Math.random(), Number(branch), q.user.id, amount, JSON.stringify(list.map(x => x.delivery_id)), q.body.note ? String(q.body.note).slice(0, 300) : null);
        const code = 'NT' + String(id).padStart(6, '0');
        q.db.run('UPDATE cod_handovers SET code = ? WHERE id = ?', code, id);
        made.push({ id, code, amount, delivery_ids: list.map(x => x.delivery_id) });
        for (const x of list) ev(q, { id: x.delivery_id }, 'cod_submitted', { detail: { handover: code, amount: x.amount } });
        q.audit('delivery.cod_handover', 'cod_handover', id, { code, amount, deliveries: list.length });
      }
      return made;
    });
    return { ok: true, handovers: out, amount: out.reduce((s, x) => s + x.amount, 0) };
  });

  // Chế độ mock: xem tin nhắn mã nhận hàng gần nhất (chỉ để thử, tắt khi chạy thật: NODE_ENV=production hoặc có HTTPS).
  r.get('/api/delivery/mock-outbox', ['perm:delivery.config'], (q) => {
    if (!keepMock()) q.fail(404, 'Không có API này');   // cùng cờ chạy thật với core/app.js (NODE_ENV=production hoặc HTTPS)
    return messenger.outbox.slice().reverse();
  });

  // Ảnh xác nhận: danh sách (không kèm ảnh) và xem từng ảnh (ghi nhật ký mỗi lần xem).
  r.get('/api/delivery/proofs', ['perm:delivery.proof_view'], (q) => {
    const s = q.scope.sql('d.branch_id', 'pharmacy');
    const from = String(q.query.from || L.addDays(L.localIso(), -29).slice(0, 10)), to = String(q.query.to || L.localIso().slice(0, 10));
    return q.db.all(`SELECT p.id, p.delivery_id, p.kind, p.recipient_name, p.relation, p.otp_ok, p.reason, p.at, p.purged_at, p.legal_hold, p.by_user, d.code, u.full_name AS by_name,
        (p.photo IS NOT NULL) AS has_photo, (p.signature IS NOT NULL) AS has_signature FROM delivery_proofs p JOIN deliveries d ON d.id = p.delivery_id
        LEFT JOIN users u ON u.id = p.by_user WHERE ${s.sql} AND substr(p.at, 1, 10) BETWEEN ? AND ? ORDER BY p.id DESC LIMIT 300`, ...s.params, from, to);
  });
  // Giữ ảnh do khiếu nại: ảnh có cờ này không tự xóa. Bật/tắt đều ghi nhật ký.
  r.post('/api/delivery/:id/proofs/:pid/hold', ['perm:delivery.proof_view'], (q) => {
    const d = load(q, q.params.id); mustDispatch(q, d);
    const p = q.db.get('SELECT id, purged_at FROM delivery_proofs WHERE id = ? AND delivery_id = ?', Number(q.params.pid), d.id);
    if (!p) q.fail(404, 'Không thấy ảnh xác nhận');
    const hold = q.body.hold === false || q.body.hold === 0 ? 0 : 1;
    if (hold && p.purged_at) q.fail(409, 'Ảnh đã bị xóa, không giữ lại được');
    const why = hold ? reason(q, q.body.reason) : null;
    q.db.run('UPDATE delivery_proofs SET legal_hold = ?, hold_reason = ? WHERE id = ?', hold, why, p.id);
    ev(q, d, hold ? 'proof_hold' : 'proof_release', { detail: { proof_id: p.id, reason: why } });
    q.audit(hold ? 'delivery.proof_hold' : 'delivery.proof_release', 'delivery_proof', p.id, { delivery_id: d.id, reason: why });
    return { ok: true, legal_hold: hold };
  });
  r.get('/api/delivery/:id/proofs/:pid', ['perm:delivery.proof_view', 'shipper'], (q) => {
    const d = load(q, q.params.id), w = who(q, d);
    const viewer = w.dispatch && q.user.can('delivery.proof_view');
    if (!viewer && !(w.actor && q.user.kind !== 'partner')) { if (w.dispatch || w.actor || q.user.can('delivery.proof_view')) q.fail(403, 'Không có quyền xem ảnh xác nhận của đơn này'); notFound(q); }
    const p = q.db.get('SELECT id, delivery_id, kind, photo, signature, recipient_name, relation, lat, lng, otp_ok, reason, note, by_user, at, purged_at, legal_hold, hold_reason FROM delivery_proofs WHERE id = ? AND delivery_id = ?', Number(q.params.pid), d.id);
    if (!p) q.fail(404, 'Không thấy ảnh xác nhận');
    q.audit('delivery.proof_view', 'delivery_proof', p.id, { delivery_id: d.id, as: viewer ? 'dispatch' : 'shipper' });
    if (p.purged_at && !p.photo && !p.signature) q.fail(410, `Ảnh đã tự xóa theo thời hạn lưu (${p.purged_at.slice(0, 10)})`);
    return p;
  });

  // Chi tiết một đơn (điều phối, người giao, đối tác của đơn).
  const detail = (q) => {
    const d = load(q, q.params.id), w = who(q, d);
    if (!w.dispatch && !w.actor) notFound(q);
    const cfg = cfgOf(q), chk = L.legalCheck(q, ctx, d, cfg);
    const out = {
      delivery: view(d, cfg, w.actor || w.dispatch, w.dispatch), warnings: chk.warnings, blocks: blocksFor(w, chk.blocks),
      events: q.db.all('SELECT id, event, from_status, to_status, actor, detail, at FROM delivery_events WHERE delivery_id = ? ORDER BY id', d.id)
        .map(e => (w.dispatch || ACTOR_EVENTS.has(e.event) ? e : { ...e, detail: null })),
      proofs: q.db.all('SELECT p.id, p.kind, p.recipient_name, p.relation, p.otp_ok, p.reason, p.note, p.at, p.purged_at, p.legal_hold, (p.photo IS NOT NULL) AS has_photo, (p.signature IS NOT NULL) AS has_signature FROM delivery_proofs p WHERE delivery_id = ? ORDER BY id', d.id),
      can: { dispatch: w.dispatch, actor: w.actor, view_proof: (w.dispatch && q.user.can('delivery.proof_view')) || (w.actor && q.user.kind !== 'partner') },
    };
    if (w.dispatch) {
      out.cold_alerts = L.coldAlerts(d, cfg);
      out.items = chk.items.map(i => ({ name: i.name, quantity: i.quantity, unit: i.unit, control_class: i.control_class }));
      out.otp = q.db.get('SELECT wrong, wrong_total, sends, channel, to_masked, issued_at, expires_at FROM delivery_otp WHERE delivery_id = ?', d.id) || null;
      if (out.otp) out.otp.locked = out.otp.wrong >= cfg.otp_max_wrong || out.otp.wrong_total >= cfg.otp_max_wrong_total;
      out.shipper_name = d.assigned_to ? q.db.get('SELECT full_name FROM users WHERE id = ?', d.assigned_to)?.full_name : null;
    }
    return out;
  };
  r.get('/api/delivery/:id', ['perm:delivery.dispatch', 'shipper', 'partner'], detail);

  // ---- Hành động
  r.post('/api/delivery/:id/assign', DISPATCH, (q) => {
    const d = load(q, q.params.id); mustDispatch(q, d);
    return assign(q, d, ['packed', 'assigned'], d.status === 'assigned' ? 'reassign' : 'assign');
  });
  r.post('/api/delivery/:id/redeliver', DISPATCH, (q) => {
    const d = load(q, q.params.id); mustDispatch(q, d);
    return assign(q, d, ['failed'], 'redeliver');
  });
  r.post('/api/delivery/:id/cancel', DISPATCH, (q) => {
    const d = load(q, q.params.id); mustDispatch(q, d);
    const why = reason(q, q.body.reason);
    q.db.tx(() => { move(q, d, ['packed', 'assigned'], 'cancelled'); ev(q, d, 'cancel', { from: d.status, to: 'cancelled', detail: why }); });
    q.audit('delivery.cancel', 'delivery', d.id, why);
    return { ok: true, status: 'cancelled' };
  });
  r.post('/api/delivery/:id/return', DISPATCH, (q) => {
    const d = load(q, q.params.id); mustDispatch(q, d);
    const why = reason(q, q.body.reason);
    q.db.tx(() => { move(q, d, ['failed'], 'returned'); ev(q, d, 'return', { from: 'failed', to: 'returned', detail: why }); });
    q.audit('delivery.return', 'delivery', d.id, why);
    try { ctx.services.pharmacy?.returnDelivery?.(q, d.id); }
    catch (e) {
      q.db.tx(() => { move(q, { ...d, status: 'returned' }, ['returned'], 'failed'); ev(q, d, 'return_failed', { detail: 'Trả hàng không thành công' }); });
      q.audit('delivery.return_failed', 'delivery', d.id, String(e.message || e).slice(0, 300));
      q.fail(e.status || 409, `Không hoàn được hàng về kho: ${e.message}`);
    }
    return { ok: true, status: 'returned' };
  });
  // Gửi lại mã nhận hàng: người giao (có giới hạn số lần) hoặc điều phối (mở khóa, không giới hạn).
  r.post('/api/delivery/:id/otp', ['perm:delivery.dispatch', 'shipper', 'partner'], (q) => {
    const d = load(q, q.params.id), w = who(q, d), cfg = cfgOf(q);
    if (!w.dispatch && !w.actor) notFound(q);
    if (d.status !== 'in_transit') q.fail(409, 'Chỉ gửi mã khi đơn đang giao');
    const o = q.db.get('SELECT * FROM delivery_otp WHERE delivery_id = ?', d.id);
    if (!w.dispatch) {
      if (o && o.wrong >= cfg.otp_max_wrong) q.fail(403, 'Mã bị khóa do nhập sai nhiều lần. Liên hệ điều phối để mở khóa', { locked: true });
      if (o && o.sends >= cfg.otp_max_sends) q.fail(429, 'Đã gửi lại quá số lần cho phép. Liên hệ điều phối');
    }
    if (o) {   // áp cho cả điều phối: chờ giữa hai lần gửi, trần cứng mỗi đơn, trần nhập sai cả lượt giao
      if (o.sends >= cfg.otp_hard_max_sends) q.fail(429, `Đơn này đã gửi mã ${o.sends} lần, không gửi thêm được. Nếu người nhận vẫn chưa có mã, hủy lượt giao và giao lại`, { limit: true });
      const wait = o.last_send_at ? Math.ceil(cfg.otp_min_gap_seconds - (Date.now() - new Date(o.last_send_at).getTime()) / 1000) : 0;
      if (wait > 0) q.fail(429, `Vừa gửi mã xong, vui lòng chờ ${wait} giây rồi gửi lại`, { retry_after: wait });
      if (w.dispatch && o.wrong_total >= cfg.otp_max_wrong_total) q.fail(403, 'Mã đã bị nhập sai quá nhiều lần trong lượt giao này, không mở khóa được. Hủy lượt giao và giao lại', { locked: true });
    }
    let send;
    q.db.tx(() => { send = issueOtp(q, d, cfg, w.dispatch ? 'unlock' : 'keep'); ev(q, d, w.dispatch ? 'otp_reset' : 'otp_resend', { detail: { by: w.dispatch ? 'dispatch' : 'actor' } }); });
    const sent = send();
    q.audit('delivery.otp_send', 'delivery', d.id, { by: w.dispatch ? 'dispatch' : 'actor', ok: sent.ok !== false, ...(sent.ok === false ? { status: sent.status } : {}) });
    if (sent.ok === false) q.fail(sent.status, sent.error);   // không kèm mã
    return { ok: true, expires_at: q.db.get('SELECT expires_at FROM delivery_otp WHERE delivery_id = ?', d.id).expires_at };
  });
  r.post('/api/delivery/:id/pickup', ACTORS, (q) => {
    const d = load(q, q.params.id); mustActor(q, d);
    return once(q, d, 'pickup', () => pickup(q, d));
  });
  const pickup = (q, d) => {
    const cfg = cfgOf(q);
    if (d.status !== 'assigned') q.fail(409, 'Đơn chưa ở trạng thái chờ nhận hàng');
    if ((d.attempts || 0) >= cfg.max_attempts) q.fail(409, 'Đã hết số lần giao, đơn phải hoàn về kho');
    const chk = L.legalCheck(q, ctx, d, cfg);
    if (chk.blocks.length) q.fail(409, GENERIC_BLOCK.message, { blocks: [GENERIC_BLOCK] });
    if (d.seal_code && String(q.body.seal_code || '').trim().toUpperCase() !== String(d.seal_code).toUpperCase()) q.fail(400, 'Mã niêm phong trên gói không khớp', { field: 'seal_code' });
    if (d.requires_cold && !q.body.cold_ack) q.fail(400, 'Xác nhận đã có thùng giữ lạnh cho đơn này', { field: 'cold_ack' });
    const cold = coldReading(q, d, 'pickup');   // GT-25: bắt buộc với đơn lạnh; ngoài 2-8 °C thì phải có lý do
    // Số người nhận không hợp lệ: báo trước khi đổi trạng thái (nhận hàng xong mà mã không gửi được thì người nhận không có mã).
    if (smsGw() && !viaApp(q, d) && recipientPhone(q, d) && !L.validMobile(recipientPhone(q, d))) q.fail(409, 'Số điện thoại người nhận không hợp lệ nên không gửi được mã nhận hàng. Cần điều phối sửa số điện thoại người nhận trước khi nhận hàng', { field: 'recipient_phone' });
    let send, coldWarn = [];
    q.db.tx(() => {
      // Lượt giao mới: xóa nhiệt độ cũ của lần giao trước.
      move(q, d, ['assigned'], 'in_transit', { picked_at: L.localIso(), attempts: (d.attempts || 0) + 1,
        ...(d.requires_cold ? { temp_pickup: cold.temp, temp_pickup_reason: cold.why, temp_deliver: null, temp_deliver_reason: null } : {}) });
      send = issueOtp(q, d, cfg, 'fresh');
      ev(q, d, 'pickup', { from: 'assigned', to: 'in_transit', detail: { attempt: (d.attempts || 0) + 1, cold: !!d.requires_cold } });
      if (cold) coldWarn = logCold(q, d, 'pickup', cold);
    });
    const sent = send();
    q.audit('delivery.pickup', 'delivery', d.id, { attempt: (d.attempts || 0) + 1 });
    // Nhận hàng đã ghi; mã gửi lỗi (cổng SMS chưa cấu hình / quá giới hạn) thì báo rõ để gọi lại mã, không lộ mã.
    if (sent.ok === false) ev(q, d, 'otp_failed', { detail: { status: sent.status } });
    return { ok: true, status: 'in_transit', attempt: (d.attempts || 0) + 1, warnings: [...chk.warnings, ...coldWarn], ...(sent.ok === false ? { otp_sent: false, otp_error: sent.error } : {}) };
  };

  // Tọa độ chỉ nhận khi delivery.capture_gps bật, một lần lúc xác nhận; tắt thì bỏ qua dù máy khách có gửi.
  const common = (q, d, cfg) => {
    const b = q.body, on = !!cfg.capture_gps;
    return { lat: on ? L.coord(q.fail, b.lat, -90, 90, 'lat') : null, lng: on ? L.coord(q.fail, b.lng, -180, 180, 'lng') : null, note: b.note ? String(b.note).slice(0, 500) : null };
  };
  r.post('/api/delivery/:id/deliver', ACTORS, (q) => {
    const d = load(q, q.params.id); mustActor(q, d);
    return once(q, d, 'deliver', () => deliver(q, d));
  });
  const deliver = (q, d) => {
    if (d.status !== 'in_transit') q.fail(409, 'Đơn không ở trạng thái đang giao');
    const b = q.body, cfg = cfgOf(q), c = common(q, d, cfg);
    const name = String(b.recipient_name || '').trim(), rel = String(b.relation || '').trim();
    if (name.length < 2) q.fail(400, 'Nhập tên người nhận', { field: 'recipient_name' });
    if (!rel) q.fail(400, 'Chọn quan hệ với người bệnh', { field: 'relation' });
    // Ảnh chụp gói hàng/nơi nhận. Người nhận từ chối chụp: không có ảnh, bắt buộc OTP (luôn kiểm tra bên dưới) và chữ ký.
    const refused = !!b.photo_refused;
    const photo = refused ? null : L.checkImage(q.fail, b.photo, { field: 'photo', label: 'Ảnh xác nhận (chụp bằng camera)', max: L.PHOTO_MAX });
    const sig = L.checkImage(q.fail, b.signature, { field: 'signature', label: 'Chữ ký người nhận', max: L.SIGNATURE_MAX, png: true, required: refused || !!cfg.require_signature });
    if (!refused && !b.notice_ack) q.fail(400, 'Cần báo cho người nhận về việc chụp ảnh (mục đích, thời hạn lưu) và xác nhận', { field: 'notice_ack' });
    if (!/^\d{6}$/.test(String(b.otp || '').trim())) q.fail(400, 'Nhập mã nhận hàng 6 số', { field: 'otp' });
    const cold = coldReading(q, d, 'deliver');   // GT-25: kiểm trước khi thử mã để nhập thiếu nhiệt độ không làm tốn lần thử mã
    const o = q.db.get('SELECT * FROM delivery_otp WHERE delivery_id = ?', d.id);
    if (!o || !d.otp_hash) q.fail(409, 'Chưa có mã nhận hàng, hãy gửi lại mã', { field: 'otp' });
    if (o.wrong >= cfg.otp_max_wrong || o.wrong_total >= cfg.otp_max_wrong_total) q.fail(423, 'Mã nhận hàng bị khóa do nhập sai nhiều lần. Liên hệ điều phối để gửi mã mới', { field: 'otp', locked: true });
    // Mã hết hạn: trả lời riêng, không tính là nhập sai và không cho biết mã đúng hay sai. Vẫn 409 (đơn còn đang giao, app không xếp hàng).
    if (o.expires_at < L.localIso()) q.fail(409, 'Mã đã hết hạn. Bấm Gửi lại mã.', { field: 'otp', expired: true, code: 'otp_expired' });
    if (!L.sameHash(d.otp_hash, L.otpHash(q.crypto, d.id, b.otp))) {
      q.db.run('UPDATE delivery_otp SET wrong = wrong + 1, wrong_total = wrong_total + 1 WHERE delivery_id = ?', d.id);
      const left = Math.max(0, Math.min(cfg.otp_max_wrong - o.wrong, cfg.otp_max_wrong_total - o.wrong_total) - 1);
      ev(q, d, left ? 'otp_wrong' : 'otp_locked', { detail: { remaining: left }, lat: c.lat, lng: c.lng });
      q.audit('delivery.otp_wrong', 'delivery', d.id, { remaining: left });
      q.fail(400, left ? `Mã nhận hàng không đúng. Còn ${left} lần thử` : 'Mã không đúng và đã bị khóa. Liên hệ điều phối', { field: 'otp', remaining: left, locked: !left });
    }
    const at = L.localIso();
    let coldWarn = [];
    const proof = q.db.tx(() => {
      move(q, d, ['in_transit'], 'delivered', { delivered_at: at, ...(cold ? { temp_deliver: cold.temp, temp_deliver_reason: cold.why } : {}) });
      if (cold) {
        coldWarn = logCold(q, d, 'deliver', cold);
        const mins = L.transitMinutes({ picked_at: d.picked_at, delivered_at: at });
        if (mins != null && mins > cfg.cold_max_hours * 60) {   // quá thời gian vận chuyển tối đa: cảnh báo điều phối, không chặn việc giao
          ev(q, d, 'cold_alert', { detail: { kind: 'transit_over', minutes: mins, max_hours: cfg.cold_max_hours } });
          coldWarn.push({ code: 'cold_transit_over', message: `Vận chuyển ${Math.floor(mins / 60)} giờ ${mins % 60} phút, quá ${cfg.cold_max_hours} giờ cho hàng lạnh. Đã báo điều phối` });
        }
      }
      const { id } = q.db.run(`INSERT INTO delivery_proofs(delivery_id, kind, photo, signature, recipient_name, relation, lat, lng, otp_ok, reason, note, by_user, at) VALUES (?, 'delivered', ?,?,?,?,?,?, 1, ?,?,?,?)`,
        d.id, photo, sig, name, rel, c.lat, c.lng, refused ? 'photo_refused' : null, refused ? (c.note || 'Người nhận từ chối chụp') : c.note, q.user.id, at);
      if ((d.cod_amount || 0) > 0) q.db.run('INSERT INTO delivery_cod(delivery_id, collector_id, amount, collected_at) VALUES (?,?,?,?)', d.id, q.user.id, d.cod_amount, at);
      ev(q, d, 'delivered', { from: 'in_transit', to: 'delivered', detail: { recipient: name, relation: rel, cod: d.cod_amount || 0, photo_refused: refused }, lat: c.lat, lng: c.lng });
      return id;
    });
    q.audit('delivery.deliver', 'delivery', d.id, { proof_id: proof, cod: d.cod_amount || 0 });
    return { ok: true, status: 'delivered', proof_id: proof, cod_collected: d.cod_amount || 0, ...(coldWarn.length ? { warnings: coldWarn } : {}) };
  };
  r.post('/api/delivery/:id/fail', ACTORS, (q) => {
    const d = load(q, q.params.id); mustActor(q, d);
    return once(q, d, 'fail', () => fail(q, d));
  });
  const fail = (q, d) => {
    if (d.status !== 'in_transit') q.fail(409, 'Đơn không ở trạng thái đang giao');
    const b = q.body, cfg = cfgOf(q), c = common(q, d, cfg);
    if (!L.FAIL_REASONS[b.reason]) q.fail(400, 'Chọn lý do giao không thành công', { field: 'reason' });
    if (b.reason === 'other' && String(b.note || '').trim().length < 3) q.fail(400, 'Ghi rõ lý do', { field: 'note' });
    const photo = L.checkImage(q.fail, b.photo, { field: 'photo', label: 'Ảnh hiện trường', max: L.PHOTO_MAX });
    const at = L.localIso(), left = Math.max(0, cfg.max_attempts - (d.attempts || 0));
    const proof = q.db.tx(() => {
      move(q, d, ['in_transit'], 'failed');
      const { id } = q.db.run(`INSERT INTO delivery_proofs(delivery_id, kind, photo, reason, note, lat, lng, by_user, at) VALUES (?, 'failed', ?,?,?,?,?,?,?)`,
        d.id, photo, b.reason, c.note, c.lat, c.lng, q.user.id, at);
      ev(q, d, 'failed', { from: 'in_transit', to: 'failed', detail: { reason: b.reason, attempts_left: left, must_return: left === 0 }, lat: c.lat, lng: c.lng });
      return id;
    });
    q.audit('delivery.fail', 'delivery', d.id, { reason: b.reason, attempts_left: left });
    return { ok: true, status: 'failed', proof_id: proof, attempts_left: left };
  };
};
