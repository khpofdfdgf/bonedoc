// Nhóm ZL: Zalo OA chatbot (mô phỏng): webhook có chữ ký, hội thoại, xác minh OTP, chuyển nhân viên, tin ra không có thông tin sức khỏe, giới hạn tần suất.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { startPA } = require('./pa_helper');
const { HEALTH_RE } = require('../modules/zalobot/engine');

const SECRET = 'bi-mat-thu-PKA', APP = '1234567890';
process.env.ZALO_OA_SECRET_PKA = SECRET; process.env.ZALO_OA_APP_ID_PKA = APP;
delete process.env.ZALO_OA_TOKEN_PKA;

const mac = (raw, ts) => crypto.createHash('sha256').update(APP + raw + ts + SECRET).digest('hex');
// Gửi một sự kiện Zalo có chữ ký (chữ ký ở ?mac= vì q.headers của lõi chưa chuyển X-ZEvent-Signature)
async function hook(s, body, { clinic = 'PKA', ts = Date.now(), sign = true, badSig = false, base = s.client() } = {}) {
  const b = { app_id: APP, timestamp: String(ts), ...body }, raw = JSON.stringify(b);
  const m = badSig ? 'f'.repeat(64) : mac(raw, b.timestamp);
  return base.post(`/api/zalobot/webhook?clinic=${clinic}${sign ? '&mac=' + m : ''}`, b);
}
let seq = 0;
const text = (uid, t, extra = {}) => ({ event_name: 'user_send_text', sender: { id: uid }, message: { text: t, msg_id: `m${Date.now()}-${++seq}` }, ...extra });
const lastOut = async (mgr, uid) => { const c = (await mgr.get(`/api/zalobot/conversations/${uid}`)).data; return { c, out: c.messages.filter(m => m.dir === 'out').pop() }; };
async function say(s, mgr, uid, t) { const r = await hook(s, text(uid, t)); assert.equal(r.status, 200, JSON.stringify(r.data)); return (await lastOut(mgr, uid)).out; }

test('ZL: chữ ký đúng/sai/hết hạn/phát lại/chưa cấu hình', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly');
  try {
    const ok = await hook(s, text('u1', 'menu'));
    assert.equal(ok.status, 200); assert.equal(ok.data.ok, true);
    assert.match((await lastOut(mgr, 'u1')).out.text, /1\. Đặt lịch khám/);
    // chữ ký sai / thiếu
    assert.equal((await hook(s, text('u1', 'x'), { badSig: true })).status, 401);
    assert.equal((await hook(s, text('u1', 'x'), { sign: false })).status, 401);
    // thân bị sửa sau khi ký
    const b = { app_id: APP, timestamp: String(Date.now()), ...text('u1', 'abc') };
    assert.equal((await s.client().post(`/api/zalobot/webhook?clinic=PKA&mac=${mac(JSON.stringify(b), b.timestamp)}`, { ...b, message: { ...b.message, text: 'khác' } })).status, 401);
    // hết hạn (lệch 10 phút) dù chữ ký đúng
    const old = await hook(s, text('u1', 'x'), { ts: Date.now() - 10 * 60e3 });
    assert.equal(old.status, 401); assert.match(old.data.error, /hết hạn/);
    // phát lại đúng yêu cầu đã ký: không xử lý lần hai
    const ev = text('u2', '4'), b2 = { app_id: APP, timestamp: String(Date.now()), ...ev }, raw = JSON.stringify(b2), url = `/api/zalobot/webhook?clinic=PKA&mac=${mac(raw, b2.timestamp)}`;
    assert.equal((await s.client().post(url, b2)).status, 200);
    const again = await s.client().post(url, b2);
    assert.equal(again.status, 200); assert.equal(again.data.duplicate, true);
    assert.equal((await mgr.get('/api/zalobot/conversations/u2')).data.messages.filter(m => m.dir === 'in').length, 1);
    // cùng msg_id nhưng chữ ký mới (Zalo gửi lại): bỏ qua
    const dup = text('u2', '4', { message: { text: '4', msg_id: ev.message.msg_id } });
    assert.equal((await hook(s, dup)).data.duplicate, true);
    // chưa cấu hình bí mật: 503
    delete process.env.ZALO_OA_SECRET_PKA;
    assert.equal((await hook(s, text('u1', 'x'))).status, 503);
    process.env.ZALO_OA_SECRET_PKA = SECRET;
    // PKB chưa cấu hình
    assert.equal((await hook(s, text('u1', 'x'), { clinic: 'PKB' })).status, 503);
    // follow -> menu chào
    assert.equal((await hook(s, { event_name: 'follow', follower: { id: 'u9' }, sender: { id: 'u9' } })).status, 200);
    assert.match((await lastOut(mgr, 'u9')).out.text, /Chọn một mục/);
  } finally { await s.stop(); }
});

