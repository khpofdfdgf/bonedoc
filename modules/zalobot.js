// Module Zalo OA chatbot (chế độ mô phỏng): webhook có chữ ký, hội thoại đặt lịch/xem-hủy lịch/số thứ tự/giờ làm việc/gặp nhân viên,
// hộp thư cho nhân viên, mẫu tin ZBS. Xem docs/modules/zalobot.md. Bảng riêng: zb_*. Gói thuê bao: patient_app.
const runtime = require('../core/runtime');
const crypto = require('node:crypto');
const { createEngine, fold } = require('./zalobot/engine');

const STAFF = ['manager', 'receptionist'];
const MGR = ['manager'];
const UID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const SAMPLE = { ten: 'Nguyễn Văn A', gio: '09:30', ngay: '24/12', ma_lich: 'LH0001', so: 'A012', phong: 'Phòng 1', link: 'https://example.invalid/khao-sat/mau' };
const DEFAULT_TEMPLATES = [
  ['appt_confirmed', 'Xác nhận lịch hẹn', 'care', 'Lịch hẹn {{ma_lich}} tại {{phong_kham}} lúc {{gio}} ngày {{ngay}} đã được xác nhận.'],
  ['appt_reminder', 'Nhắc lịch hẹn', 'care', 'Nhắc lịch: {{ten}} có lịch hẹn tại {{phong_kham}} lúc {{gio}} ngày {{ngay}} (mã {{ma_lich}}).'],
  ['queue_turn', 'Sắp đến lượt', 'care', 'Sắp đến lượt của {{ten}}: số {{so}}, vui lòng đến {{phong}}.'],
  ['result_ready', 'Có kết quả mới', 'care', 'Bạn có kết quả mới tại {{phong_kham}}. Mở app bệnh nhân để xem.'],
  ['followup_reminder', 'Nhắc tái khám', 'care', 'Đã đến hạn hẹn tái khám tại {{phong_kham}}. Mở app hoặc nhắn Zalo để đặt lịch.'],
  ['survey', 'Khảo sát sau khám', 'care', 'Cảm ơn bạn đã đến {{phong_kham}}. Mời bạn góp ý về lần khám vừa qua: {{link}}'],
  ['promo', 'Thông tin ưu đãi (quảng cáo)', 'marketing', '[QC] {{phong_kham}} gửi thông tin dịch vụ mới. Soạn TỪ CHỐI để ngừng nhận tin quảng cáo.'],
];
const paramsOf = (body) => [...new Set([...String(body).matchAll(/\{\{([a-z][a-z0-9_]*)\}\}/g)].map(m => m[1]))];

