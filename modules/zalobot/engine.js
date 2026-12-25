// Zalo OA chatbot (mô phỏng): lưu trữ, gửi tin, máy trạng thái hội thoại tiếng Việt. Dùng cho webhook và cho "Thử chatbot" của nhân viên.
// Mỗi phòng khám một engine (createEngine chạy trong routes(), đóng quanh ctx của phòng khám đó; không có trạng thái cấp module).
// Tin ra CHỈ gồm: menu, lịch hẹn (mã, giờ, bác sĩ, trạng thái), số thứ tự, giờ làm việc, địa chỉ. Không có chẩn đoán, kết quả, tên thuốc, lý do khám.
const crypto = require('node:crypto');

const DEFAULT_LEGAL = {
  idle_minutes: 30,            // im lặng quá số phút này thì hội thoại về menu
  replay_window_sec: 300,      // webhook lệch giờ tối đa (chống phát lại)
  verify_ttl_min: 30,          // xác minh SĐT bằng OTP có hiệu lực bấy nhiêu phút
  rate_limit_per_min: 30,      // số tin vào tối đa mỗi phút cho một người dùng Zalo
  message_retention_days: 365, // lưu nội dung hội thoại tối đa (ngày)
  booking_days: 7,             // chỉ cho đặt trong N ngày tới qua Zalo
  extra_health_terms: [],      // từ khóa bổ sung bị chặn trong tin nhân viên/mẫu tin
};
const DEFAULT_SETTINGS = {
  enabled: '1', mode: 'mock', oa_id: '', oa_name: '', app_id: '',
  greeting: 'Xin chào! Mình là trợ lý Zalo của {phong_kham}.', address: '', hours_text: '', booking_enabled: '1',
};
// Cụm từ về sức khỏe không được xuất hiện trong tin do nhân viên soạn (trả lời, mẫu tin). Khớp sau khi chuẩn hóa chữ thường.
const HEALTH_RE = [/chẩn đoán/, /kết quả/, /xét nghiệm/, /đơn thuốc/, /toa thuốc/, /thuốc/, /bệnh(?! nhân)/, /ung thư/, /tiểu đường/, /huyết áp/, /siêu âm/, /x-?quang/, /\bct\b/, /\bmri\b/, /\bicd\b/, /đường huyết/, /kháng sinh/, /viêm/, /dị ứng/];

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return localDate(d); };
const WD = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const dayLabel = (s) => `${WD[new Date(s + 'T12:00:00').getDay()]} ${s.slice(8, 10)}/${s.slice(5, 7)}`;
const whenLabel = (iso) => `${iso.slice(11, 16)} ${dayLabel(iso.slice(0, 10))}`;
const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
const normPhone = (s) => { const d = String(s ?? '').replace(/\D/g, ''); return d.startsWith('84') && d.length === 11 ? '0' + d.slice(2) : d; };
const maskPhone = (p) => (p.length >= 7 ? p.slice(0, 3) + '****' + p.slice(-3) : '***');
const STATUS = { pending: 'chờ phòng khám xác nhận', confirmed: 'đã xác nhận', cancelled: 'đã hủy', done: 'đã hoàn tất', no_show: 'vắng mặt' };
const MENU_WORDS = new Set(['0', 'menu', 'bat dau', 'start', 'xin chao', 'chao', 'hi', 'hello', 'help', 'tro giup']);