test('ZL: bật "cho bệnh nhân chọn bác sĩ" thì bot hỏi bác sĩ trước khi chọn ngày; chọn bác sĩ cụ thể thì lịch đúng bác sĩ đó', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly');
  try {
    s.inClinic('PKA', (sv, db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1')"));
    const u = 'u200';
    const ask = (await say(s, mgr, u, '1')).text;
    assert.match(ask, /Chọn bác sĩ/); assert.match(ask, /Bác sĩ bất kỳ/);
    assert.match((await say(s, mgr, u, '2')).text, /Chọn ngày khám/);   // bác sĩ đầu danh sách
    assert.match((await say(s, mgr, u, '1')).text, /Giờ trống/);
    assert.match((await say(s, mgr, u, '1')).text, /với .+\.\nNhập họ và tên/);
  } finally { await s.stop(); }
});

test('ZL: đặt lịch trọn vòng qua chat -> lịch hẹn nguồn zalo, chờ xác nhận; xác minh OTP, xem/hủy lịch, số thứ tự', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly'), tt = await s.staff('PKA', 'tieptan');
  try {
    const u = 'u100';
    // mặc định phòng khám không cho chọn bác sĩ: bỏ câu hỏi bác sĩ, phòng khám tự xếp bác sĩ còn trống
    assert.match((await say(s, mgr, u, '1')).text, /Chọn ngày khám/);
    assert.match((await say(s, mgr, u, '1')).text, /Giờ trống/);
    assert.match((await say(s, mgr, u, '1')).text, /họ và tên/);
    assert.match((await say(s, mgr, u, 'Nguyễn Văn An')).text, /năm sinh/);
    assert.match((await say(s, mgr, u, '1990')).text, /điện thoại/);
    assert.match((await say(s, mgr, u, '12345')).text, /chưa đúng/);   // SĐT sai: hỏi lại
    assert.match((await say(s, mgr, u, '0912345678')).text, /đồng ý/);
    assert.match((await say(s, mgr, u, '1')).text, /kiểm tra lại/);
    const done = await say(s, mgr, u, '1');
    assert.match(done.text, /Đã ghi nhận lịch hẹn/); assert.match(done.text, /chờ phòng khám xác nhận/);
    const ap = await s.inClinic('PKA', (svc) => svc.booking.listByPhone('0912345678'));
    assert.equal(ap.length, 1); assert.equal(ap[0].source, 'zalo'); assert.equal(ap[0].status, 'pending'); assert.equal(ap[0].guest_name, 'Nguyễn Văn An');
    const code = done.payload.appointment; assert.equal(ap[0].code, code);
    // lịch hiện ở trang Lịch hẹn của tiếp tân
    const day = ap[0].start_at.slice(0, 10), list = await tt.get(`/api/reception/appointments?date=${day}`);
    assert.equal(list.status, 200); assert.ok(JSON.stringify(list.data).includes(code));

    // chưa xác minh: xem lịch phải hỏi SĐT, không lộ mã lịch
    assert.match((await say(s, mgr, u, '2')).text, /xác minh/);
    assert.ok(!(await lastOut(mgr, u)).out.text.includes(code));
    assert.match((await say(s, mgr, u, '0912345678')).text, /mã xác minh/);
    const dev = (await lastOut(mgr, u)).out.payload.dev_code; assert.match(dev, /^\d{6}$/);
    assert.ok(!(await lastOut(mgr, u)).out.text.includes(dev), 'mã OTP không nằm trong nội dung tin');
    const wrong = dev === '000000' ? '111111' : '000000';
    assert.ok(!(await say(s, mgr, u, wrong)).text.includes(code));   // sai mã: vẫn không lộ lịch
    const shown = await say(s, mgr, u, dev);
    assert.match(shown.text, /Đã xác minh/); assert.ok(shown.text.includes(code));
    // hủy lịch: chỉ hủy được lịch của SĐT đã xác minh
    assert.match((await say(s, mgr, u, '1')).text, /Bạn muốn hủy/);
    assert.match((await say(s, mgr, u, '1')).text, /Đã hủy lịch hẹn/);
    assert.equal((await s.inClinic('PKA', (svc) => svc.booking.find(code))).status, 'cancelled');

    // số thứ tự (đã xác minh trong 30 phút): bệnh nhân có SĐT + lượt khám hôm nay
    const p = await tt.post('/api/reception/patients', { full_name: 'Trần Thị Bình', dob: '1985-02-03', gender: 'female', phone: '0912345678', consent: true });
    assert.equal(p.status, 200, JSON.stringify(p.data));
    assert.equal((await tt.post('/api/reception/visits', { patient_id: p.data.id })).status, 200);
    const qn = await say(s, mgr, u, '3');
    assert.match(qn.text, /Số thứ tự hôm nay/); assert.match(qn.text, /Số \S+/);
    // người dùng Zalo khác chưa xác minh không xem được số thứ tự
    assert.match((await say(s, mgr, 'u101', '3')).text, /xác minh/);
    // xác minh hết hạn sau verify_ttl_min
    await s.inClinic('PKA', (svc, db) => db.run("UPDATE zb_users SET verified_at = ? WHERE zalo_uid = 'u100'", new Date(Date.now() - 40 * 60e3).toISOString()));
    assert.match((await say(s, mgr, u, '3')).text, /xác minh/);
  } finally { await s.stop(); }
});

