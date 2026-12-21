// Nhóm LK (Đợt 3): liên kết hồ sơ phòng khám với tài khoản app bệnh nhân. Ba cách (A tự nhận bằng mã + OTP + ngày sinh,
// B nhân viên đồng bộ bằng "Mã của tôi"/SĐT, C từ lịch đặt trên app), các ca sai, cô lập phòng khám, quyền vai trò,
// phạm vi khu vực, hủy liên kết, xuất/xóa dữ liệu tài khoản, khối QR trên đơn thuốc.
const test = require('node:test');
const assert = require('node:assert');
const { startPA } = require('./pa_helper');

let seq = 0;
// Tạo hồ sơ bệnh nhân qua API tiếp đón (đúng đường nhân viên dùng). extra.phone = null: không có SĐT.
async function mkPatient(c, name, extra = {}) {
  seq++;
  const body = { full_name: name, dob: '1990-05-01', gender: 'female', phone: '09' + String(20000000 + seq), consent: true, ...extra };
  if (body.phone === null) delete body.phone;
  const r = await c.post('/api/reception/patients', body);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.created, true, JSON.stringify(r.data));
  return { id: r.data.id, code: r.data.code, phone: body.phone, dob: body.dob, name };
}
// Hồ sơ không có SĐT: tạo thẳng vào CSDL (API tiếp đón bắt buộc SĐT với người lớn).
const mkNoPhone = (s, code, name) => { const id = s.inClinic(code, (x, db) => db.run("INSERT INTO patients(code, branch_id, full_name, dob, gender) VALUES (?,1,?,'1990-05-01','female')", 'NP' + (++seq), name).id); return { id, code: 'NP' + seq, phone: null, dob: '1990-05-01', name }; };
const PERSON = (name, dob = '1990-05-01') => ({ full_name: name, dob, gender: 'female' });
const linksOf = (s, tenant, pid) => s.p.pdb.all("SELECT * FROM pa_links WHERE tenant_code = ? AND patient_id = ? ORDER BY id", tenant, pid);
const svc = (s, code, fn) => s.inClinic(code, (services, db, e) => fn(e.app.ctx.platform.services.patients.links, services, db, e));
const wrongOf = (code) => (code === '000000' ? '111111' : '000000');