module.exports = {
  name: 'zalobot',
  feature: 'patient_app',

  migrate(db) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS zb_settings(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS zb_users(
      zalo_uid TEXT PRIMARY KEY, display_name TEXT, phone_hash TEXT, phone_enc TEXT, patient_id INTEGER, verified_at TEXT,
      state TEXT, last_at TEXT, blocked INTEGER NOT NULL DEFAULT 0, marketing_optout INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS zb_messages(
      id INTEGER PRIMARY KEY, zalo_uid TEXT NOT NULL, dir TEXT NOT NULL CHECK (dir IN ('in','out')),
      text TEXT,                       -- mã hóa bằng ctx.crypto.encrypt
      payload TEXT,                    -- mã hóa (JSON)
      at TEXT NOT NULL, mode TEXT, provider_id TEXT, status TEXT);
    CREATE INDEX IF NOT EXISTS ix_zb_messages_uid ON zb_messages(zalo_uid, id);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_zb_messages_provider ON zb_messages(provider_id) WHERE provider_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS zb_handoffs(
      id INTEGER PRIMARY KEY, zalo_uid TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', reason TEXT, opened_at TEXT NOT NULL,
      last_user_at TEXT, first_reply_at TEXT, assigned_user_id INTEGER, assigned_name TEXT, closed_at TEXT, closed_by TEXT);
    CREATE INDEX IF NOT EXISTS ix_zb_handoffs_uid ON zb_handoffs(zalo_uid, status);
    CREATE TABLE IF NOT EXISTS zb_templates(
      key TEXT PRIMARY KEY, label TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'care' CHECK (kind IN ('care','marketing')),
      template_id TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, params TEXT NOT NULL DEFAULT '[]',
      approved INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, updated_at TEXT, updated_by TEXT);
    CREATE TABLE IF NOT EXISTS zb_replay(mac_hash TEXT PRIMARY KEY, at TEXT NOT NULL);`);
    for (const [key, label, kind, body] of DEFAULT_TEMPLATES)
      db.run('INSERT OR IGNORE INTO zb_templates(key, label, kind, body, params) VALUES (?,?,?,?,?)', key, label, kind, body, JSON.stringify(paramsOf(body)));
  },

  routes(r, ctx) {
    const { fail } = ctx;
    const E = createEngine(ctx), db = ctx.db;
    const purgeNow = () => { try { E.purgeOld(); } catch { /* CSDL đang đóng */ } }, purge = runtime.leaderOnly(purgeNow);
    setTimeout(purge, 10e3).unref(); setInterval(purge, 6 * 3600e3).unref();
    ctx.services.zalobot = { handle: (uid, text, o) => E.receive(uid, text, o), purge: () => E.purgeOld() };

    const uidOf = (q) => { const u = String(q.params.uid ?? ''); if (!UID_RE.test(u)) fail(400, 'Mã người dùng Zalo không hợp lệ'); return u; };
    const view = (m) => { const p = m.payload ? E.dec(m.payload) : null; let payload = null; try { payload = p ? JSON.parse(p) : null; } catch { /* bỏ */ } return { id: m.id, dir: m.dir, text: E.dec(m.text) ?? '', at: m.at, mode: m.mode, status: m.status, payload }; };
    const handoffOf = (uid) => db.get("SELECT * FROM zb_handoffs WHERE zalo_uid = ? AND status = 'open'", uid) ?? null;
    const msgsAfter = (uid, id) => db.all('SELECT * FROM zb_messages WHERE zalo_uid = ? AND id > ? ORDER BY id', uid, id).map(view);

    // ================= Webhook Zalo OA (PUBLIC, có chữ ký) =================
    // Chữ ký: header X-ZEvent-Signature = "mac=" + sha256_hex(appId + thân_yêu_cầu_gốc + timestamp + OASecretKey), theo mô tả cộng đồng/SDK Zalo OA.
    // CẦN ĐỐI CHIẾU TÀI LIỆU ZALO (developers.zalo.me không truy cập được từ môi trường dựng). Bí mật và token chỉ ở biến môi trường:
    // ZALO_OA_SECRET_<MÃ>, ZALO_OA_APP_ID_<MÃ> (hoặc cài đặt app_id), ZALO_OA_TOKEN_<MÃ>.
    // shortcut: q.headers của lõi chưa chuyển header X-ZEvent-Signature, nên nhận chữ ký từ header nếu có, không thì từ query ?mac= (cùng công thức); lõi cần chuyển header (xem báo cáo).
    r.post('/api/zalobot/webhook', r.PUBLIC, (q) => {
      const secret = E.env('ZALO_OA_SECRET'), appId = E.env('ZALO_OA_APP_ID') || E.setting('app_id');
      if (!secret || !appId) fail(503, 'Webhook Zalo chưa được cấu hình (thiếu ZALO_OA_SECRET hoặc mã ứng dụng của phòng khám)');
      const sig = String(q.headers?.['x-zevent-signature'] ?? q.query?.mac ?? '').trim().replace(/^mac=/i, '').toLowerCase();
      const tsRaw = q.body.timestamp == null ? '' : String(q.body.timestamp);
      const want = crypto.createHash('sha256').update(appId + String(q.rawBody ?? '') + tsRaw + secret).digest('hex');
      const a = Buffer.from(sig), b = Buffer.from(want);
      if (!tsRaw || a.length !== b.length || !crypto.timingSafeEqual(a, b)) { q.audit('zalobot_webhook_rejected', 'zb_webhook', null, { reason: 'signature' }); fail(401, 'Chữ ký không hợp lệ'); }
      let ts = Number(tsRaw); if (ts > 0 && ts < 1e11) ts *= 1000;   // giây -> mili giây
      const win = Number(E.legal().replay_window_sec) || 300;
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > win * 1000) { q.audit('zalobot_webhook_rejected', 'zb_webhook', null, { reason: 'expired' }); fail(401, `Yêu cầu hết hạn (lệch quá ${Math.round(win / 60)} phút)`); }
      if (!db.run('INSERT OR IGNORE INTO zb_replay(mac_hash, at) VALUES (?,?)', crypto.createHash('sha256').update(sig).digest('hex'), new Date().toISOString()).changes) return { ok: true, duplicate: true };
      if (!E.botEnabled()) return { ok: true, ignored: 'disabled' };
      const ev = String(q.body.event_name || ''), uid = String(q.body.sender?.id ?? q.body.follower?.id ?? ''), name = q.body.sender?.display_name;
      if (!UID_RE.test(uid)) fail(400, 'Thiếu mã người dùng Zalo');
      if (ev === 'follow') { E.follow(uid, name); return { ok: true }; }
      if (ev === 'unfollow') { E.ensureUser(uid, name); db.run('UPDATE zb_users SET blocked = 1 WHERE zalo_uid = ?', uid); return { ok: true }; }
      if (ev === 'user_send_text') {
        const text = String(q.body.message?.text ?? '').slice(0, 1000), msgId = q.body.message?.msg_id ? String(q.body.message.msg_id) : null;
        if (msgId && db.get('SELECT 1 FROM zb_messages WHERE provider_id = ?', msgId)) return { ok: true, duplicate: true };
        const res = E.receive(uid, text, { name, providerId: msgId });
        return { ok: true, limited: !!res.limited };
      }
      if (/^user_send_/.test(ev)) { E.unsupported(uid, name, ev.replace('user_send_', '')); return { ok: true }; }
      return { ok: true, ignored: ev || 'unknown' };
    });

    // ================= Nhân viên =================
    // Thử chatbot: chạy ĐÚNG máy trạng thái như webhook; người dùng thử luôn có mã 'sim-...', không bao giờ gọi API Zalo thật.
    r.post('/api/zalobot/simulate', STAFF, (q) => {
      const uid = 'sim-' + String(q.body.uid || q.user.id).replace(/^sim-/, '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40);
      if (!UID_RE.test(uid)) fail(400, 'Mã người thử không hợp lệ');
      if (q.body.reset) {
        db.tx(() => { for (const t of ['zb_messages', 'zb_handoffs', 'zb_users']) db.run(`DELETE FROM ${t} WHERE zalo_uid = ?`, uid); });
        return { uid, messages: [], reset: true };
      }
      const text = String(q.body.text ?? '').trim(); if (!text) fail(400, 'Cần nhập nội dung tin nhắn', { field: 'text' });
      if (text.length > 1000) fail(400, 'Tin nhắn quá dài (tối đa 1000 ký tự)', { field: 'text' });
      const last = db.get('SELECT COALESCE(MAX(id), 0) m FROM zb_messages WHERE zalo_uid = ?', uid).m;
      E.receive(uid, text, { name: String(q.body.name || 'Người thử ' + q.user.full_name).slice(0, 80) });
      const messages = msgsAfter(uid, last);
      q.audit('zalobot_simulate', 'zb_user', uid, { len: text.length });
      return { uid, messages, handoff: handoffOf(uid)?.id ?? null, dev_code: messages.map(m => m.payload?.dev_code).filter(Boolean).pop() ?? null, step: JSON.parse(E.userRow(uid).state || '{}').step };
    });

    r.get('/api/zalobot/conversations', STAFF, (q) => {
      const where = [], args = [];
      if (q.query.filter === 'handoff') where.push('h.id IS NOT NULL');
      if (q.query.q) { where.push('u.display_name LIKE ?'); args.push('%' + String(q.query.q).slice(0, 60) + '%'); }
      const rows = db.all(`SELECT u.zalo_uid, u.display_name, u.verified_at, u.last_at, u.blocked, h.id AS handoff_id, h.opened_at AS handoff_at,
          (SELECT MAX(id) FROM zb_messages m WHERE m.zalo_uid = u.zalo_uid) AS last_id
        FROM zb_users u LEFT JOIN zb_handoffs h ON h.zalo_uid = u.zalo_uid AND h.status = 'open'
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY (h.id IS NOT NULL) DESC, u.last_at DESC LIMIT 200`, ...args);
      return rows.map(x => {
        const m = x.last_id ? db.get('SELECT * FROM zb_messages WHERE id = ?', x.last_id) : null;
        return { zalo_uid: x.zalo_uid, display_name: x.display_name, simulated: E.isSim(x.zalo_uid), verified: !!x.verified_at, blocked: !!x.blocked, last_at: x.last_at,
          handoff: !!x.handoff_id, handoff_at: x.handoff_at, needs_reply: !!x.handoff_id && m?.dir === 'in', last: m ? { dir: m.dir, text: (E.dec(m.text) || '').slice(0, 120), at: m.at } : null };
      });
    });
    r.get('/api/zalobot/conversations/:uid', STAFF, (q) => {
      const uid = uidOf(q), u = E.userRow(uid) || fail(404, 'Không thấy cuộc trò chuyện');
      const messages = db.all('SELECT * FROM (SELECT * FROM zb_messages WHERE zalo_uid = ? ORDER BY id DESC LIMIT 200) ORDER BY id', uid).map(view);
      q.audit('read', 'zb_user', uid);
      return { zalo_uid: uid, display_name: u.display_name, simulated: E.isSim(uid), verified: !!u.verified_at, blocked: !!u.blocked, handoff: handoffOf(uid), messages };
    });
    r.post('/api/zalobot/conversations/:uid/reply', STAFF, (q) => {
      const uid = uidOf(q), u = E.userRow(uid) || fail(404, 'Không thấy cuộc trò chuyện');
      const text = String(q.body.text ?? '').trim();
      if (!text) fail(400, 'Cần nhập nội dung trả lời', { field: 'text' });
      if (text.length > 500) fail(400, 'Tin trả lời tối đa 500 ký tự', { field: 'text' });
      if (u.blocked) fail(409, 'Người dùng đã bỏ theo dõi OA, không gửi được');
      const hit = E.healthHit(text);
      if (hit) fail(400, `Tin Zalo không được chứa thông tin sức khỏe (chẩn đoán, kết quả, tên thuốc): "${hit}". Hãy mời bệnh nhân mở app hoặc gọi phòng khám.`, { field: 'text' });
      const id = E.send(uid, text, { payload: { staff: q.user.full_name } });
      const h = handoffOf(uid);
      if (h) db.run('UPDATE zb_handoffs SET first_reply_at = COALESCE(first_reply_at, ?), assigned_user_id = COALESCE(assigned_user_id, ?), assigned_name = COALESCE(assigned_name, ?) WHERE id = ?', new Date().toISOString(), q.user.id, q.user.full_name, h.id);
      q.audit('zalobot_reply', 'zb_user', uid, { len: text.length });
      return { ok: true, message: view(db.get('SELECT * FROM zb_messages WHERE id = ?', id)) };
    });
    r.post('/api/zalobot/conversations/:uid/close', STAFF, (q) => {
      const uid = uidOf(q), h = handoffOf(uid) || fail(409, 'Cuộc trò chuyện này không ở hàng chờ nhân viên');
      db.run("UPDATE zb_handoffs SET status = 'closed', closed_at = ?, closed_by = ? WHERE id = ?", new Date().toISOString(), q.user.full_name, h.id);
      db.run("UPDATE zb_users SET state = ? WHERE zalo_uid = ?", JSON.stringify({ step: 'menu', d: {}, at: Date.now(), fresh: false }), uid);
      q.audit('zalobot_close', 'zb_user', uid);
      return { ok: true };
    });

    // ---- Cài đặt (bí mật/token KHÔNG bao giờ trả về: chỉ cho biết đã cấu hình chưa)
    r.get('/api/zalobot/settings', STAFF, () => ({ settings: E.allSettings(), ...E.envStatus(), clinic_name: E.clinicName(), legal: E.legal(), app_enabled: E.appEnabled(),
      counts: { users: db.get('SELECT COUNT(*) n FROM zb_users').n, handoffs_open: db.get("SELECT COUNT(*) n FROM zb_handoffs WHERE status = 'open'").n },
      webhook_path: `/api/zalobot/webhook?clinic=${ctx.tenant?.code ?? ''}` }));
    r.put('/api/zalobot/settings', MGR, (q) => {
      const b = q.body, out = {}, S = E.DEFAULT_SETTINGS;
      for (const k of Object.keys(S)) {
        if (b[k] === undefined) continue;
        let v = b[k];
        if (['enabled', 'booking_enabled'].includes(k)) v = v === true || v === 1 || v === '1' ? '1' : '0';
        else if (k === 'mode') { if (!['mock', 'live'].includes(v)) fail(400, 'Chế độ phải là mock hoặc live', { field: k }); if (v === 'live' && !E.env('ZALO_OA_TOKEN')) fail(409, `Chưa có token Zalo OA trong biến môi trường ${E.envStatus().env_names.token}. Chế độ live chỉ bật khi đã cấu hình.`, { field: k }); }
        else { v = String(v ?? '').trim(); const max = { greeting: 300, address: 300, hours_text: 300, oa_id: 40, app_id: 40, oa_name: 80 }[k] ?? 80; if (v.length > max) fail(400, `Tối đa ${max} ký tự`, { field: k }); }
        if (['greeting', 'address', 'hours_text'].includes(k) && E.healthHit(v)) fail(400, 'Nội dung không được chứa thông tin sức khỏe', { field: k });
        E.setSetting(k, v); out[k] = v;
      }
      q.audit('zalobot_settings', 'zb_settings', null, { keys: Object.keys(out) });
      return { ok: true, settings: E.allSettings() };
    });

    // ---- Mẫu tin ZBS (tin chăm sóc tách khỏi quảng cáo)
    const tview = (t) => ({ ...t, params: JSON.parse(t.params || '[]'), approved: !!t.approved, enabled: !!t.enabled });
    r.get('/api/zalobot/templates', STAFF, () => db.all('SELECT * FROM zb_templates ORDER BY kind, key').map(tview));
    r.put('/api/zalobot/templates', MGR, (q) => {
      const b = q.body, key = String(b.key ?? '');
      if (!/^[a-z][a-z0-9_]{2,40}$/.test(key)) fail(400, 'Khóa mẫu gồm chữ thường, số, gạch dưới (3-41 ký tự)', { field: 'key' });
      const cur = db.get('SELECT * FROM zb_templates WHERE key = ?', key);
      const kind = cur ? cur.kind : (b.kind === 'marketing' ? 'marketing' : 'care');
      const body = b.body === undefined ? cur?.body : String(b.body).trim();
      const label = b.label === undefined ? cur?.label : String(b.label).trim();
      if (!body || body.length > 400) fail(400, 'Nội dung mẫu cần 1-400 ký tự', { field: 'body' });
      if (!label || label.length > 80) fail(400, 'Cần tên mẫu (tối đa 80 ký tự)', { field: 'label' });
      const hit = E.healthHit(body.replace(/\{\{[a-z0-9_]+\}\}/g, ''));
      if (hit) fail(400, `Mẫu tin không được chứa thông tin sức khỏe ("${hit}"). Chỉ nhắc mở app để xem.`, { field: 'body' });
      const prefix = String(q.legal.messaging?.ad_prefix || '[QC]'), isAd = body.startsWith(prefix);
      if (kind === 'marketing' && !(isAd && /tu choi/.test(fold(body)))) fail(400, `Mẫu quảng cáo phải bắt đầu bằng nhãn ${prefix} và có hướng dẫn từ chối nhận tin (Soạn TỪ CHỐI)`, { field: 'body' });
      if (kind === 'care' && isAd) fail(400, 'Tin chăm sóc không được mang nhãn quảng cáo; hãy tạo mẫu quảng cáo riêng', { field: 'body' });
      const tid = b.template_id === undefined ? (cur?.template_id ?? '') : String(b.template_id).trim().slice(0, 40);
      const approved = b.approved === undefined ? (cur?.approved ?? 0) : (b.approved ? 1 : 0), enabled = b.enabled === undefined ? (cur?.enabled ?? 1) : (b.enabled ? 1 : 0);
      if (approved && !tid) fail(400, 'Mẫu đã được Zalo duyệt cần có mã mẫu (template_id)', { field: 'template_id' });
      db.run(`INSERT INTO zb_templates(key, label, kind, template_id, body, params, approved, enabled, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(key) DO UPDATE SET label = excluded.label, template_id = excluded.template_id, body = excluded.body, params = excluded.params, approved = excluded.approved, enabled = excluded.enabled, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      key, label, kind, tid, body, JSON.stringify(paramsOf(body)), approved, enabled, new Date().toISOString(), q.user.full_name);
      q.audit(cur ? 'update' : 'create', 'zb_template', key);
      return tview(db.get('SELECT * FROM zb_templates WHERE key = ?', key));
    });
    // Gửi thử MÔ PHỎNG: luôn gửi vào cuộc trò chuyện thử của người dùng đang đăng nhập (sim-<id>), không bao giờ ra ngoài.
    r.post('/api/zalobot/templates/:key/test', STAFF, (q) => {
      const t = db.get('SELECT * FROM zb_templates WHERE key = ?', q.params.key) || fail(404, 'Không thấy mẫu tin');
      const given = q.body.params && typeof q.body.params === 'object' ? q.body.params : {};
      const text = t.body.replace(/\{\{([a-z][a-z0-9_]*)\}\}/g, (_, k) => String(given[k] ?? (k === 'phong_kham' ? E.clinicName() : SAMPLE[k] ?? `[${k}]`)).slice(0, 80));
      const uid = 'sim-' + q.user.id;
      E.ensureUser(uid, 'Người thử ' + q.user.full_name);
      const id = E.send(uid, text, { payload: { template: t.key, kind: t.kind, simulated: true } });
      q.audit('zalobot_template_test', 'zb_template', t.key);
      return { ok: true, uid, kind: t.kind, text, message_id: id, note: 'Mô phỏng: tin chỉ lưu trong cuộc trò chuyện thử, không gửi qua Zalo.' };
    });
  },

  menu: [
    { key: 'zalo_bot', label: 'Zalo OA & chatbot', roles: STAFF, icon: 'message', group: 'crm', order: 4 },
  ],
};