test('ZL: quá 30 phút im lặng thì về đầu; giờ làm việc và địa chỉ', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly');
  try {
    assert.match((await say(s, mgr, 'u50', '4')).text, /Giờ làm việc: .*07:30-11:30/s);
    await say(s, mgr, 'u51', '1'); await say(s, mgr, 'u51', '1'); await say(s, mgr, 'u51', '1'); await say(s, mgr, 'u51', '1');   // đang ở bước nhập họ tên
    await s.inClinic('PKA', (svc, db) => { const u = db.get("SELECT state FROM zb_users WHERE zalo_uid = 'u51'"); const st = JSON.parse(u.state); assert.equal(st.step, 'b_name'); st.at = Date.now() - 31 * 60e3; db.run("UPDATE zb_users SET state = ? WHERE zalo_uid = 'u51'", JSON.stringify(st)); });
    assert.match((await say(s, mgr, 'u51', 'Nguyễn Văn B')).text, /chưa hiểu.*Chọn một mục/s);
  } finally { await s.stop(); }
});

test('ZL: gặp nhân viên -> hàng chờ, bot im lặng, nhân viên trả lời/đóng; tin có thông tin sức khỏe bị chặn', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly'), tt = await s.staff('PKA', 'tieptan'), bs = await s.staff('PKA', 'bacsi');
  try {
    const u = 'u300';
    assert.match((await say(s, mgr, u, '5')).text, /chuyển.*nhân viên/s);
    const outs = (await mgr.get(`/api/zalobot/conversations/${u}`)).data.messages.filter(m => m.dir === 'out').length;
    assert.equal((await hook(s, text(u, 'Tôi cần hỏi về giờ khám'))).status, 200);
    const c = (await mgr.get(`/api/zalobot/conversations/${u}`)).data;
    assert.equal(c.messages.filter(m => m.dir === 'out').length, outs, 'bot không trả lời khi nhân viên đang xử lý');
    const lst = (await tt.get('/api/zalobot/conversations?filter=handoff')).data;
    assert.equal(lst.length, 1); assert.equal(lst[0].needs_reply, true);
    // thông tin sức khỏe bị chặn
    for (const bad of ['Kết quả xét nghiệm của bạn bình thường', 'Chẩn đoán của bạn là viêm họng', 'Bạn nhớ uống thuốc đều']) {
      const r = await tt.post(`/api/zalobot/conversations/${u}/reply`, { text: bad }); assert.equal(r.status, 400, bad); assert.match(r.data.error, /sức khỏe/);
    }
    // tên thuốc trong danh mục thuốc của phòng khám cũng bị chặn
    const drug = await s.inClinic('PKA', (svc, db) => db.get('SELECT name FROM drugs LIMIT 1')?.name);
    if (drug) assert.equal((await tt.post(`/api/zalobot/conversations/${u}/reply`, { text: `Mời bạn lấy ${drug} tại quầy` })).status, 400);
    const rep = await tt.post(`/api/zalobot/conversations/${u}/reply`, { text: 'Phòng khám mở cửa 7h30 mỗi sáng, mời bạn ghé.' });
    assert.equal(rep.status, 200);
    assert.equal((await mgr.get(`/api/zalobot/conversations/${u}`)).data.handoff.assigned_name, 'Tiếp tân Mẫu');
    assert.equal((await tt.post(`/api/zalobot/conversations/${u}/close`)).status, 200);
    assert.equal((await tt.get('/api/zalobot/conversations?filter=handoff')).data.length, 0);
    assert.equal((await tt.post(`/api/zalobot/conversations/${u}/close`)).status, 409);
    // bác sĩ không có quyền
    assert.equal((await bs.get('/api/zalobot/conversations')).status, 403);
    assert.equal((await bs.post('/api/zalobot/simulate', { text: 'x' })).status, 403);
    // người dùng gõ 0 khi đang chờ nhân viên: rời hàng chờ
    await say(s, mgr, 'u301', '5');
    assert.match((await say(s, mgr, 'u301', '0')).text, /Chọn một mục/);
    assert.equal((await mgr.get('/api/zalobot/conversations?filter=handoff')).data.length, 0);
  } finally { await s.stop(); }
});