function createEngine(ctx) {
  const { db, crypto: Cx } = ctx;
  const code = () => ctx.tenant?.code || '';
  const tag = () => code().toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const env = (name) => (tag() ? process.env[`${name}_${tag()}`] : process.env[name]) || '';
  const legal = () => ({ ...DEFAULT_LEGAL, ...(ctx.legal.get().zalo_bot || {}) });
  const enc = (v) => (v == null || v === '' ? null : Cx.encrypt(String(v)));
  const dec = (v) => { try { return v ? Cx.decrypt(v) : null; } catch { return null; } };
  const nowIso = () => new Date().toISOString();

  // ---------- cài đặt
  const setting = (k) => db.get('SELECT value FROM zb_settings WHERE key = ?', k)?.value ?? DEFAULT_SETTINGS[k];
  const allSettings = () => Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map(k => [k, setting(k)]));
  const setSetting = (k, v) => { if (!(k in DEFAULT_SETTINGS)) throw new Error('Khóa cài đặt không hợp lệ: ' + k); db.run('INSERT INTO zb_settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v)); };
  const clinicName = () => setting('oa_name') || ctx.tenant?.name || db.get("SELECT value FROM settings WHERE key IN ('clinic.name','clinic_name') ORDER BY key LIMIT 1")?.value || 'Phòng khám';
  const appEnabled = () => db.get("SELECT value FROM settings WHERE key = 'patientapp.enabled'")?.value !== '0';
  const botEnabled = () => setting('enabled') === '1' && appEnabled();
  const bookingEnabled = () => setting('booking_enabled') === '1' && db.get("SELECT value FROM settings WHERE key = 'patientapp.booking_enabled'")?.value !== '0';
  const envStatus = () => ({ secret_configured: !!env('ZALO_OA_SECRET'), token_configured: !!env('ZALO_OA_TOKEN'), app_id_configured: !!(env('ZALO_OA_APP_ID') || setting('app_id')),
    env_names: { secret: tag() ? `ZALO_OA_SECRET_${tag()}` : 'ZALO_OA_SECRET', token: tag() ? `ZALO_OA_TOKEN_${tag()}` : 'ZALO_OA_TOKEN', app_id: tag() ? `ZALO_OA_APP_ID_${tag()}` : 'ZALO_OA_APP_ID' } });

  // ---------- chặn thông tin sức khỏe trong tin do con người soạn
  function healthHit(text) {
    const t = String(text ?? '').toLowerCase().normalize('NFC');
    for (const re of HEALTH_RE) { const m = re.exec(t); if (m) return m[0]; }
    for (const w of legal().extra_health_terms || []) if (w && t.includes(String(w).toLowerCase())) return String(w);
    for (const d of db.all('SELECT name, active_ingredient FROM drugs')) {
      for (const n of [d.name, d.active_ingredient]) { const x = String(n || '').toLowerCase().trim(); if (x.length >= 4 && t.includes(x)) return x; }
    }
    return null;
  }

  // ---------- người dùng, tin nhắn
  const userRow = (uid) => db.get('SELECT * FROM zb_users WHERE zalo_uid = ?', uid);
  function ensureUser(uid, name) {
    let u = userRow(uid);
    if (!u) { db.run('INSERT INTO zb_users(zalo_uid, display_name, state, last_at) VALUES (?,?,?,?)', uid, String(name || 'Khách Zalo').slice(0, 80), JSON.stringify({ step: 'menu', d: {}, at: Date.now(), fresh: true }), nowIso()); u = userRow(uid); }
    else if (name && (!u.display_name || u.display_name === 'Khách Zalo') && name !== u.display_name) db.run('UPDATE zb_users SET display_name = ? WHERE zalo_uid = ?', String(name).slice(0, 80), uid);
    return u;
  }
  const getState = (u) => { try { const s = JSON.parse(u.state || 'null'); return s && s.step ? s : { step: 'menu', d: {}, at: 0, fresh: true }; } catch { return { step: 'menu', d: {}, at: 0, fresh: true }; } };
  const saveState = (uid, st) => db.run('UPDATE zb_users SET state = ?, last_at = ? WHERE zalo_uid = ?', JSON.stringify({ ...st, at: Date.now() }), nowIso(), uid);
  const isSim = (uid) => String(uid).startsWith('sim-');

  function store(uid, dir, text, { payload, mode, providerId, status } = {}) {
    return db.run('INSERT INTO zb_messages(zalo_uid, dir, text, payload, at, mode, provider_id, status) VALUES (?,?,?,?,?,?,?,?)',
      uid, dir, enc(text), payload ? enc(JSON.stringify(payload)) : null, nowIso(), mode || (isSim(uid) ? 'sim' : setting('mode')), providerId ?? null, status ?? null).id;
  }
  // Gửi tin ra: 'mock' (và người thử 'sim-') chỉ lưu; 'live' gọi API OA khi CÓ token trong biến môi trường (token không lưu CSDL).
  function send(uid, text, { payload } = {}) {
    const sim = isSim(uid), live = !sim && setting('mode') === 'live', token = env('ZALO_OA_TOKEN');
    const mode = sim ? 'sim' : live ? 'live' : 'mock';
    const id = store(uid, 'out', text, { payload, mode, status: live ? (token ? 'sending' : 'no_token') : 'stored' });
    if (live && token) liveSend(id, uid, text, token);
    return id;
  }
  function liveSend(id, uid, text, token) {
    const mark = (s) => { try { db.run('UPDATE zb_messages SET status = ? WHERE id = ?', s, id); } catch { /* CSDL đã đóng */ } };
    fetch('https://openapi.zalo.me/v3.0/oa/message/cs', { method: 'POST', headers: { 'Content-Type': 'application/json', access_token: token },
      body: JSON.stringify({ recipient: { user_id: uid }, message: { text } }), signal: AbortSignal.timeout(8000) })
      .then(async (r) => { const j = await r.json().catch(() => ({})); mark(r.ok && (j.error === 0 || j.error === undefined) ? 'sent' : 'failed'); })
      .catch(() => mark('failed'));
  }

  // ---------- nội dung cố định
  const menuText = (fresh) => `${fresh ? setting('greeting').replace('{phong_kham}', clinicName()) + '\n' : ''}Chọn một mục (gõ số):
1. Đặt lịch khám
2. Xem hoặc hủy lịch hẹn
3. Số thứ tự hôm nay
4. Giờ làm việc và địa chỉ
5. Gặp nhân viên
Gõ 0 bất cứ lúc nào để về menu.`;
  function hoursText() {
    const custom = setting('hours_text'); if (custom) return custom;
    const ch = ctx.legal.get().clinic_hours || {}, closed = ch.closed_weekdays ?? [0], shifts = ch.shifts ?? [['07:30', '11:30'], ['13:30', '17:00']];
    const open = [1, 2, 3, 4, 5, 6, 0].filter(d => !closed.includes(d)).map(d => WD[d]);
    const bh = ctx.services.booking?.hours?.();
    if (bh?.open_time && bh?.close_time) {
      const lunch = bh.lunch_start && bh.lunch_end ? `, nghỉ trưa ${bh.lunch_start}-${bh.lunch_end}` : '';
      return `${open.length === 7 ? 'Mọi ngày' : open[0] + ' đến ' + open[open.length - 1]}: ${bh.open_time}-${bh.close_time}${lunch}${closed.length ? `. Nghỉ ${closed.map(d => WD[d]).join(', ')}` : ''}.`;
    }
    return `${open.length === 7 ? 'Mọi ngày' : open[0] + ' đến ' + open[open.length - 1]}: ${shifts.map(([a, b]) => `${a}-${b}`).join(', ')}${closed.length ? `. Nghỉ ${closed.map(d => WD[d]).join(', ')}` : ''}.`;
  }
  function infoText() {
    const br = ctx.services.booking?.branches?.() || [];
    const addr = setting('address') || br.map(b => `${b.name}${b.address ? ': ' + b.address : ''}${b.phone ? ' (ĐT ' + b.phone + ')' : ''}`).join('\n') || 'Chưa cập nhật địa chỉ.';
    return `Giờ làm việc: ${hoursText()}\nĐịa chỉ:\n${addr}\nGõ 0 để về menu.`;
  }
  const list = (items) => items.map((x, i) => `${i + 1}. ${x}`).join('\n');
  const pick = (input, n) => { const m = /^\s*(\d{1,2})\s*[.)]?\s*$/.exec(input); const i = m ? Number(m[1]) : 0; return i >= 1 && i <= n ? i - 1 : -1; };
  const apptLine = (a) => `${a.code}: ${whenLabel(a.start_at)}${a.doctor_name ? ', ' + a.doctor_name : ''} (${STATUS[a.status] || a.status})`;

  // ---------- máy trạng thái
  const svc = () => ctx.services.booking;
  const otp = () => ctx.platform?.services?.patients?.otp;
  const verifiedPhone = (u) => {
    if (!u.verified_at || !u.phone_enc) return null;
    if (Date.now() - Date.parse(u.verified_at) > legal().verify_ttl_min * 60e3) return null;
    return dec(u.phone_enc);
  };
  const step = (st, name, d) => { st.step = name; if (d) st.d = d; return st; };
  const toMenu = (st) => { st.step = 'menu'; st.d = {}; st.fresh = false; return menuText(false); };

  function startBooking(st) {
    if (!bookingEnabled()) return toMenu(st) && 'Phòng khám đang tạm dừng đặt lịch qua Zalo. Gõ 5 để gặp nhân viên hoặc 0 về menu.';
    const br = svc().branches();
    if (br.length > 1) { step(st, 'b_branch', { branches: br.map(b => b.id) }); return `Chọn chi nhánh:\n${list(br.map(b => b.name))}\n0. Về menu`; }
    return askDoctor(st, { branch_id: br[0]?.id ?? 1 });
  }
  function askDoctor(st, d) {
    const docs = svc().doctors(d.branch_id);
    if (!docs.length) { toMenu(st); return 'Hiện chưa có bác sĩ nhận đặt lịch qua Zalo. Gõ 5 để gặp nhân viên.'; }
    // Phòng khám không cho chọn bác sĩ (mặc định): bỏ câu hỏi bác sĩ, phòng khám tự xếp bác sĩ còn trống khi đặt.
    if (!svc().chooseDoctor?.()) return askDate(st, { ...d, docs: docs.map(x => ({ id: x.id, name: x.full_name })), doctor_id: null, doctor_name: null, auto: true });
    step(st, 'b_doctor', { ...d, docs: docs.map(x => ({ id: x.id, name: x.full_name })) });
    return `Chọn bác sĩ:\n${list(['Bác sĩ bất kỳ (nhiều giờ trống nhất)', ...docs.map(x => x.full_name)])}\n0. Về menu`;
  }
  function askDate(st, d) {
    const days = Math.max(1, Math.min(14, Number(legal().booking_days) || 7)), out = [], cand = d.doctor_id ? [d.doctor_id] : d.docs.map(x => x.id), today = localDate();
    for (let i = 0; i < days; i++) {
      const date = addDays(today, i), n = new Set(cand.flatMap(id => { try { return svc().slots(id, date, { max_days_ahead: days }); } catch { return []; } })).size;
      if (n) out.push({ date, n });
    }
    if (!out.length) { toMenu(st); return `Trong ${days} ngày tới chưa còn giờ trống. Gõ 5 để gặp nhân viên.`; }
    step(st, 'b_date', { ...d, dates: out.map(x => x.date) });
    return `Chọn ngày khám:\n${list(out.map(x => `${dayLabel(x.date)} (${x.n} giờ trống)`))}\n0. Về menu`;
  }
  function askSlot(st, d) {
    const cand = d.doctor_id ? [d.doctor_id] : d.docs.map(x => x.id), map = new Map();
    for (const id of cand) { let s = []; try { s = svc().slots(id, d.date, { max_days_ahead: Number(legal().booking_days) || 7 }); } catch { /* bỏ qua */ } for (const t of s) if (!map.has(t)) map.set(t, id); }
    const slots = [...map.entries()].sort().slice(0, 12).map(([t, id]) => ({ t, id }));
    if (!slots.length) return askDate(st, d);
    step(st, 'b_slot', { ...d, slots });
    return `Giờ trống ${dayLabel(d.date)}:\n${list(slots.map(s => s.t.slice(11, 16)))}\nGõ số, hoặc gõ giờ (ví dụ 09:30). 0 để về menu.`;
  }
  const parseDob = (s) => {
    const t = String(s).trim(), y0 = new Date().getFullYear(); let m;
    if ((m = /^(\d{4})$/.exec(t))) return +m[1] >= 1900 && +m[1] <= y0 ? t : null;
    if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t))) {
      const iso = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`, d = new Date(iso + 'T12:00:00');
      return !Number.isNaN(d) && localDate(d) === iso && +m[3] >= 1900 && iso <= localDate() ? iso : null;
    }
    return null;
  };
  const dobShow = (s) => (s.length === 4 ? s : s.slice(0, 4));
  const summary = (d) => `Họ tên: ${d.full_name}\nNăm sinh: ${dobShow(d.dob)}\nSĐT: ${d.phone}\nGiờ khám: ${whenLabel(d.start_at)}${d.doctor_name ? '\nBác sĩ: ' + d.doctor_name : ''}`;

  function needVerify(st, u, intent) {
    const ph = verifiedPhone(u);
    if (ph) return runIntent(st, ph, intent);
    if (!otp()) { toMenu(st); return 'Xác minh số điện thoại chưa sẵn sàng. Gõ 5 để gặp nhân viên.'; }
    step(st, 'v_phone', { intent });
    return 'Để bảo vệ thông tin của bạn, mình cần xác minh số điện thoại. Nhập số điện thoại bạn đã dùng đặt lịch hoặc đăng ký khám (10 số), mình sẽ gửi mã xác minh. Gõ 0 để về menu.';
  }
  function runIntent(st, phone, intent) {
    if (intent === 'queue') {
      toMenu(st);
      const ids = db.all('SELECT id FROM patients WHERE phone_hash = ph_hash(?) AND deleted_at IS NULL', phone).map(r => r.id);
      const q = ids.length ? svc().queueFor(ids) : [];
      if (!q.length) return 'Hôm nay chưa thấy lượt khám nào đăng ký bằng số này. Nếu bạn đã đến phòng khám, gõ 5 để nhờ nhân viên kiểm tra.';
      return 'Số thứ tự hôm nay:\n' + q.map(x => {
        const state = x.state === 'waiting' ? `đang chờ, còn ${x.ahead ?? 0} người trước bạn${x.est_wait_minutes != null ? ` (khoảng ${x.est_wait_minutes} phút)` : ''}` : x.state === 'called' ? `đã đến lượt${x.room ? ', mời vào phòng ' + x.room : ''}` : 'đã qua lượt gọi hoặc đang thực hiện, hỏi lễ tân nếu cần';
        return `Số ${x.display_no}${x.room && x.state === 'waiting' ? ' (phòng ' + x.room + ')' : ''}: ${state}`;
      }).join('\n') + '\nGõ 0 để về menu.';
    }
    const appts = svc().listByPhone(phone, { from: localDate() + 'T00:00', limit: 10 }).filter(a => ['pending', 'confirmed'].includes(a.status));
    if (!appts.length) { toMenu(st); return 'Chưa có lịch hẹn sắp tới với số này. Gõ 1 để đặt lịch hoặc 0 về menu.'; }
    step(st, 'a_list', { phone, codes: appts.map(a => a.code) });
    return `Lịch hẹn sắp tới của số ${maskPhone(phone)}:\n${list(appts.map(apptLine))}\nGõ số của lịch muốn hủy, hoặc 0 để về menu.`;
  }

  function openHandoff(uid, st) {
    const open = db.get("SELECT id FROM zb_handoffs WHERE zalo_uid = ? AND status = 'open'", uid);
    if (!open) db.run("INSERT INTO zb_handoffs(zalo_uid, status, reason, opened_at) VALUES (?, 'open', 'Người dùng chọn gặp nhân viên', ?)", uid, nowIso());
    toMenu(st);
    return `Mình đã chuyển cuộc trò chuyện cho nhân viên. Nhân viên sẽ trả lời bạn trong giờ làm việc (${hoursText()}). Bạn cứ nhắn thêm nội dung cần hỗ trợ. Gõ 0 để quay lại menu tự động.`;
  }

  // Xử lý một tin vào, trả { text, payload? }. st thay đổi tại chỗ.
  function step_(uid, u, st, raw) {
    const input = String(raw ?? '').trim(), f = fold(input);
    if (MENU_WORDS.has(f)) { const fresh = !!st.fresh; toMenu(st); return { text: menuText(fresh || /chao|^hi$|hello/.test(f)) }; }
    const s = st.step, d = st.d || {};
    if (s === 'menu') {
      if (f === '1' || /^dat lich|dat hen|kham/.test(f)) return { text: startBooking(st) };
      if (f === '2' || /^(xem|huy) (lich|hen)|^lich hen/.test(f)) return { text: needVerify(st, u, 'appts') };
      if (f === '3' || /so thu tu|^stt/.test(f)) return { text: needVerify(st, u, 'queue') };
      if (f === '4' || /gio lam|dia chi|^gio/.test(f)) return { text: infoText() };
      if (f === '5' || /nhan vien|tu van|^gap/.test(f)) return { text: openHandoff(uid, st) };
      return { text: 'Mình chưa hiểu ý bạn.\n' + menuText(false) };
    }
    if (s === 'b_branch') { const i = pick(input, d.branches.length); if (i < 0) return { text: 'Vui lòng gõ số chi nhánh trong danh sách, hoặc 0 để về menu.' }; return { text: askDoctor(st, { branch_id: d.branches[i] }) }; }
    if (s === 'b_doctor') {
      const i = pick(input, d.docs.length + 1); if (i < 0) return { text: 'Vui lòng gõ số trong danh sách, hoặc 0 để về menu.' };
      return { text: askDate(st, { branch_id: d.branch_id, docs: d.docs, doctor_id: i === 0 ? null : d.docs[i - 1].id, doctor_name: i === 0 ? null : d.docs[i - 1].name }) };
    }
    if (s === 'b_date') { const i = pick(input, d.dates.length); if (i < 0) return { text: 'Vui lòng gõ số ngày trong danh sách, hoặc 0 để về menu.' }; return { text: askSlot(st, { ...d, date: d.dates[i], dates: undefined }) }; }
    if (s === 'b_slot') {
      let sl = null; const m = /^(\d{1,2})[:hH](\d{2})?$/.exec(input);
      if (m) sl = d.slots.find(x => x.t.slice(11, 16) === `${pad(+m[1])}:${m[2] || '00'}`);
      else { const i = pick(input, d.slots.length); if (i >= 0) sl = d.slots[i]; }
      if (!sl) return { text: 'Giờ này không có trong danh sách. Gõ số hoặc giờ đúng như danh sách, hoặc 0 để về menu.' };
      // auto: phòng khám tự xếp bác sĩ lúc đặt nên chưa báo tên bác sĩ (tin cuối báo đúng bác sĩ đã xếp)
      const doctor_name = d.auto ? null : d.doctor_name || d.docs.find(x => x.id === sl.id)?.name || null;
      step(st, 'b_name', { branch_id: d.branch_id, doctor_id: d.auto ? null : sl.id, doctor_name, start_at: sl.t });
      return { text: `Bạn chọn ${whenLabel(sl.t)}${doctor_name ? ' với ' + doctor_name : ''}.\nNhập họ và tên người đến khám:` };
    }
    if (s === 'b_name') {
      if (input.length < 2 || input.length > 80 || /\d/.test(input)) return { text: 'Họ tên chưa hợp lệ (2-80 chữ, không có số). Vui lòng nhập lại, hoặc 0 để về menu.' };
      step(st, 'b_dob', { ...d, full_name: input }); return { text: 'Nhập năm sinh (ví dụ 1990) hoặc ngày sinh đầy đủ (ví dụ 15/05/1990):' };
    }
    if (s === 'b_dob') {
      const dob = parseDob(input); if (!dob) return { text: 'Năm sinh chưa hợp lệ. Nhập dạng 1990 hoặc 15/05/1990, hoặc 0 để về menu.' };
      step(st, 'b_phone', { ...d, dob }); return { text: 'Nhập số điện thoại liên hệ (10 số):' };
    }
    if (s === 'b_phone') {
      const p = normPhone(input); if (!/^0\d{9}$/.test(p)) return { text: 'Số điện thoại chưa đúng (cần 10 số, bắt đầu bằng 0). Vui lòng nhập lại, hoặc 0 để về menu.' };
      const c = svc().consent();
      step(st, 'b_consent', { ...d, phone: p, consent_version: c.version });
      return { text: `Để đặt lịch, phòng khám cần lưu họ tên, năm sinh và số điện thoại của bạn (chỉ dùng để xếp lịch và liên hệ về lịch hẹn, phiên bản đồng ý ${c.version}).\n1. Tôi đồng ý\n2. Không đồng ý` };
    }
    if (s === 'b_consent') {
      const i = pick(input, 2); if (i < 0) return { text: 'Vui lòng gõ 1 để đồng ý hoặc 2 để không đồng ý.' };
      if (i === 1) { toMenu(st); return { text: 'Mình chưa thể đặt lịch khi chưa có đồng ý của bạn. Gõ 5 để gặp nhân viên hoặc 0 về menu.' }; }
      step(st, 'b_confirm'); return { text: `Vui lòng kiểm tra lại:\n${summary(d)}\n1. Xác nhận đặt lịch\n2. Hủy` };
    }
    if (s === 'b_confirm') {
      const i = pick(input, 2); if (i < 0) return { text: 'Gõ 1 để xác nhận đặt lịch hoặc 2 để hủy.' };
      if (i === 1) { toMenu(st); return { text: 'Đã hủy, chưa đặt lịch nào. ' + menuText(false) }; }
      try {
        const a = svc().book({ doctor_id: d.doctor_id, start_at: d.start_at, branch_id: d.branch_id, full_name: d.full_name, phone: d.phone, dob: d.dob, consent_version: d.consent_version },
          { source: 'zalo', max_days_ahead: Number(legal().booking_days) || 7, audit: { zalo: crypto.createHash('sha256').update(uid).digest('hex').slice(0, 12) } });
        toMenu(st);
        return { text: `Đã ghi nhận lịch hẹn ${a.code} lúc ${whenLabel(a.start_at)}${a.doctor_name ? ' với ' + a.doctor_name : ''}.\nTrạng thái: chờ phòng khám xác nhận. Phòng khám sẽ báo lại qua số điện thoại của bạn. Khi cần xem hoặc hủy lịch, gõ 2.`, payload: { appointment: a.code } };
      } catch (e) {
        if (e.status === 409 && /Khung giờ/.test(e.message)) { toMenu(st); return { text: e.message + '\nGõ 1 để chọn giờ khác, hoặc 0 về menu.' }; }
        toMenu(st); return { text: (e.status && e.status < 500 ? e.message : 'Hệ thống đang bận, vui lòng thử lại sau hoặc gõ 5 để gặp nhân viên.') + '\nGõ 0 để về menu.' };
      }
    }
    if (s === 'v_phone') {
      const p = normPhone(input); if (!/^0\d{9}$/.test(p)) return { text: 'Số điện thoại chưa đúng (cần 10 số, bắt đầu bằng 0). Vui lòng nhập lại, hoặc 0 để về menu.' };
      return sendOtp(uid, st, p, d.intent);
    }
    if (s === 'v_code') {
      if (f === 'gui lai' || f === 'lai') return sendOtp(uid, st, d.phone, d.intent);
      if (!/^\d{6}$/.test(input)) return { text: 'Mã gồm 6 chữ số. Nhập lại mã, gõ "gửi lại" để nhận mã mới, hoặc 0 để về menu.' };
      try { otp().verify({ phone: d.phone, purpose: 'zalo', code: input }); } catch (e) {
        if (e.status === 429 || e.status === 410 || /hết hạn|quá nhiều/i.test(e.message)) { toMenu(st); return { text: e.message + '\nGõ 2 hoặc 3 để thử lại, hoặc 0 về menu.' }; }
        return { text: (e.message || 'Mã chưa đúng') + '\nNhập lại mã, hoặc gõ "gửi lại".' };
      }
      db.run('UPDATE zb_users SET phone_hash = ph_hash(?), phone_enc = ?, verified_at = ? WHERE zalo_uid = ?', d.phone, enc(d.phone), nowIso(), uid);
      return { text: 'Đã xác minh số điện thoại.\n' + runIntent(st, d.phone, d.intent) };
    }
    if (s === 'a_list') {
      const i = pick(input, d.codes.length); if (i < 0) return { text: 'Gõ số của lịch muốn hủy, hoặc 0 để về menu.' };
      const a = svc().find(d.codes[i]);
      step(st, 'a_cancel', { phone: d.phone, code: d.codes[i] });
      return { text: `Bạn muốn hủy lịch ${a ? apptLine(a) : d.codes[i]}?\n1. Hủy lịch này\n2. Giữ lịch` };
    }
    if (s === 'a_cancel') {
      const i = pick(input, 2); if (i < 0) return { text: 'Gõ 1 để hủy lịch hoặc 2 để giữ lịch.' };
      if (i === 1) { toMenu(st); return { text: 'Đã giữ nguyên lịch hẹn. Gõ 0 để về menu.' }; }
      // chỉ hủy lịch thuộc SĐT đã xác minh (kiểm tra lại, không tin mã lưu trong trạng thái)
      const mine = svc().listByPhone(d.phone, { from: localDate() + 'T00:00', limit: 50 }).some(a => a.code === d.code);
      if (!mine) { toMenu(st); return { text: 'Không tìm thấy lịch hẹn này với số đã xác minh.' }; }
      try { svc().cancel(d.code, { by: 'zalo', note: 'Hủy qua Zalo', audit: { zalo: crypto.createHash('sha256').update(uid).digest('hex').slice(0, 12) } }); } catch (e) { toMenu(st); return { text: (e.status && e.status < 500 ? e.message : 'Hệ thống đang bận, vui lòng thử lại sau') + '. Gõ 0 để về menu.' }; }
      toMenu(st); return { text: `Đã hủy lịch hẹn ${d.code}. Gõ 1 nếu muốn đặt lịch mới, hoặc 0 để về menu.` };
    }
    toMenu(st); return { text: menuText(false) };
  }
  function sendOtp(uid, st, phone, intent) {
    let r;
    try { r = otp().send({ phone, purpose: 'zalo', ip: null, ref: 'zalo' }); } catch (e) { return { text: (e.status && e.status < 500 ? e.message : 'Chưa gửi được mã xác minh, vui lòng thử lại sau') + '\nNhập lại số điện thoại hoặc gõ 0 để về menu.' }; }
    step(st, 'v_code', { phone, intent });
    return { text: `Mình đã gửi mã xác minh 6 số đến ${maskPhone(phone)}. Nhập mã vào đây (hiệu lực ${Math.round((r.expires_in || 300) / 60)} phút). Gõ "gửi lại" để nhận mã mới, 0 để về menu.`, payload: r.dev_code ? { dev_code: r.dev_code } : undefined };
  }

  // Nhận một tin vào của người dùng Zalo. opts: { name, providerId }. Trả { in_id, out: [{id, text}], handoff }
  function receive(uid, text, { name, providerId } = {}) {
    const u = ensureUser(uid, name), sim = isSim(uid);
    const inId = store(uid, 'in', String(text ?? '').slice(0, 1000), { providerId });
    db.run('UPDATE zb_users SET last_at = ? WHERE zalo_uid = ?', nowIso(), uid);
    const res = { in_id: inId, out: [], handoff: null };
    if (u.blocked) return res;
    if (!sim) {   // giới hạn tần suất theo người dùng Zalo
      const lim = Math.max(1, Number(legal().rate_limit_per_min) || 30);
      const n = db.get("SELECT COUNT(*) n FROM zb_messages WHERE zalo_uid = ? AND dir = 'in' AND at > ?", uid, new Date(Date.now() - 60e3).toISOString()).n;
      if (n > lim) {
        if (n === lim + 1) res.out.push({ id: send(uid, 'Bạn nhắn quá nhanh, vui lòng chờ một phút rồi nhắn lại.'), text: 'rate' });
        res.limited = true; return res;
      }
    }
    const st = getState(u), idle = Math.max(1, Number(legal().idle_minutes) || 30) * 60e3;
    if (!st.at || Date.now() - st.at > idle) { st.step = 'menu'; st.d = {}; st.fresh = true; }   // im lặng quá lâu: về đầu
    const f = fold(text), handoff = db.get("SELECT id FROM zb_handoffs WHERE zalo_uid = ? AND status = 'open'", uid);
    if (handoff && !MENU_WORDS.has(f)) { db.run('UPDATE zb_handoffs SET last_user_at = ? WHERE id = ?', nowIso(), handoff.id); res.handoff = handoff.id; saveState(uid, st); return res; }   // nhân viên đang xử lý: bot im lặng
    if (handoff) db.run("UPDATE zb_handoffs SET status = 'closed', closed_at = ?, closed_by = 'user' WHERE id = ?", nowIso(), handoff.id);
    if (/^(tu choi|stop)$/.test(f)) { db.run('UPDATE zb_users SET marketing_optout = 1 WHERE zalo_uid = ?', uid); saveState(uid, { step: 'menu', d: {}, fresh: false }); const id = send(uid, 'Mình đã ghi nhận: bạn không nhận tin quảng cáo nữa. Tin nhắc lịch hẹn vẫn được gửi. Gõ 0 để về menu.'); res.out.push({ id }); return res; }
    let r;
    try { r = step_(uid, userRow(uid), st, text); } catch (e) { st.step = 'menu'; st.d = {}; r = { text: 'Xin lỗi, hệ thống đang bận. Vui lòng thử lại sau hoặc gõ 5 để gặp nhân viên.' }; }
    saveState(uid, st);
    res.out.push({ id: send(uid, r.text, { payload: r.payload }), text: r.text });
    res.handoff = db.get("SELECT id FROM zb_handoffs WHERE zalo_uid = ? AND status = 'open'", uid)?.id ?? null;
    return res;
  }
  // Người dùng mới theo dõi OA / gửi tệp không đọc được
  const follow = (uid, name) => { ensureUser(uid, name); const st = { step: 'menu', d: {}, fresh: false }; saveState(uid, st); return send(uid, menuText(true)); };
  const unsupported = (uid, name, kind) => { ensureUser(uid, name); store(uid, 'in', `[${kind}]`); return send(uid, 'Mình chưa đọc được hình ảnh hoặc tệp. Vui lòng nhắn chữ, hoặc gõ 5 để gặp nhân viên.'); };

  function purgeOld() {
    const days = Math.max(30, Number(legal().message_retention_days) || 365);
    const cut = new Date(Date.now() - days * 86400e3).toISOString();
    const n = db.run('DELETE FROM zb_messages WHERE at < ?', cut).changes;
    db.run('DELETE FROM zb_replay WHERE at < ?', new Date(Date.now() - 3600e3).toISOString());
    return n;
  }

  return { setting, allSettings, setSetting, clinicName, botEnabled, appEnabled, env, envStatus, legal, healthHit, userRow, ensureUser, isSim, store, send, receive, follow, unsupported, purgeOld, enc, dec, menuText, hoursText, DEFAULT_SETTINGS };
}

module.exports = { createEngine, DEFAULT_LEGAL, DEFAULT_SETTINGS, HEALTH_RE, fold, localDate };