test('LK cách A: bệnh nhân tự nhận hồ sơ bằng mã in + OTP gửi tới SĐT phòng khám + ngày sinh', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    const bn1 = await mkPatient(tt, 'Nguyễn Văn An', { phone: '0912345601' });
    let st = (await tt.get(`/api/pa-link/patients/${bn1.id}`)).data;
    assert.equal(st.platform, true); assert.equal(st.linked, false); assert.equal(st.has_phone, true);

    // phiếu nhận hồ sơ: mã, QR, mã in lại giống nhau; chỉ lưu băm
    const slip = await tt.post(`/api/pa-link/patients/${bn1.id}/claim-slip`);
    assert.equal(slip.status, 200, JSON.stringify(slip.data));
    const code = slip.data.code;
    assert.match(code, /^PKA-[A-HJ-NP-Z2-9]{12}$/);
    assert.match(slip.data.qr_url, /\/app#link_claim\?c=PKA-/);
    assert.ok(slip.data.qr_svg.startsWith('<svg'));
    assert.equal(slip.data.patient.code, bn1.code);
    assert.equal((await tt.post(`/api/pa-link/patients/${bn1.id}/claim-slip`)).data.code, code, 'in lại cùng mã');
    const raw = s.inClinic('PKA', (x, db) => db.get('SELECT * FROM pa_claim_tokens WHERE patient_id = ?', bn1.id));
    assert.ok(!raw.token_hash.includes(code.slice(4)), 'chỉ lưu băm');
    assert.equal(raw.via, 'slip'); assert.ok(raw.expires_at > new Date().toISOString());

    const bn = await s.patient('0988000001', PERSON('Nguyễn Văn An'));
    // sai định dạng, mã lạ, mã của phòng khám khác (cô lập), phiên không tồn tại
    assert.equal((await bn.post('/api/patient/links/claim/start', { code: 'abc' })).status, 400);
    assert.equal((await bn.post('/api/patient/links/claim/start', { code: 'PKA-ABCDEFGHJKLM' })).status, 404);
    assert.equal((await bn.post('/api/patient/links/claim/start', { code: 'PKB-' + code.slice(4) })).status, 404, 'mã PKA dùng ở PKB');
    assert.equal((await bn.post('/api/patient/links/claim/finish', { claim_id: 999, dob: '1990-05-01' })).status, 404);

    const start = await bn.post('/api/patient/links/claim/start', { code: code.toLowerCase().replace('-', ' ') });
    assert.equal(start.status, 200, JSON.stringify(start.data));
    assert.equal(start.data.need_otp, true); assert.match(start.data.dev_code, /^\d{6}$/);
    assert.equal(start.data.phone_masked, '091****601'); assert.equal(start.data.patient_hint, 'Ng*** V** A*');
    assert.equal(start.data.clinic.code, 'PKA');
    assert.equal(start.data.patient_id, undefined);
    const claim = start.data.claim_id, otp = start.data.dev_code;

    // sai ngày sinh: thông báo chung, không đốt OTP
    const badDob = await bn.post('/api/patient/links/claim/finish', { claim_id: claim, dob: '1990-05-02', otp });
    assert.equal(badDob.status, 400); assert.equal(badDob.data.tries_left, 4);
    // đúng ngày sinh, sai OTP: CÙNG thông báo dạng, lượt giảm tiếp
    const badOtp = await bn.post('/api/patient/links/claim/finish', { claim_id: claim, dob: '1990-05-01', otp: wrongOf(otp) });
    assert.equal(badOtp.status, 400); assert.equal(badOtp.data.tries_left, 3);
    assert.equal(badOtp.data.error.replace(/\d/g, '#'), badDob.data.error.replace(/\d/g, '#'), 'không lộ cái nào sai');
    assert.equal(linksOf(s, 'PKA', bn1.id).length, 0);
    // người khác không dùng được phiên của tôi
    const other = await s.patient('0988000002', PERSON('Người Khác'));
    assert.equal((await other.post('/api/patient/links/claim/finish', { claim_id: claim, dob: '1990-05-01', otp })).status, 404);

    const ok = await bn.post('/api/patient/links/claim/finish', { claim_id: claim, dob: '01/05/1990', otp });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal(ok.data.level, 'M0');
    const lk = linksOf(s, 'PKA', bn1.id);
    assert.equal(lk.length, 1); assert.equal(lk[0].method, 'claim'); assert.equal(lk[0].level, 'M0'); assert.equal(lk[0].status, 'active');
    const me = await bn.me();
    assert.equal(me.links.length, 1); assert.equal(me.links[0].patient_id, bn1.id);
    const lst = (await bn.get('/api/patient/links')).data;
    assert.equal(lst[0].tenant_name, 'Phòng khám PKA'); assert.equal(lst[0].method_label, 'Tự nhận bằng mã'); assert.equal(lst[0].level_label, 'Đã xác minh SĐT');
    // nhật ký
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'link_create' AND tenant_code = 'PKA'"));
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'link_claim_fail'"));
    assert.ok(s.inClinic('PKA', (x, db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'patient_app_link' AND entity_id = ?", String(bn1.id))));
    assert.ok((await bn.get('/api/patient/notifications')).data.items.some((n) => n.kind === 'link' && /PKA/.test(n.title)));
    // mã đã dùng, hồ sơ đã liên kết
    assert.equal((await other.post('/api/patient/links/claim/start', { code })).status, 410);
    st = (await tt.get(`/api/pa-link/patients/${bn1.id}`)).data;
    assert.equal(st.linked, true); assert.equal(st.level, 'M0');
    assert.equal((await tt.post(`/api/pa-link/patients/${bn1.id}/claim-slip`)).status, 409);
  } finally { await s.stop(); }
});

test('LK cách A: trùng SĐT tài khoản thì không cần OTP; chỉ có năm sinh thì khớp năm; hồ sơ không có SĐT', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    const a = await mkPatient(tt, 'Trần Thị Bình', { phone: '0912345611' });
    const b = await mkPatient(tt, 'Lê Văn Năm', { phone: '0912345612', dob: '1985' });
    const c = mkNoPhone(s, 'PKA', 'Không Có Số');
    const bn = await s.patient('0912345611', PERSON('Trần Thị Bình'));
    const code = (await tt.post(`/api/pa-link/patients/${a.id}/claim-slip`)).data.code;
    const st = (await bn.post('/api/patient/links/claim/start', { code })).data;
    assert.equal(st.need_otp, false); assert.equal(st.dev_code, undefined);
    assert.equal((await bn.post('/api/patient/links/claim/finish', { claim_id: st.claim_id, dob: '1991-05-01' })).status, 400);
    assert.equal((await bn.post('/api/patient/links/claim/finish', { claim_id: st.claim_id, dob: '1990-05-01' })).status, 200);
    // hồ sơ chỉ có năm sinh
    const bn2 = await s.patient('0988000011', PERSON('Lê Văn Năm', '1985-03-03'));
    const code2 = (await tt.post(`/api/pa-link/patients/${b.id}/claim-slip`)).data.code;
    const st2 = (await bn2.post('/api/patient/links/claim/start', { code: code2 })).data;
    assert.equal((await bn2.post('/api/patient/links/claim/finish', { claim_id: st2.claim_id, dob: '1986', otp: st2.dev_code })).status, 400);
    assert.equal((await bn2.post('/api/patient/links/claim/finish', { claim_id: st2.claim_id, dob: '1985', otp: st2.dev_code })).status, 200);
    // hồ sơ không có SĐT: không in phiếu được; không có mã để nhận
    const r = await tt.post(`/api/pa-link/patients/${c.id}/claim-slip`);
    assert.equal(r.status, 422); assert.match(r.data.error, /số điện thoại/);
    // một hồ sơ người chỉ liên kết một hồ sơ ở một phòng khám
    const d = await mkPatient(tt, 'Trần Thị Bình Hai', { phone: '0912345611', dob: '1990-05-01', confirm_new: true });
    const code3 = (await tt.post(`/api/pa-link/patients/${d.id}/claim-slip`)).data.code;
    assert.equal((await bn.post('/api/patient/links/claim/start', { code: code3 })).status, 409);
  } finally { await s.stop(); }
});