test('ZL: tin ra không chứa chẩn đoán, kết quả, tên thuốc, lý do khám', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly');
  try {
    // dữ liệu sức khỏe có sẵn ở phòng khám: lý do khám + thuốc
    const drugs = await s.inClinic('PKA', (svc, db) => db.all('SELECT name, active_ingredient FROM drugs').flatMap(d => [d.name, d.active_ingredient]).filter(x => x && x.length >= 4));
    const u = 'u400';
    for (const t of ['hi', '1', '1', '1', '1', 'Lê Văn C', '1985', '0987654321', '1', '1', '2', '0987654321', '3', '4', '5', 'Tôi bị đau bụng và đang uống thuốc']) await hook(s, text(u, t));
    const rows = await s.inClinic('PKA', (svc, db, e) => db.all("SELECT text FROM zb_messages WHERE dir = 'out' AND zalo_uid = ?", u).map(m => e.app.ctx.crypto.decrypt(m.text)));
    assert.ok(rows.length >= 8);
    for (const t of rows) {
      const low = t.toLowerCase();
      for (const re of HEALTH_RE) assert.ok(!re.test(low), `tin ra có "${re}": ${t}`);
      for (const d of drugs) assert.ok(!low.includes(String(d).toLowerCase()), `tin ra có thuốc ${d}`);
      assert.ok(!low.includes('đau bụng'));
    }
    // nội dung trong CSDL được mã hóa
    // Kiểm bằng giải mã (không tìm chữ "hi" trong bản mã base64: chuỗi ngẫu nhiên đôi khi có "hi" -> test chập chờn).
    const enc = await s.inClinic('PKA', (svc, db, e) => { const r = db.get("SELECT text FROM zb_messages WHERE zalo_uid = ? AND dir = 'in' ORDER BY id LIMIT 1", u).text; return { raw: r, plain: e.app.ctx.crypto.decrypt(r) }; });
    assert.equal(enc.plain, 'hi');
    assert.ok(enc.raw !== enc.plain && enc.raw.split('.').length === 3, 'lưu bản mã, không lưu chữ rõ');
  } finally { await s.stop(); }
});

test('ZL: giới hạn tần suất theo người dùng Zalo', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly');
  try {
    for (let i = 0; i < 40; i++) assert.equal((await hook(s, text('u500', 'abc'))).status, 200);
    const c = (await mgr.get('/api/zalobot/conversations/u500')).data;
    const outs = c.messages.filter(m => m.dir === 'out');
    assert.ok(outs.length <= 31, 'số tin ra bị chặn lại: ' + outs.length);
    assert.equal(outs.filter(m => /quá nhanh/.test(m.text)).length, 1, 'báo một lần');
    // người dùng khác không bị ảnh hưởng
    assert.equal((await say(s, mgr, 'u501', '4')).text.startsWith('Giờ làm việc'), true);
  } finally { await s.stop(); }
});

test('ZL: nhân viên thử chatbot, cài đặt, mẫu tin; tắt bot; bí mật không lộ', async () => {
  const s = await startPA(); const mgr = await s.staff('PKA', 'quanly'), tt = await s.staff('PKA', 'tieptan');
  try {
    // Thử chatbot dùng đúng máy trạng thái; tiếp tân được dùng
    let r = await tt.post('/api/zalobot/simulate', { text: 'xin chào' });
    assert.equal(r.status, 200); assert.match(r.data.messages.at(-1).text, /Chọn một mục/); assert.match(r.data.uid, /^sim-/);
    r = await tt.post('/api/zalobot/simulate', { text: '2' }); assert.match(r.data.messages.at(-1).text, /xác minh/);
    r = await tt.post('/api/zalobot/simulate', { text: '0933333333' }); assert.match(r.data.dev_code, /^\d{6}$/);
    assert.equal((await tt.post('/api/zalobot/simulate', { text: '' })).status, 400);
    assert.equal((await tt.post('/api/zalobot/simulate', { reset: true })).status, 200);
    assert.equal((await tt.get('/api/zalobot/conversations')).data.length, 0);
    // cài đặt: chỉ quản lý sửa; bí mật không trả về
    const g = await tt.get('/api/zalobot/settings'); assert.equal(g.status, 200);
    assert.equal(g.data.secret_configured, true); assert.ok(!JSON.stringify(g.data).includes(SECRET));
    assert.equal((await tt.put('/api/zalobot/settings', { oa_name: 'X' })).status, 403);
    assert.equal((await mgr.put('/api/zalobot/settings', { mode: 'live' })).status, 409, 'live cần token trong biến môi trường');
    assert.equal((await mgr.put('/api/zalobot/settings', { greeting: 'Thuốc giảm giá hôm nay' })).status, 400);
    assert.equal((await mgr.put('/api/zalobot/settings', { oa_name: 'PK A', oa_id: '999' })).status, 200);
    // mẫu tin
    const tp = (await tt.get('/api/zalobot/templates')).data;
    assert.ok(tp.some(x => x.key === 'result_ready' && x.kind === 'care')); assert.ok(tp.some(x => x.kind === 'marketing'));
    assert.match(tp.find(x => x.key === 'result_ready').body, /mở app/i);
    assert.equal((await mgr.put('/api/zalobot/templates', { key: 'result_ready', body: 'Kết quả xét nghiệm của bạn: {{kq}}' })).status, 400);
    assert.equal((await mgr.put('/api/zalobot/templates', { key: 'khao_sat_2', label: 'Khảo sát 2', kind: 'care', body: '[QC] Ưu đãi lớn' })).status, 400, 'tin chăm sóc không mang nhãn quảng cáo');
    assert.equal((await mgr.put('/api/zalobot/templates', { key: 'qc_moi', label: 'QC mới', kind: 'marketing', body: 'Giảm giá lớn' })).status, 400, 'quảng cáo cần nhãn và hướng dẫn từ chối');
    assert.equal((await mgr.put('/api/zalobot/templates', { key: 'qc_moi', label: 'QC mới', kind: 'marketing', body: '[QC] Khuyến mãi dịch vụ mới. Soạn TỪ CHỐI để ngừng nhận tin.' })).status, 200);
    assert.equal((await mgr.put('/api/zalobot/templates', { key: 'appt_reminder', template_id: 'ZBS123', approved: true })).status, 200);
    assert.equal((await tt.put('/api/zalobot/templates', { key: 'appt_reminder', template_id: 'x' })).status, 403);
    const t = await tt.post('/api/zalobot/templates/appt_reminder/test', {});
    assert.equal(t.status, 200); assert.match(t.data.text, /PK A/); assert.ok(!/\{\{/.test(t.data.text)); assert.match(t.data.uid, /^sim-/);
    assert.equal((await tt.post('/api/zalobot/templates/khong_co/test', {})).status, 404);
    // tắt bot: webhook ký đúng nhưng bỏ qua, không lưu tin
    assert.equal((await mgr.put('/api/zalobot/settings', { enabled: false })).status, 200);
    const off = await hook(s, text('u600', 'menu')); assert.equal(off.status, 200); assert.equal(off.data.ignored, 'disabled');
    assert.equal((await mgr.get('/api/zalobot/conversations/u600')).status, 404);
    assert.equal((await mgr.put('/api/zalobot/settings', { enabled: true })).status, 200);
    assert.equal((await hook(s, text('u600', 'menu'))).data.ok, true);
  } finally { await s.stop(); }
});

test('ZL: gói không có patient_app thì webhook và route nhân viên bị từ chối', async () => {
  const s = await startPA({ plan: 'basic' });
  try {
    const mgr = await s.staff('PKA', 'quanly');
    assert.equal((await hook(s, text('u700', 'menu'))).status, 402);
    assert.equal((await mgr.get('/api/zalobot/settings')).status, 402);
    assert.equal((await mgr.post('/api/zalobot/simulate', { text: 'hi' })).status, 402);
    const me = (await mgr.get('/api/me')).data;
    assert.ok(!JSON.stringify(me.menu ?? me).includes('zalo_bot'), 'menu không có trang Zalo');
  } finally { await s.stop(); }
});