test('LK cách A: nhập sai 5 lần thì hủy mã; mã hết hạn; OTP hết hạn; hồ sơ đã liên kết người khác', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    const a = await mkPatient(tt, 'Phạm Văn Cường', { phone: '0912345621' });
    const code = (await tt.post(`/api/pa-link/patients/${a.id}/claim-slip`)).data.code;
    const bn = await s.patient('0988000021', PERSON('Phạm Văn Cường'));
    const st = (await bn.post('/api/patient/links/claim/start', { code })).data;
    let last;
    for (let i = 1; i <= 5; i++) {
      last = await bn.post('/api/patient/links/claim/finish', { claim_id: st.claim_id, dob: '1991-01-0' + i, otp: st.dev_code });
      assert.equal(last.status, i < 5 ? 400 : 429, `lần ${i}: ` + JSON.stringify(last.data));
    }
    assert.equal(last.data.locked, true);
    // dù lần sau nhập đúng, mã đã hủy
    assert.equal((await bn.post('/api/patient/links/claim/finish', { claim_id: st.claim_id, dob: '1990-05-01', otp: st.dev_code })).status, 429);
    assert.equal((await bn.post('/api/patient/links/claim/start', { code })).status, 410);
    assert.ok(s.inClinic('PKA', (x, db) => db.get('SELECT cancelled_at FROM pa_claim_tokens WHERE patient_id = ?', a.id)).cancelled_at);
    assert.equal(linksOf(s, 'PKA', a.id).length, 0);
    assert.ok(s.inClinic('PKA', (x, db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'patient_app_claim_fail'")));
    // in mã mới (hủy mã cũ) thì nhận được
    const code2 = (await tt.post(`/api/pa-link/patients/${a.id}/claim-slip`)).data.code;
    assert.notEqual(code2, code);

    // mã hết hạn
    const b = await mkPatient(tt, 'Hoàng Thị Dung', { phone: '0912345622' });
    const cb = (await tt.post(`/api/pa-link/patients/${b.id}/claim-slip`)).data.code;
    s.inClinic('PKA', (x, db) => db.run("UPDATE pa_claim_tokens SET expires_at = '2020-01-01T00:00:00.000Z' WHERE patient_id = ?", b.id));
    const ex = await bn.post('/api/patient/links/claim/start', { code: cb });
    assert.equal(ex.status, 410); assert.match(ex.data.error, /hết hạn/);

    // OTP hết hạn: chưa đưa ra ngày sinh đúng/sai
    const c = await mkPatient(tt, 'Vũ Văn Em', { phone: '0912345623' });
    const cc = (await tt.post(`/api/pa-link/patients/${c.id}/claim-slip`)).data.code;
    const st3 = (await bn.post('/api/patient/links/claim/start', { code: cc })).data;
    s.p.pdb.run("UPDATE pa_otps SET expires_at = '2020-01-01T00:00:00.000Z' WHERE purpose = 'claim'");
    const e1 = await bn.post('/api/patient/links/claim/finish', { claim_id: st3.claim_id, dob: '1990-05-01', otp: st3.dev_code });
    const e2 = await bn.post('/api/patient/links/claim/finish', { claim_id: st3.claim_id, dob: '1900-01-01', otp: st3.dev_code });
    assert.equal(e1.status, 400); assert.equal(e1.data.expired, true); assert.equal(e2.data.error, e1.data.error, 'không lộ ngày sinh');
    // gửi lại mã (chờ 60 giây giữa hai lần gửi: xóa mốc để thử)
    s.p.pdb.run("UPDATE pa_otps SET created_at = '2020-01-01T00:00:00.000Z' WHERE purpose = 'claim'");
    const rs = await bn.post('/api/patient/links/claim/resend', { claim_id: st3.claim_id });
    assert.equal(rs.status, 200, JSON.stringify(rs.data));
    assert.equal((await bn.post('/api/patient/links/claim/finish', { claim_id: st3.claim_id, dob: '1990-05-01', otp: rs.data.dev_code })).status, 200);

    // hồ sơ đã liên kết với tài khoản khác (liên kết đã có sẵn): 409, báo liên hệ phòng khám
    const d = await mkPatient(tt, 'Đặng Văn Giang', { phone: '0912345624' });
    const cd = (await tt.post(`/api/pa-link/patients/${d.id}/claim-slip`)).data.code;
    const mine = (await bn.me()).self_profile_id, other = await s.patient('0988000022', PERSON('Người Khác Hai'));
    s.p.pdb.run("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?,'staff','M1')", (await other.me()).self_profile_id, 'PKA', d.id, d.code);
    const dup = await bn.post('/api/patient/links/claim/start', { code: cd });
    assert.equal(dup.status, 409); assert.match(dup.data.error, /liên hệ phòng khám/i);
    assert.ok(mine);
  } finally { await s.stop(); }
});

test('LK cách B: "Mã của tôi" -> tiếp tân gửi yêu cầu -> bệnh nhân đồng ý (M1 nếu đã đối chiếu giấy tờ)', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    const p1 = await mkPatient(tt, 'Ngô Thị Hoa', { phone: '0912345631' });
    const bn = await s.patient('0933000001', PERSON('Ngô Thị Hoa'));
    const my = await bn.get('/api/patient/link-codes/my');
    assert.equal(my.status, 200); assert.match(my.data.code, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(my.data.qr_text, 'PALINK:' + my.data.code); assert.ok(my.data.qr_svg.startsWith('<svg'));
    assert.ok(my.data.expires_in > 500 && my.data.expires_in <= 600);
    assert.equal((await bn.get('/api/patient/link-codes/my')).data.code, my.data.code, 'cùng mã trong hạn');
    assert.ok(!JSON.stringify(s.p.pdb.all('SELECT * FROM pa_link_codes')).includes(my.data.code), 'mã không lưu dạng rõ');
    assert.equal((await bn.get('/api/patient/link-codes/my?profile_id=99999')).status, 404);

    // SĐT không trùng hồ sơ; thiếu cả mã lẫn SĐT khi hồ sơ không có SĐT
    assert.equal((await tt.post(`/api/pa-link/patients/${p1.id}/request`, { phone: '0999999999' })).status, 422);
    const req = await tt.post(`/api/pa-link/patients/${p1.id}/request`, { code: 'palink:' + my.data.code.toLowerCase(), id_checked: true });
    assert.equal(req.status, 200, JSON.stringify(req.data));
    assert.equal(req.data.status, 'pending'); assert.equal(req.data.profile_hint, 'N** T** H** · 1990'); assert.equal(req.data.dob_mismatch, false);
    assert.equal((await tt.post(`/api/pa-link/patients/${p1.id}/request`, { code: my.data.code })).status, 404, 'mã dùng một lần');

    // bệnh nhân thấy yêu cầu, số chờ trong /me, thông báo
    const lr = (await bn.get('/api/patient/link-requests')).data;
    assert.equal(lr.length, 1); assert.equal(lr[0].tenant_name, 'Phòng khám PKA'); assert.equal(lr[0].id_checked, true); assert.equal(lr[0].patient_hint, 'N** T** H** · 1990');
    assert.ok(!/patient_name|patient_dob|patient_id/.test(JSON.stringify(lr)), 'yêu cầu chỉ trả tên che bớt, không trả id hồ sơ phòng khám');
    assert.equal((await bn.me()).pending_link_requests, 1);
    assert.ok((await bn.get('/api/patient/notifications')).data.items.some((n) => n.kind === 'link_request'));
    // người khác không duyệt được
    const other = await s.patient('0933000002', PERSON('Người Khác'));
    assert.equal((await other.post(`/api/patient/link-requests/${lr[0].id}/approve`, {})).status, 404);
    // trạng thái ở phía nhân viên: đang chờ
    assert.equal((await tt.get(`/api/pa-link/patients/${p1.id}`)).data.pending.length, 1);

    const ap = await bn.post(`/api/patient/link-requests/${lr[0].id}/approve`, {});
    assert.equal(ap.status, 200, JSON.stringify(ap.data)); assert.equal(ap.data.level, 'M1');
    const lk = linksOf(s, 'PKA', p1.id);
    assert.equal(lk.length, 1); assert.equal(lk[0].method, 'staff'); assert.equal(lk[0].level, 'M1'); assert.equal(lk[0].linked_by_name, 'Tiếp tân Mẫu');
    assert.equal((await bn.post(`/api/patient/link-requests/${lr[0].id}/approve`, {})).status, 410, 'đã xử lý');
    const st = (await tt.get(`/api/pa-link/patients/${p1.id}`)).data;
    assert.equal(st.linked, true); assert.equal(st.level, 'M1'); assert.equal(st.pending.length, 0); assert.match(st.links[0].profile_hint, /· 1990$/);
    assert.equal((await bn.me()).pending_link_requests, 0);
    assert.ok(s.inClinic('PKA', (x, db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'patient_app_link' AND entity_id = ?", String(p1.id))));
    assert.ok(s.inClinic('PKA', (x, db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'pa_link_request' AND entity_id = ?", String(p1.id))));

    // chưa đối chiếu giấy tờ -> M0; từ chối -> không liên kết
    const p2 = await mkPatient(tt, 'Ngô Thị Hoa Hai', { phone: '0912345632' }), p3 = await mkPatient(tt, 'Ngô Thị Ba', { phone: '0912345633' });
    const kid = await bn.post('/api/patient/profiles', { relation: 'child', full_name: 'Ngô Bé Con', dob: '1990-05-01', gender: 'male', confirm_guardian: true });
    const c2 = (await bn.get(`/api/patient/link-codes/my?profile_id=${kid.data.id}`)).data.code;
    assert.equal((await tt.post(`/api/pa-link/patients/${p2.id}/request`, { code: c2 })).status, 200);
    const r2 = (await bn.get('/api/patient/link-requests')).data[0];
    assert.equal((await bn.post(`/api/patient/link-requests/${r2.id}/approve`, {})).data.level, 'M0');
    assert.equal(linksOf(s, 'PKA', p2.id)[0].profile_id, kid.data.id);
    assert.equal((await bn.get(`/api/patient/links?profile_id=${kid.data.id}`)).data.length, 1);
    const c3 = (await bn.get(`/api/patient/link-codes/my?profile_id=${(await bn.me()).self_profile_id}`)).data.code;
    // hồ sơ app đã có liên kết ở PKA -> không gửi thêm hồ sơ khác
    assert.equal((await tt.post(`/api/pa-link/patients/${p3.id}/request`, { code: c3 })).status, 409);

    // từ chối
    const bn3 = await s.patient('0933000003', PERSON('Cao Văn Dũng'));
    const p4 = await mkPatient(tt, 'Cao Văn Dũng', { phone: '0912345634' });
    const c4 = (await bn3.get('/api/patient/link-codes/my')).data.code;
    await tt.post(`/api/pa-link/patients/${p4.id}/request`, { code: c4, id_checked: false });
    const r4 = (await bn3.get('/api/patient/link-requests')).data[0];
    assert.equal((await bn3.post(`/api/patient/link-requests/${r4.id}/reject`, {})).status, 200);
    assert.equal(linksOf(s, 'PKA', p4.id).length, 0);
    assert.equal((await bn3.get('/api/patient/link-requests')).data.length, 0);
    assert.equal((await tt.get('/api/pa-link/requests?patient_id=' + p4.id)).data[0].status, 'rejected');
  } finally { await s.stop(); }
});

test('LK cách B: lệch ngày sinh phải xác nhận; yêu cầu theo SĐT; không có tài khoản; hết hạn; nhân viên hủy yêu cầu; chống dò mã', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    // hồ sơ phòng khám sai ngày sinh so với hồ sơ app
    const p1 = await mkPatient(tt, 'Đinh Văn Hùng', { phone: '0912345641', dob: '1980-01-01' });
    const bn = await s.patient('0933000011', PERSON('Đinh Văn Hùng', '1990-05-01'));
    const code = (await bn.get('/api/patient/link-codes/my')).data.code;
    const rq = await tt.post(`/api/pa-link/patients/${p1.id}/request`, { code, id_checked: true });
    assert.equal(rq.data.dob_mismatch, true);
    const item = (await bn.get('/api/patient/link-requests')).data[0];
    const self = (await bn.me()).self_profile_id;
    assert.equal(item.dob_mismatch[self], true);
    const no = await bn.post(`/api/patient/link-requests/${item.id}/approve`, {});
    assert.equal(no.status, 409); assert.equal(no.data.need_confirm_mismatch, true);
    assert.equal(linksOf(s, 'PKA', p1.id).length, 0);
    assert.equal((await bn.post(`/api/patient/link-requests/${item.id}/approve`, { confirm_mismatch: true })).status, 200);

    // theo SĐT (hồ sơ có SĐT trùng tài khoản app): bệnh nhân chọn hồ sơ
    const p2 = await mkPatient(tt, 'Bùi Thị Lan', { phone: '0933000012' });
    const bn2 = await s.patient('0933000012', PERSON('Bùi Thị Lan'));
    const ph = await tt.post(`/api/pa-link/patients/${p2.id}/request`, { id_checked: false });
    assert.equal(ph.status, 200, JSON.stringify(ph.data)); assert.equal(ph.data.status, 'pending');
    const it = (await bn2.get('/api/patient/link-requests')).data[0];
    assert.equal(it.kind, 'phone'); assert.equal(it.profile_id, null);
    assert.equal((await bn2.post(`/api/patient/link-requests/${it.id}/approve`, {})).status, 400, 'phải chọn hồ sơ');
    const kid = (await bn2.post('/api/patient/profiles', { relation: 'child', full_name: 'Bé Lan', dob: '2019-01-01', gender: 'male', confirm_guardian: true })).data;
    assert.equal((await bn2.post(`/api/patient/link-requests/${it.id}/approve`, { profile_id: 424242 })).status, 404, 'không chọn được hồ sơ của người khác');
    const ap = await bn2.post(`/api/patient/link-requests/${it.id}/approve`, { profile_id: (await bn2.me()).self_profile_id });
    assert.equal(ap.status, 200); assert.equal(ap.data.level, 'M0');
    assert.ok(kid.id);

    // không có tài khoản app theo SĐT
    const p3 = await mkPatient(tt, 'Chưa Có App', { phone: '0912345643' });
    const na = await tt.post(`/api/pa-link/patients/${p3.id}/request`, {});
    assert.equal(na.status, 200); assert.equal(na.data.status, 'no_account');
    // thiếu cả mã và SĐT
    const p5 = mkNoPhone(s, 'PKA', 'Không SĐT');
    assert.equal((await tt.post(`/api/pa-link/patients/${p5.id}/request`, {})).status, 400);

    // hết hạn
    const bn4 = await s.patient('0933000014', PERSON('Mai Văn Khánh'));
    const p4 = await mkPatient(tt, 'Mai Văn Khánh', { phone: '0912345644' });
    await tt.post(`/api/pa-link/patients/${p4.id}/request`, { code: (await bn4.get('/api/patient/link-codes/my')).data.code });
    const r4 = (await bn4.get('/api/patient/link-requests')).data[0];
    s.p.pdb.run("UPDATE pa_link_requests SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", r4.id);
    assert.equal((await bn4.post(`/api/patient/link-requests/${r4.id}/approve`, {})).status, 410);
    assert.equal((await bn4.get('/api/patient/link-requests')).data.length, 0);
    // "Mã của tôi" hết hạn
    const bn5 = await s.patient('0933000015', PERSON('Lý Thị Mai'));
    const p6 = await mkPatient(tt, 'Lý Thị Mai', { phone: '0912345646' });
    const c5 = (await bn5.get('/api/patient/link-codes/my')).data.code;
    s.p.pdb.run("UPDATE pa_link_codes SET expires_at = '2020-01-01T00:00:00.000Z'");
    assert.equal((await tt.post(`/api/pa-link/patients/${p6.id}/request`, { code: c5 })).status, 404);
    // nhân viên hủy yêu cầu đang chờ
    const c6 = (await bn5.get('/api/patient/link-codes/my')).data.code;
    assert.notEqual(c6, c5, 'mã mới sau khi hết hạn');
    await tt.post(`/api/pa-link/patients/${p6.id}/request`, { code: c6 });
    const pend = (await tt.get('/api/pa-link/requests?patient_id=' + p6.id)).data.find((x) => x.status === 'pending');
    assert.ok(pend);
    assert.equal((await tt.post(`/api/pa-link/requests/${pend.id}/cancel`, {})).status, 200);
    assert.equal((await bn5.get('/api/patient/link-requests')).data.length, 0);
    const ov = (await tt.get('/api/pa-link/overview')).data;
    assert.ok(ov.requests.length >= 4 && ov.links.length >= 2); assert.ok(ov.links[0].patient_name && ov.links[0].patient_code);

    // chống dò mã: 10 lần sai liên tiếp trong 10 phút thì khóa tiếp tân thử thêm
    let n404 = 0, got429 = false;
    for (let i = 0; i < 14 && !got429; i++) {
      const st = (await tt.post(`/api/pa-link/patients/${p6.id}/request`, { code: 'AAAA2' + (i % 10) })).status;
      if (st === 429) got429 = true; else { assert.equal(st, 404); n404++; }
    }
    assert.ok(got429 && n404 <= 10, `khóa sau ${n404} lần sai`);
  } finally { await s.stop(); }
});

test('LK cách C: links.fromBooking (M0/M1, lệch ngày sinh, hồ sơ đã liên kết, hồ sơ không phải của tài khoản)', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    const p1 = await mkPatient(tt, 'Hà Văn Long', { phone: '0912345651', dob: '1992-02-02' });
    const p2 = await mkPatient(tt, 'Hà Văn Long Hai', { phone: '0912345652', dob: '1992-02-02' });
    const bn = await s.patient('0944000001', PERSON('Hà Văn Long', '1992-02-02'));
    const bo = await s.patient('0944000002', PERSON('Người Khác', '1992-02-02'));
    const me = await bn.me(), mo = await bo.me();
    const staff = { id: 7, name: 'Tiếp tân Mẫu' };
    const call = (a) => svc(s, 'PKA', (l) => l.fromBooking({ tenantCode: 'PKA', staff, appointmentCode: 'L-1', ...a }));
    const pat = (p) => ({ id: p.id, code: p.code, full_name: p.name, dob: p.dob });

    assert.deepEqual(await call({ accountId: me.account.id, profileId: mo.self_profile_id, patient: pat(p1) }), { linked: false, reason: 'profile_missing' });
    assert.deepEqual(await call({ accountId: me.account.id, profileId: 99999, patient: pat(p1) }), { linked: false, reason: 'profile_missing' });
    assert.deepEqual(await call({ accountId: me.account.id, profileId: me.self_profile_id, patient: { ...pat(p1), dob: '1980-01-01' } }), { linked: false, reason: 'dob_mismatch' });
    assert.equal(linksOf(s, 'PKA', p1.id).length, 0);
    const ok = await call({ accountId: me.account.id, profileId: me.self_profile_id, patient: pat(p1), idChecked: false });
    assert.equal(ok.linked, true); assert.equal(ok.level, 'M0');
    assert.equal(linksOf(s, 'PKA', p1.id)[0].method, 'booking');
    // gọi lại: giữ nguyên, không tạo trùng
    const again = await call({ accountId: me.account.id, profileId: me.self_profile_id, patient: pat(p1) });
    assert.equal(again.linked, true); assert.equal(again.link_id, ok.link_id); assert.equal(linksOf(s, 'PKA', p1.id).length, 1);
    // hồ sơ khác của cùng tài khoản đã có liên kết ở phòng khám này
    assert.deepEqual(await call({ accountId: me.account.id, profileId: me.self_profile_id, patient: pat(p2) }), { linked: false, reason: 'already_linked' });
    // hồ sơ phòng khám đã liên kết người khác
    assert.deepEqual(await call({ accountId: mo.account.id, profileId: mo.self_profile_id, patient: pat(p1) }), { linked: false, reason: 'already_linked' });
    // đã đối chiếu giấy tờ khi check-in -> M1
    const m1 = await call({ accountId: mo.account.id, profileId: mo.self_profile_id, patient: pat(p2), idChecked: true });
    assert.equal(m1.level, 'M1');
    assert.ok((await bn.get('/api/patient/notifications')).data.items.some((n) => n.kind === 'link'));
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'link_booking_refused'"));
    // trạng thái
    const sf = await svc(s, 'PKA', (l) => l.statusFor({ tenantCode: 'PKA', patientId: p2.id }));
    assert.equal(sf.platform, true); assert.equal(sf.linked, true); assert.equal(sf.links[0].level, 'M1');
  } finally { await s.stop(); }
});

test('LK: cô lập phòng khám, quyền vai trò, phạm vi khu vực', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan'), ttB = await s.staff('PKB', 'tieptan');
    const a = await mkPatient(tt, 'Phan Văn Quang', { phone: '0912345661' });
    const b = await mkPatient(ttB, 'Phan Văn Quang', { phone: '0912345661' });
    assert.equal(a.id, b.id, 'cùng id ở hai phòng khám (kiểm thử cô lập)');
    const bn = await s.patient('0955000001', PERSON('Phan Văn Quang'));
    const code = (await tt.post(`/api/pa-link/patients/${a.id}/claim-slip`)).data.code;
    const st = (await bn.post('/api/patient/links/claim/start', { code })).data;
    assert.equal((await bn.post('/api/patient/links/claim/finish', { claim_id: st.claim_id, dob: '1990-05-01', otp: st.dev_code })).status, 200);
    // PKB không thấy liên kết của PKA
    assert.equal((await ttB.get(`/api/pa-link/patients/${b.id}`)).data.linked, false);
    assert.equal((await ttB.get('/api/pa-link/overview')).data.links.length, 0);
    assert.equal((await ttB.post(`/api/pa-link/patients/${b.id}/claim-slip`)).status, 200, 'PKB vẫn in được phiếu cho hồ sơ của mình');
    // PKB không hủy được liên kết của PKA
    const qlB = await s.staff('PKB', 'quanly');
    assert.equal((await qlB.post(`/api/pa-link/patients/${b.id}/unlink`, { reason: 'thử' })).status, 404);
    assert.equal(linksOf(s, 'PKA', a.id)[0].status, 'active');
    // bệnh nhân chỉ thấy liên kết của mình
    const other = await s.patient('0955000002', PERSON('Người Khác'));
    assert.equal((await other.get('/api/patient/links')).data.length, 0);
    assert.equal((await other.post(`/api/patient/links/${linksOf(s, 'PKA', a.id)[0].id}/revoke`, {})).status, 404);

    // quyền vai trò
    const can = async (user, method, url, body) => (await (await s.staff('PKA', user))[method](url, body)).status;
    for (const u of ['bacsi', 'ktv', 'dieuduong', 'duocsi', 'ketoan', 'admin']) {
      assert.equal(await can(u, 'get', `/api/pa-link/patients/${a.id}`), 403, u);
      assert.equal(await can(u, 'post', `/api/pa-link/patients/${a.id}/claim-slip`, {}), 403, u);
    }
    assert.equal(await can('thungan', 'get', `/api/pa-link/patients/${a.id}`), 200, 'thu ngân xem trạng thái');
    assert.equal(await can('thungan', 'post', `/api/pa-link/patients/${a.id}/request`, { code: 'AAAAAA' }), 403, 'thu ngân không gửi yêu cầu');
    assert.equal(await can('thungan', 'get', '/api/pa-link/overview'), 403);
    assert.equal(await can('tieptan', 'post', `/api/pa-link/patients/${a.id}/unlink`, { reason: 'x' }), 403, 'chỉ quản lý hủy liên kết');
    assert.equal(await can('quanly', 'post', `/api/pa-link/patients/${a.id}/unlink`, {}), 400, 'cần lý do');
    // hủy liên kết bởi quản lý: bệnh nhân hết thấy, được báo; bệnh án giữ nguyên
    const un = await (await s.staff('PKA', 'quanly')).post(`/api/pa-link/patients/${a.id}/unlink`, { reason: 'Liên kết nhầm người' });
    assert.equal(un.status, 200); assert.equal(un.data.revoked, 1);
    const l0 = linksOf(s, 'PKA', a.id)[0];
    assert.equal(l0.status, 'revoked'); assert.match(l0.revoked_by, /^clinic:/); assert.equal(l0.revoke_reason, 'Liên kết nhầm người');
    assert.equal((await bn.get('/api/patient/links')).data.length, 0);
    assert.ok((await bn.get('/api/patient/notifications')).data.items.some((n) => /hủy liên kết/.test(n.title)));
    assert.ok(s.inClinic('PKA', (x, db) => db.get('SELECT id FROM patients WHERE id = ?', a.id)), 'bệnh án vẫn còn');
    assert.equal((await (await s.staff('PKA', 'quanly')).post(`/api/pa-link/patients/${a.id}/unlink`, { reason: 'lại' })).status, 404);
    // sau khi hủy có thể liên kết lại
    assert.equal((await tt.post(`/api/pa-link/patients/${a.id}/claim-slip`, { regenerate: true })).status, 200);

    // phạm vi khu vực: hồ sơ ở khu vực 2, tiếp tân khu vực 1 không thao tác được
    s.inClinic('PKA', (x, db) => {
      db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
      db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (3, 'CN03', 'Chi nhánh KV2', 2)");
    });
    const far = await mkPatient(tt, 'Ở Khu Vực Hai', { phone: '0912345662' });
    s.inClinic('PKA', (x, db) => db.run('UPDATE patients SET branch_id = 3 WHERE id = ?', far.id));
    for (const [m, u, bd] of [['get', `/api/pa-link/patients/${far.id}`], ['post', `/api/pa-link/patients/${far.id}/claim-slip`, {}], ['post', `/api/pa-link/patients/${far.id}/request`, { code: 'AAAAAA' }],
      ['get', `/api/pa-link/requests?patient_id=${far.id}`]]) assert.equal((await tt[m](u, bd)).status, 403, u);
    assert.equal((await (await s.staff('PKA', 'quanly')).post(`/api/pa-link/patients/${far.id}/unlink`, { reason: 'x' })).status, 403);
    assert.equal((await tt.get('/api/pa-link/patients/99999')).status, 404);
  } finally { await s.stop(); }
});

test('LK: bệnh nhân tự hủy liên kết; phòng khám tắt app; khối QR "Nhận hồ sơ" trên đơn thuốc', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    const a = await mkPatient(tt, 'Tạ Thị Nga', { phone: '0912345671' });
    const bn = await s.patient('0966000001', PERSON('Tạ Thị Nga'));
    const user = { id: 3, username: 'bacsi', full_name: 'BS. Mẫu' };
    const block = (patientId, headers = { host: 'pk.example.vn' }, via) => s.inClinic('PKA', (x) => x.pa_link.claimBlock({ patientId, user, headers, via }));
    // chưa liên kết: có khối, mã dùng được
    const h = block(a.id);
    assert.match(h, /Nhận hồ sơ trên app bệnh nhân/); assert.match(h, /PKA-[A-HJ-NP-Z2-9]{12}/); assert.ok(h.includes('<svg'));
    assert.equal(block(a.id), h, 'in lại cùng mã');
    const code = /PKA-[A-HJ-NP-Z2-9]{12}/.exec(h)[0];
    assert.equal(s.inClinic('PKA', (x, db) => db.get('SELECT via FROM pa_claim_tokens WHERE patient_id = ?', a.id)).via, 'prescription');
    // đặt claim_days
    s.inClinic('PKA', (x, db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.claim_days', '3')"));
    // tắt theo cài đặt
    s.inClinic('PKA', (x, db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.claim_on_prescription', '0')"));
    assert.equal(block(a.id), '');
    assert.match(block(a.id, { host: 'pk.example.vn' }, 'receipt'), /PKA-/);
    s.inClinic('PKA', (x, db) => db.run("DELETE FROM settings WHERE key = 'patientapp.claim_on_prescription'"));
    // host lạ không chèn vào QR; không lỗi
    assert.match(block(a.id, { host: 'x"><script>alert(1)</script>' }), /PKA-/);
    assert.ok(!block(a.id, { host: 'x"><script>' }).includes('<script>'));
    // mã trên đơn dùng để nhận hồ sơ
    const st = (await bn.post('/api/patient/links/claim/start', { code })).data;
    assert.equal((await bn.post('/api/patient/links/claim/finish', { claim_id: st.claim_id, dob: '1990-05-01', otp: st.dev_code })).status, 200);
    assert.equal(block(a.id), '', 'đã liên kết thì không in khối');
    assert.equal(s.inClinic('PKA', (x) => x.pa_link.claimBlock({ patientId: 99999, user, headers: {} })), '');
    // hồ sơ không có SĐT: không in khối
    const nophone = mkNoPhone(s, 'PKA', 'Không Có Số Hai');
    assert.equal(block(nophone.id), '');

    // bệnh nhân tự hủy: không cần OTP, phòng khám ghi nhật ký
    const l = (await bn.get('/api/patient/links')).data[0];
    assert.equal((await bn.post(`/api/patient/links/${l.id}/revoke`, { reason: 'Không dùng nữa' })).status, 200);
    assert.equal(linksOf(s, 'PKA', a.id)[0].status, 'revoked'); assert.equal(linksOf(s, 'PKA', a.id)[0].revoked_by, 'patient');
    assert.equal((await bn.get('/api/patient/links')).data.length, 0);
    assert.ok(s.inClinic('PKA', (x, db) => db.get("SELECT 1 x FROM audit_log WHERE action = 'patient_app_unlink' AND entity_id = ?", String(a.id))));
    assert.match(block(a.id), /PKA-/, 'hủy rồi thì in lại khối được');
    assert.equal((await bn.post(`/api/patient/links/${l.id}/revoke`, {})).status, 404);

    // phòng khám tắt app: không nhận hồ sơ qua app
    const code2 = /PKA-[A-HJ-NP-Z2-9]{12}/.exec(block(a.id))[0];
    s.inClinic('PKA', (x, db) => db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('patientapp.enabled', '0')"));
    const off = await bn.post('/api/patient/links/claim/start', { code: code2 });
    assert.equal(off.status, 403, JSON.stringify(off.data));
    assert.equal(block(a.id), '');
  } finally { await s.stop(); }
});

test('LK: xuất và xóa dữ liệu tài khoản (cần OTP xác nhận lại), nhật ký giữ lại, đăng ký lại được', async () => {
  const s = await startPA();
  try {
    const tt = await s.staff('PKA', 'tieptan');
    const a = await mkPatient(tt, 'Lương Văn Phát', { phone: '0912345681' });
    const bn = await s.patient('0977000001', PERSON('Lương Văn Phát'));
    const st = (await bn.post('/api/patient/links/claim/start', { code: (await tt.post(`/api/pa-link/patients/${a.id}/claim-slip`)).data.code })).data;
    await bn.post('/api/patient/links/claim/finish', { claim_id: st.claim_id, dob: '1990-05-01', otp: st.dev_code });
    await bn.get('/api/patient/link-codes/my');

    const noEl = await bn.post('/api/patient/account/export', {});
    assert.equal(noEl.status, 403); assert.equal(noEl.data.need_elevation, true);
    await bn.elevate();
    const ex = await bn.post('/api/patient/account/export', {});
    assert.equal(ex.status, 200, JSON.stringify(ex.data).slice(0, 200));
    const d = ex.data.data;
    assert.equal(d.pa_accounts[0].phone, '0977000001'); assert.equal(d.pa_profiles[0].full_name, 'Lương Văn Phát'); assert.equal(d.pa_profiles[0].dob, '1990-05-01');
    assert.equal(d.pa_links.length, 1); assert.ok(d.pa_notifications.length >= 1 && d.pa_notifications[0].title);
    assert.ok(d.pa_audit.length >= 1);
    const flat = JSON.stringify(ex.data);
    assert.ok(!/phone_hash|code_hash|token_hash|code_enc|_enc"/.test(flat), 'không xuất băm/khóa/cột mã hóa');
    assert.ok(!d.pa_otps && !d.pa_sessions && !d.pa_link_codes);
    assert.equal(s.p.pdb.get("SELECT COUNT(*) n FROM pa_dsr WHERE kind = 'export'").n, 1);

    // xóa: cần gõ XOA
    assert.equal((await bn.post('/api/patient/account/delete', {})).status, 400);
    assert.equal((await bn.post('/api/patient/account/delete', { confirm: 'xoa' })).status, 400);
    const del = await bn.post('/api/patient/account/delete', { confirm: 'XOA' });
    assert.equal(del.status, 200); assert.equal(del.data.links_revoked, 1);
    assert.equal((await bn.get('/api/patient/me')).status, 401, 'phiên đã xóa');
    const acc = s.p.pdb.get('SELECT * FROM pa_accounts WHERE id = 1');
    assert.equal(acc.status, 'deleted'); assert.match(acc.phone_hash, /^deleted:1:/);
    assert.equal(linksOf(s, 'PKA', a.id)[0].status, 'revoked'); assert.equal(linksOf(s, 'PKA', a.id)[0].revoked_by, 'patient');
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_sessions WHERE account_id = 1').n, 0);
    assert.equal(s.p.pdb.get('SELECT COUNT(*) n FROM pa_notifications WHERE account_id = 1').n, 0);
    assert.ok(!JSON.stringify(s.p.pdb.all('SELECT * FROM pa_profiles')).includes('Lương'));
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'account_delete'"));
    assert.ok(s.p.pdb.get("SELECT 1 x FROM pa_audit WHERE action = 'link_create'"), 'nhật ký giữ lại');
    assert.ok(s.inClinic('PKA', (x, db) => db.get('SELECT id FROM patients WHERE id = ?', a.id)), 'bệnh án phòng khám giữ nguyên');
    // đăng ký lại cùng số được, tài khoản mới sạch
    s.p.pdb.run("UPDATE pa_otps SET created_at = '2020-01-01T00:00:00.000Z'");
    const again = await s.patient('0977000001', PERSON('Lương Văn Phát'));
    assert.equal((await again.me()).links.length, 0);
  } finally { await s.stop(); }
});
