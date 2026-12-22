// Đợt 6, nhóm PK: module Trang web phòng khám (modules/site.js). Quyền soạn / xuất bản, API công khai chỉ trả bản đã xuất bản và không lộ
// trường riêng tư, kiểm ảnh, khối tin / ưu đãi cần số xác nhận quảng cáo, thẻ <head> + JSON-LD qua /pk/<MÃ>, sitemap.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { start } = require('./helper');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([40, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(40, 7)]);
const dataUrl = (buf, type) => `data:${type};base64,${buf.toString('base64')}`;
const today = () => new Date().toLocaleDateString('sv-SE');

// Dữ liệu mẫu: dịch vụ, bác sĩ có thông tin riêng tư (SĐT, email) không được lộ ra trang công khai.
function seed(t) {
  t.db.run("INSERT INTO services(code, name, category, price) VALUES ('KHAM1','Khám nội thử PK','exam',150000), ('XN1','Xét nghiệm thử PK','lab',80000), ('GOI1','Gói thử PK','package',990000)");
  t.db.run("INSERT INTO services(code, name, category, price, active) VALUES ('CU1','Dịch vụ đã ngưng','exam',1,0)");
  t.db.run("UPDATE branches SET name = 'Cơ sở Cầu Giấy', address = '12 Xuân Thủy, Hà Nội', phone = '0243111222' WHERE id = 1");
}
async function doctor(t, name, license) {
  const c = await t.login('doctor');
  t.db.run("UPDATE users SET full_name = ?, practice_license_no = ?, email = 'riengtu@example.com' WHERE id = ?", name, license, c.userId);
  t.db.run("INSERT INTO doctor_schedules(doctor_id, weekday, start_time, end_time) VALUES (?,1,'07:30','11:30'), (?,1,'13:30','17:00'), (?,0,'08:00','11:00')", c.userId, c.userId, c.userId);
  return c;
}
const base = (over = {}) => ({ name: 'Phòng khám Sao Mai', tagline: 'Khám chữa bệnh gần nhà', about: 'Phòng khám đa khoa.\nMở cửa cả tuần.', booking: true,
  branches: [{ id: 1, show: true, hours: [{ from_day: 1, to_day: 6, open: '07:30', close: '17:00' }, { from_day: 7, to_day: 7, open: '08:00', close: '11:00' }] }],
  services: { hide_categories: [], hide_ids: [] }, people: [], news: { enabled: false, items: [] }, ...over });
const save = (c, content) => c.put('/api/site/draft', { content });

test('site: quyền soạn / xuất bản (admin, quản lý được; bác sĩ, tiếp tân, chưa đăng nhập thì không); chủ luôn có', async () => {
  const t = await start();
  try {
    assert.ok(t.app.perms['site.manage'], 'quyền site.manage đã khai báo');
    assert.deepEqual(t.app.perms['site.manage'].roles.sort(), ['admin', 'manager']);
    const manager = await t.login('manager'), doc = await t.login('doctor'), rec = await t.login('receptionist');
    for (const c of [t.admin, manager]) assert.equal((await c.get('/api/site/state')).status, 200);
    for (const c of [doc, rec]) {
      assert.equal((await c.get('/api/site/state')).status, 403);
      assert.equal((await c.put('/api/site/draft', { content: base() })).status, 403);
      assert.equal((await c.post('/api/site/publish', {})).status, 403);
      assert.equal((await c.post('/api/site/unpublish', {})).status, 403);
      assert.equal((await c.post('/api/site/media', { kind: 'logo', data_url: dataUrl(PNG, 'image/png') })).status, 403);
      assert.equal((await c.get('/api/site/preview')).status, 403);
    }
    assert.equal((await t.client().get('/api/site/state')).status, 401);
    const menu = (await t.admin.get('/api/me')).data;
    assert.ok(JSON.stringify(menu).includes('site_editor'), 'menu Trang web phòng khám của admin');
    assert.ok(!JSON.stringify((await doc.get('/api/me')).data).includes('site_editor'), 'bác sĩ không thấy menu');
    // phòng khám nhiều khu vực: trang web là của cả phòng khám -> admin / quản lý chỉ một khu vực không xem danh sách nhân sự, không soạn, không xuất bản
    assert.equal((await t.admin.post('/api/regions', { code: 'KV2', name: 'Khu vực 2' })).status, 200);
    const kvAdmin = await t.login('admin', 'manager');
    for (const c of [kvAdmin, manager]) {
      for (const [m, u, b] of [['get', '/api/site/state'], ['put', '/api/site/draft', { content: base() }], ['post', '/api/site/publish', {}], ['post', '/api/site/media', { kind: 'logo', data_url: dataUrl(PNG, 'image/png') }]])
        assert.equal((await c[m](u, b)).status, 403, `${m} ${u}`);
    }
    assert.equal((await t.admin.get('/api/site/state')).status, 200, 'chủ phòng khám vẫn soạn được');
  } finally { await t.stop(); }
});

test('site: chưa xuất bản -> API công khai 404; đã xuất bản -> dữ liệu đúng, không lộ SĐT/email cá nhân, ảnh nhân viên cần đồng ý', async () => {
  const t = await start();
  try {
    seed(t);
    const doc = await doctor(t, 'BS. Nguyễn Văn An', 'CCHN-001');
    const anon = t.client();
    assert.equal((await anon.get('/api/public/site')).status, 404, 'chưa có nháp');
    const st = (await t.admin.get('/api/site/state')).data;
    assert.equal(st.published.status, 'none'); assert.equal(st.draft.version, 0);
    assert.ok(st.options.people.some((p) => p.user_id === doc.userId), 'bác sĩ có trong danh sách chọn');
    assert.ok(st.options.services.every((s) => s.name !== 'Dịch vụ đã ngưng'), 'dịch vụ ngưng không hiện để chọn');

    const img = await t.admin.post('/api/site/media', { kind: 'photo', name: 'bs-an', alt: 'Ảnh BS An', data_url: dataUrl(JPG, 'image/jpeg') });
    assert.equal(img.status, 200, JSON.stringify(img.data));
    const content = base({ people: [{ user_id: doc.userId, show: true, title: 'Bác sĩ chuyên khoa I', specialty: 'Nội tổng quát', bio: 'Hơn 10 năm kinh nghiệm.', photo: img.data.id, photo_consent: false }],
      services: { hide_categories: ['package'], hide_ids: [] } });
    const sv = await save(t.admin, content);
    assert.equal(sv.status, 200, JSON.stringify(sv.data)); assert.equal(sv.data.version, 1);
    assert.equal((await anon.get('/api/public/site')).status, 404, 'có nháp nhưng chưa xuất bản');
    assert.equal((await anon.get(`/api/public/site/media/${img.data.id}`)).status, 404);

    const pub = await t.admin.post('/api/site/publish', {});
    assert.equal(pub.status, 200, JSON.stringify(pub.data));
    const r = await anon.get('/api/public/site');
    assert.equal(r.status, 200);
    const d = r.data;
    assert.equal(d.clinic.name, 'Phòng khám Sao Mai'); assert.equal(d.clinic.booking_enabled, true);
    assert.equal(d.branches[0].phone, '0243111222'); assert.equal(d.branches[0].hours[0].label, 'Thứ 2 - Thứ 7'); assert.equal(d.branches[0].hours[1].label, 'Chủ nhật');
    const names = d.services.flatMap((g) => g.items.map((i) => i.name));
    assert.ok(names.includes('Khám nội thử PK') && names.includes('Xét nghiệm thử PK'));
    assert.ok(!names.includes('Gói thử PK') && !d.services.some((g) => g.key === 'package'), 'nhóm bị ẩn');
    assert.ok(!names.includes('Dịch vụ đã ngưng'), 'dịch vụ ngưng dùng không hiện');
    const priceOf = (x, n) => x.services.flatMap((g) => g.items).find((i) => i.name === n).price;
    assert.equal(priceOf(d, 'Khám nội thử PK'), 150000);
    assert.equal(d.people.length, 1);
    const p = d.people[0];
    assert.equal(p.full_name, 'BS. Nguyễn Văn An'); assert.equal(p.license_no, 'CCHN-001'); assert.equal(p.specialty, 'Nội tổng quát');
    assert.deepEqual(p.hours, ['Thứ 2: 07:30-11:30, 13:30-17:00', 'Chủ nhật: 08:00-11:00']);
    assert.equal(p.photo, null, 'chưa ghi nhận đồng ý thì không hiện ảnh nhân viên');
    const raw = JSON.stringify(d);
    for (const secret of ['riengtu@example.com', 'username', 'password', 'u1_doctor', 'phone_hash']) assert.ok(!raw.includes(secret), 'không lộ ' + secret);
    assert.deepEqual(Object.keys(p).sort(), ['bio', 'branch', 'full_name', 'hours', 'id', 'license_no', 'meta_desc', 'meta_title', 'photo', 'slug', 'specialty', 'title']);
    assert.equal(p.slug, 'bs-nguyen-van-an', 'slug tự sinh từ họ tên (md.slugify)');
    assert.equal(d.news, null);

    // ảnh nhân viên: ghi nhận đồng ý -> hiện; ảnh tải về được, có nosniff
    content.people[0].photo_consent = true;
    assert.equal((await save(t.admin, content)).status, 200);
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 200);
    const d2 = (await anon.get('/api/public/site')).data;
    assert.equal(d2.people[0].photo.id, img.data.id);
    const raw2 = await fetch(`${t.base}/api/public/site/media/${img.data.id}`);
    assert.equal(raw2.status, 200); assert.equal(raw2.headers.get('content-type'), 'image/jpeg'); assert.equal(raw2.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(raw2.headers.get('cache-control'), 'public, max-age=300', 'ảnh công khai được cache ngắn (5 phút)');
    assert.deepEqual(Buffer.from(await raw2.arrayBuffer()), JPG);

    // người hành nghề nghỉ việc -> không hiện
    t.db.run('UPDATE users SET active = 0 WHERE id = ?', doc.userId);
    assert.equal((await anon.get('/api/public/site')).data.people.length, 0);
    assert.equal((await anon.get(`/api/public/site/media/${img.data.id}`)).status, 404, 'ảnh của người đã nghỉ cũng không tải công khai được');
    // giá đổi trong bảng dịch vụ -> trang công khai theo giá đang dùng
    t.db.run("UPDATE services SET price = 200000 WHERE code = 'KHAM1'");
    assert.equal(priceOf((await anon.get('/api/public/site')).data, 'Khám nội thử PK'), 200000);

    // gỡ xuất bản -> 404, ảnh cũng không tải được
    assert.equal((await t.admin.post('/api/site/unpublish', {})).status, 200);
    assert.equal((await anon.get('/api/public/site')).status, 404);
    assert.equal((await anon.get(`/api/public/site/media/${img.data.id}`)).status, 404);
    assert.equal((await t.admin.post('/api/site/unpublish', {})).status, 409);
    const log = t.db.all("SELECT action FROM audit_log WHERE action LIKE 'site.%'").map((x) => x.action);
    for (const a of ['site.media_add', 'site.draft_save', 'site.publish', 'site.unpublish']) assert.ok(log.includes(a), 'audit ' + a);
  } finally { await t.stop(); }
});

test('site: kiểm ảnh (chữ ký tệp, loại khai báo, kích thước, số lượng), xóa ảnh đang dùng', async () => {
  const t = await start();
  try {
    const up = (body) => t.admin.post('/api/site/media', body);
    assert.equal((await up({ kind: 'logo', data_url: dataUrl(PNG, 'image/png') })).status, 200);
    assert.equal((await up({ kind: 'cover', data_url: dataUrl(WEBP, 'image/webp') })).data.mime, 'image/webp');
    const notImg = await up({ kind: 'logo', data_url: dataUrl(Buffer.from('<script>alert(1)</script>'), 'image/png') });
    assert.equal(notImg.status, 400); assert.match(notImg.data.error, /không phải ảnh/);
    assert.equal((await up({ kind: 'logo', data_url: dataUrl(PNG, 'image/jpeg') })).status, 400, 'khai báo JPEG nhưng nội dung PNG');
    assert.equal((await up({ kind: 'logo', data_url: dataUrl(Buffer.from('GIF89a......'), 'image/gif') })).status, 400, 'GIF không nhận');
    assert.equal((await up({ kind: 'logo', data_url: dataUrl(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml') })).status, 400, 'SVG không nhận');
    assert.equal((await up({ kind: 'khac', data_url: dataUrl(PNG, 'image/png') })).status, 400);
    assert.equal((await up({ kind: 'logo', data_url: 'không phải data url' })).status, 400);
    const big = Buffer.concat([PNG, Buffer.alloc(1024 * 1024, 1)]);
    const r = await up({ kind: 'cover', data_url: dataUrl(big, 'image/png') });
    assert.equal(r.status, 413, JSON.stringify(r.data)); assert.match(r.data.error, /quá lớn/);
    assert.equal((await t.admin.get('/api/site/state')).data.media.length, 2);

    // giới hạn số ảnh
    const lim = (await t.admin.get('/api/site/state')).data.limits.max_media;
    for (let i = 2; i < lim; i++) assert.equal((await up({ kind: 'other', data_url: dataUrl(PNG, 'image/png') })).status, 200);
    const over = await up({ kind: 'other', data_url: dataUrl(PNG, 'image/png') });
    assert.equal(over.status, 409); assert.match(over.data.error, /đã đủ/);

    // ảnh đang dùng trong bản xuất bản không xóa được; ảnh trong nháp xóa thì tự gỡ khỏi nháp
    const [a, b] = (await t.admin.get('/api/site/state')).data.media;
    assert.equal((await save(t.admin, base({ logo: a.id, cover: b.id }))).status, 200);
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 200);
    const del = await t.admin.del('/api/site/media/' + a.id);
    assert.equal(del.status, 409);
    assert.equal((await save(t.admin, base({ logo: null, cover: b.id }))).status, 200);
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 200);
    assert.equal((await t.admin.del('/api/site/media/' + a.id)).status, 200);
    assert.equal((await t.admin.get('/api/site/media/' + a.id)).status, 404);
    assert.equal((await save(t.admin, base({ logo: a.id }))).status, 400, 'nháp không nhận mã ảnh không có');
    const own = await fetch(`${t.base}/api/site/media/${b.id}`);
    assert.equal(own.status, 401, 'xem ảnh trong trang quản lý cần đăng nhập');
  } finally { await t.stop(); }
});

test('site: khối tin / ưu đãi chỉ xuất bản khi có số + ngày giấy xác nhận quảng cáo; nháp lỗi bị từ chối; cụm từ cấm chỉ nhắc', async () => {
  const t = await start();
  try {
    const anon = t.client();
    const news = (o = {}) => ({ enabled: true, ad_cert_no: '', ad_cert_date: '', items: [{ title: 'Ưu đãi khám tháng 12', body: 'Giảm 10% gói khám tổng quát.', date: today() }], ...o });
    assert.equal((await save(t.admin, base({ news: news() }))).status, 200, 'nháp được phép thiếu');
    let pub = await t.admin.post('/api/site/publish', {});
    assert.equal(pub.status, 400); assert.match(pub.data.error, /giấy xác nhận/);
    assert.equal((await anon.get('/api/public/site')).status, 404);
    await save(t.admin, base({ news: news({ ad_cert_no: '123/XN-SYT' }) }));
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 400, 'thiếu ngày');
    await save(t.admin, base({ news: news({ ad_cert_no: '123/XN-SYT', ad_cert_date: '2999-01-01' }) }));
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 400, 'ngày tương lai');
    await save(t.admin, base({ news: news({ ad_cert_no: '123/XN-SYT', ad_cert_date: '2026-02-30' }) }));
    const badDate = await save(t.admin, base({ news: news({ ad_cert_no: '123/XN-SYT', ad_cert_date: '2026-02-30' }) }));
    assert.equal(badDate.status, 400, 'ngày không có thật bị từ chối ngay khi lưu');
    // tắt khối tin thì xuất bản bình thường, trang công khai không có tin
    await save(t.admin, base({ news: news({ enabled: false }) }));
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 200);
    assert.equal((await anon.get('/api/public/site')).data.news, null);
    // đủ số + ngày -> hiện, kèm số xác nhận
    await save(t.admin, base({ news: news({ ad_cert_no: '123/XN-SYT', ad_cert_date: today() }) }));
    pub = await t.admin.post('/api/site/publish', {});
    assert.equal(pub.status, 200, JSON.stringify(pub.data));
    const d = (await anon.get('/api/public/site')).data;
    assert.equal(d.news.items.length, 1); assert.equal(d.news.ad_cert_no, '123/XN-SYT'); assert.equal(d.clinic.ad_cert_no, '123/XN-SYT');
    // từ "tốt nhất": chỉ nhắc, không chặn
    await save(t.admin, base({ about: 'Phòng khám tốt nhất khu vực, cam kết khỏi bệnh.' }));
    pub = await t.admin.post('/api/site/publish', {});
    assert.equal(pub.status, 200); assert.ok(pub.data.warnings.some((w) => /tốt nhất/.test(w)) && pub.data.warnings.some((w) => /cam kết khỏi/.test(w)));
    // thiếu tên -> không xuất bản
    await save(t.admin, base({ name: '' }));
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 400);
    // nháp sai
    assert.equal((await t.admin.put('/api/site/draft', { content: 'xxx' })).status, 400);
    assert.equal((await save(t.admin, base({ contact_email: 'khong-phai-email' }))).status, 400);
    // email mang sẵn tiêu đề / nội dung thư cho liên kết mailto: bị từ chối
    for (const e of ['a@b.vn?subject=Khuyen-mai&body=x', 'a?subject=x@b.vn', 'a&b@c.vn']) assert.equal((await save(t.admin, base({ contact_email: e }))).status, 400, e);
    assert.equal((await save(t.admin, base({ branches: [{ id: 1, hours: [{ from_day: 1, to_day: 5, open: '17:00', close: '07:30' }] }] }))).status, 400);
    // nội dung chỉ là chữ: ký tự điều khiển bị bỏ, độ dài bị cắt
    const long = await save(t.admin, base({ name: 'A'.repeat(500), about: 'x\u0000y' }));
    assert.equal(long.data.content.name.length, 80); assert.equal(long.data.content.about, 'x y');
    // phiên bản nháp: sửa chồng -> 409
    const v = (await t.admin.get('/api/site/state')).data.draft.version;
    assert.equal((await t.admin.put('/api/site/draft', { content: base(), base_version: v })).status, 200);
    assert.equal((await t.admin.put('/api/site/draft', { content: base(), base_version: v })).status, 409);
    const vs = (await t.admin.get('/api/site/versions')).data;
    assert.ok(vs.length >= 3 && vs[0].by_name, 'có lịch sử xuất bản');
  } finally { await t.stop(); }
});

// ---------- Rà soát Đợt 9: A-7 (chặn cụm từ cấm khi bật tham số pháp lý) và A-6 (dấu vết đồng ý đăng ảnh) ----------
test('site (A-7): legal.site.banned_phrases_block = true thì xuất bản bị 409 và nêu cụm từ; mặc định chỉ cảnh báo', async () => {
  const t = await start();
  const legal = require('../core/legal'), real = legal.get;
  try {
    await save(t.admin, base({ about: 'Phòng khám tốt nhất khu vực, cam kết khỏi bệnh.' }));
    const patch = (v) => { legal.get = () => ({ ...real(), site: { ...(real().site || {}), banned_phrases_block: v } }); };
    for (const v of [undefined, false, 'true', 1]) {
      patch(v);
      assert.equal((await t.admin.get('/api/site/state')).data.limits.banned_phrases_block, false, 'chỉ boolean true mới bật: ' + String(v));
    }
    patch(true);
    const st = (await t.admin.get('/api/site/state')).data;
    assert.equal(st.limits.banned_phrases_block, true);
    assert.ok(st.review.errors.some((e) => /tốt nhất/.test(e)), 'trình soạn thấy lỗi đỏ');
    const pub = await t.admin.post('/api/site/publish', {});
    assert.equal(pub.status, 409, JSON.stringify(pub.data));
    assert.match(pub.data.error, /"tốt nhất"/); assert.match(pub.data.error, /"cam kết khỏi"/);
    assert.equal((await t.client().get('/api/public/site')).status, 404, 'không xuất bản');
    // bỏ cụm từ thì xuất bản được
    await save(t.admin, base({ about: 'Phòng khám đa khoa, mở cửa cả tuần.' }));
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 200);
    // tắt tham số: quay lại chỉ cảnh báo
    await save(t.admin, base({ about: 'Phòng khám tốt nhất khu vực.' }));
    patch(false);
    const ok = await t.admin.post('/api/site/publish', {});
    assert.equal(ok.status, 200); assert.ok(ok.data.warnings.some((w) => /tốt nhất/.test(w)));
  } finally { legal.get = real; await t.stop(); }
});

test('site (A-6): bật đồng ý đăng ảnh ghi ai + lúc nào + ghi chú, khách không giả được, bật / tắt vào nhật ký, trang công khai không lộ', async () => {
  const t = await start();
  try {
    seed(t);
    const doc = await doctor(t, 'BS. Trần Thị Bình', 'CCHN-002');
    const img = await t.admin.post('/api/site/media', { kind: 'photo', name: 'bs-binh', alt: 'Ảnh BS Bình', data_url: dataUrl(JPG, 'image/jpeg') });
    const person = (o = {}) => ({ user_id: doc.userId, show: true, title: 'Bác sĩ', specialty: 'Nội', bio: 'Kinh nghiệm.', photo: img.data.id, photo_consent: true, ...o });
    const audits = (a) => t.db.all('SELECT detail FROM audit_log WHERE action = ? AND entity = ? ORDER BY id', a, 'user');
    const adminName = t.db.get("SELECT full_name FROM users WHERE username = 'admin'")?.full_name;
    // bật: máy chủ ghi người + lúc; giá trị giả của khách bị bỏ
    let r = await save(t.admin, base({ people: [person({ photo_consent_by: 'Kẻ giả mạo', photo_consent_at: '2001-01-01T00:00', photo_consent_ref: 'Phiếu PDY-07 ngày 12/12' })] }));
    assert.equal(r.status, 200, JSON.stringify(r.data));
    let p = r.data.content.people[0];
    assert.equal(p.photo_consent, true);
    assert.ok(p.photo_consent_by && p.photo_consent_by !== 'Kẻ giả mạo' && (!adminName || p.photo_consent_by === adminName), 'người ghi nhận: ' + p.photo_consent_by);
    assert.match(p.photo_consent_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/); assert.ok(!p.photo_consent_at.startsWith('2001'));
    assert.equal(p.photo_consent_ref, 'Phiếu PDY-07 ngày 12/12');
    assert.equal(audits('site.photo_consent_on').length, 1);
    assert.ok(!/PDY-07/.test(audits('site.photo_consent_on')[0].detail), 'nhật ký không chép ghi chú');
    // lưu lại khi vẫn đồng ý: giữ người / lúc cũ (dù khách gửi giá trị khác), không ghi nhật ký thêm
    const at0 = p.photo_consent_at;
    r = await save(t.admin, base({ people: [person({ photo_consent_by: 'Người khác', photo_consent_at: '2030-01-01T00:00', photo_consent_ref: 'Phiếu PDY-07 ngày 12/12' })] }));
    p = r.data.content.people[0];
    assert.equal(p.photo_consent_at, at0); assert.equal(p.photo_consent_by, adminName || p.photo_consent_by);
    assert.equal(audits('site.photo_consent_on').length, 1, 'không ghi lại khi không đổi');
    // đổi ghi chú: ghi nhật ký, người / lúc giữ nguyên
    r = await save(t.admin, base({ people: [person({ photo_consent_ref: 'Phiếu PDY-08' })] }));
    assert.equal(r.data.content.people[0].photo_consent_ref, 'Phiếu PDY-08'); assert.equal(r.data.content.people[0].photo_consent_at, at0);
    assert.equal(audits('site.photo_consent_ref').length, 1);
    // ghi chú quá dài bị cắt 120 ký tự
    r = await save(t.admin, base({ people: [person({ photo_consent_ref: 'x'.repeat(300) })] }));
    assert.equal(r.data.content.people[0].photo_consent_ref.length, 120);
    // xuất bản: ảnh hiện, các trường ghi nhận KHÔNG ra API công khai
    assert.equal((await t.admin.post('/api/site/publish', {})).status, 200);
    const pubTxt = JSON.stringify((await t.client().get('/api/public/site')).data);
    assert.ok(!/photo_consent|Phiếu PDY|Trần Thị Bình.{0,40}đồng ý/.test(pubTxt), 'API công khai không lộ dấu vết đồng ý');
    // tắt: xóa dấu vết, ghi nhật ký
    r = await save(t.admin, base({ people: [person({ photo_consent: false, photo_consent_by: 'x', photo_consent_ref: 'y' })] }));
    p = r.data.content.people[0];
    assert.equal(p.photo_consent, false); assert.equal(p.photo_consent_by, ''); assert.equal(p.photo_consent_at, ''); assert.equal(p.photo_consent_ref, '');
    assert.equal(audits('site.photo_consent_off').length, 1);
    // bật lại: ghi mới
    r = await save(t.admin, base({ people: [person()] }));
    assert.ok(r.data.content.people[0].photo_consent_by); assert.equal(audits('site.photo_consent_on').length, 2);
    // bỏ người khỏi danh sách khi đang đồng ý cũng vào nhật ký
    await save(t.admin, base({ people: [] }));
    assert.equal(audits('site.photo_consent_off').length, 2);
  } finally { await t.stop(); }
});

// ---------- Qua nền tảng: /pk/<MÃ> có thẻ <head>, JSON-LD, sitemap ----------
process.env.PLATFORM_ADMIN_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD || 'SysAdmin2026x';
const tmp = (p) => fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), p));

test('site: /pk/<MÃ> 404 khi chưa xuất bản; đã xuất bản có tiêu đề, mô tả, JSON-LD MedicalClinic, ảnh og; trang con theo nội dung; sitemap', async () => {
  const { createPlatform } = require('../core/platform');
  const web = tmp('sitepk-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"></div></body></html>');
  const p = createPlatform({ dataDir: tmp('sitepk-data-'), webDir: web, publicDir: '', log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base_ = `http://127.0.0.1:${p.server.address().port}`;
  const jar = {};
  const call = async (method, url, body) => {
    const res = await fetch(base_ + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie: jar.c || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie?.()[0]; if (sc) jar.c = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, data: type.includes('json') ? await res.json() : await res.text() };
  };
  const get = (u) => call('GET', u);
  try {
    p.createTenant({ code: 'PKS', name: 'PK <Sao> & "Mai"', plan_code: 'pro', owner_username: 'chu_s', owner_password: 'Passw0rd123' }, null, '127.0.0.1');
    p.createTenant({ code: 'PKT', name: 'Phòng khám Thứ Hai', plan_code: 'pro', owner_username: 'chu_t', owner_password: 'Passw0rd123' }, null, '127.0.0.1');
    const login = await call('POST', '/api/auth/login?clinic=PKS', { username: 'chu_s', password: 'Passw0rd123' });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    if (login.data.must_change_password) assert.equal((await call('POST', '/api/auth/password?clinic=PKS', { old_password: 'Passw0rd123', new_password: 'MatKhau2026chu' })).status, 200);
    const dpa = (await call('GET', '/api/sub/dpa?clinic=PKS')).data;
    assert.equal((await call('POST', '/api/sub/dpa/accept?clinic=PKS', { version: dpa.document.version, agree: true })).status, 200);
    const api = (m, u, b) => call(m, u + (u.includes('?') ? '&' : '?') + 'clinic=PKS', b);

    // chưa xuất bản
    for (const u of ['/pk/PKS', '/pk/PKS/dich-vu', '/pk/PKS/lien-he']) { const r = await get(u); assert.equal(r.status, 404, u); assert.match(r.data, /noindex/); }
    assert.equal((await get('/api/public/site?clinic=PKS')).status, 404);
    assert.equal((await get('/pk/PKT')).status, 404, 'phòng khám khác chưa có trang cũng 404');
    const st = (await api('GET', '/api/site/state')).data;
    assert.equal(st.public_path, '/pk/PKS'); assert.equal(st.content.name, 'PK <Sao> & "Mai"', 'tên mặc định lấy từ phòng khám');

    // nội dung: có dịch vụ, chi nhánh, không có người hành nghề
    p.tenants.withTenantDb('PKS', (db) => {
      db.run("INSERT INTO services(code, name, category, price) VALUES ('K1','Khám nội','exam',120000)");
      db.run("UPDATE branches SET address = '5 Lê Lợi, Huế', phone = '0234123456' WHERE id = 1");
    });
    const logo = await api('POST', '/api/site/media', { kind: 'cover', alt: 'Mặt tiền phòng khám', data_url: dataUrl(PNG, 'image/png') });
    assert.equal(logo.status, 200, JSON.stringify(logo.data));
    const content = base({ name: 'PK <Sao> & "Mai"', cover: logo.data.id, tagline: 'Khám </script><script>alert(1)</script> gần nhà' });
    assert.equal((await api('PUT', '/api/site/draft', { content })).status, 200);
    assert.equal((await get('/pk/PKS')).status, 404, 'có nháp vẫn 404');
    assert.equal((await api('POST', '/api/site/publish', {})).status, 200);

    const home = await get('/pk/PKS');
    assert.equal(home.status, 200);
    assert.match(home.data, /<title>PK &lt;Sao&gt; &amp; &quot;Mai&quot;<\/title>/);
    assert.match(home.data, /<link rel="canonical" href="http:\/\/127\.0\.0\.1:\d+\/pk\/PKS">/);
    assert.match(home.data, /og:image" content="http:\/\/127\.0\.0\.1:\d+\/api\/public\/site\/media\/\d+\?clinic=PKS"/);
    const ld = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(home.data);
    assert.ok(ld, 'có JSON-LD');
    assert.equal((home.data.match(/<\/script>/g) || []).length, 1, 'JSON-LD không đóng được thẻ script');
    const j = JSON.parse(ld[1]);
    assert.equal(j['@type'], 'MedicalClinic'); assert.equal(j['@context'], 'https://schema.org'); assert.equal(j.name, 'PK <Sao> & "Mai"');
    assert.equal(j.telephone, '0234123456'); assert.equal(j.address.streetAddress, '5 Lê Lợi, Huế'); assert.match(j.url, /\/pk\/PKS$/);
    assert.deepEqual(j.openingHours, ['Mo-Sa 07:30-17:00', 'Su 08:00-11:00']);
    assert.equal((await get('/pk/pks/')).status, 200);
    const sv = await get('/pk/PKS/dich-vu');
    assert.equal(sv.status, 200); assert.match(sv.data, /<title>Dịch vụ và bảng giá - /);
    assert.equal((await get('/pk/PKS/lien-he')).status, 200);
    assert.equal((await get('/pk/PKS/bac-si')).status, 404, 'chưa có người hành nghề -> trang không có');
    assert.equal((await get('/pk/PKS/khong-co')).status, 404);
    assert.equal((await get('/pk/PKS/dich-vu/x')).status, 404, 'không có trang cấp 2');
    assert.equal((await get('/pk/PKT')).status, 404, 'phòng khám khác không ảnh hưởng');

    // sitemap
    const sm = await get('/sitemap.xml');
    assert.equal(sm.status, 200);
    for (const u of ['/pk/PKS<', '/pk/PKS/dich-vu<', '/pk/PKS/lien-he<']) assert.ok(sm.data.includes(u), u);
    assert.ok(!sm.data.includes('/pk/PKS/bac-si') && !sm.data.includes('/pk/PKT'), 'chỉ trang có nội dung của phòng khám đã xuất bản');

    // gỡ xuất bản -> 404 ngay
    assert.equal((await api('POST', '/api/site/unpublish', {})).status, 200);
    assert.equal((await get('/pk/PKS')).status, 404);
    assert.equal((await get('/api/public/site?clinic=PKS')).status, 404);
    // phòng khám PKT không dùng được API quản lý của PKS (cookie khác phòng khám)
    assert.equal((await call('GET', '/api/site/state?clinic=PKT')).status, 401);
    // phòng khám bị khóa và mã lạ: API công khai trả cùng 404, không lộ "bị tạm khóa"
    p.pdb.run("UPDATE tenants SET status = 'suspended' WHERE code = 'PKT'"); p.tenants.refresh('PKT');
    for (const c of ['PKT', 'KHONGCO']) {
      const r = await get(`/api/public/site?clinic=${c}`);
      assert.equal(r.status, 404, c); assert.equal(r.data.error, 'Không tìm thấy phòng khám', c);
    }
  } finally { await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }); }
});

// ---------- Đợt 9: trang con theo slug, SEO, JSON-LD, sitemap ----------
test('site: slug tự sinh, trùng bị từ chối, slug cũ lưu lại; mã Google / liên kết mạng xã hội được kiểm', async () => {
  const t = await start();
  try {
    seed(t);
    const doc = await doctor(t, 'BS. Lê Thị Hoa', 'CCHN-002');
    const sv = (await t.admin.get('/api/site/state')).data;
    const kham = sv.options.services.find((s) => s.name === 'Khám nội thử PK');
    const news = { enabled: true, ad_cert_no: '1/XN', ad_cert_date: today(), items: [{ title: 'Ưu đãi tháng mười hai', body: 'Nội dung **đậm**', date: today() }, { title: 'Ưu đãi tháng mười hai', body: 'Tin thứ hai', date: today() }] };
    const r1 = await save(t.admin, base({ people: [{ user_id: doc.userId, show: true }], news }));
    assert.equal(r1.status, 200, JSON.stringify(r1.data));
    const c1 = r1.data.content;
    assert.equal(c1.people[0].slug, 'bs-le-thi-hoa');
    assert.deepEqual(c1.news.items.map((i) => i.slug), ['uu-dai-thang-muoi-hai', 'uu-dai-thang-muoi-hai-2'], 'tin trùng tên thì thêm -2');
    assert.deepEqual(c1.news.items.map((i) => i.id), [1, 2]);
    assert.equal(c1.services.meta[kham.id].slug, 'kham-noi-thu-pk');
    // trùng slug trong cùng loại -> 400; khác loại thì được
    const dup = JSON.parse(JSON.stringify(c1)); dup.news.items[1].slug = dup.news.items[0].slug;
    const rd = await save(t.admin, dup);
    assert.equal(rd.status, 400); assert.match(rd.data.error, /trùng/);
    // đổi slug: slug cũ nằm trong old; đổi tiếp thì giữ cả hai
    const ch = JSON.parse(JSON.stringify(c1)); ch.services.meta[kham.id].slug = 'Khám Tổng Quát';
    const r2 = await save(t.admin, ch);
    assert.equal(r2.data.content.services.meta[kham.id].slug, 'kham-tong-quat', 'slug được chuẩn hóa');
    assert.deepEqual(r2.data.content.services.meta[kham.id].old, ['kham-noi-thu-pk']);
    const ch2 = JSON.parse(JSON.stringify(r2.data.content)); ch2.services.meta[kham.id].slug = 'kham-moi';
    assert.deepEqual((await save(t.admin, ch2)).data.content.services.meta[kham.id].old, ['kham-noi-thu-pk', 'kham-tong-quat']);
    // tin theo mã: đổi slug tin giữ liên kết theo id
    const ch3 = JSON.parse(JSON.stringify(c1)); ch3.news.items.reverse();
    ch3.news.items[0].slug = 'tin-hai';
    assert.deepEqual((await save(t.admin, ch3)).data.content.news.items.find((i) => i.id === 2).old, ['uu-dai-thang-muoi-hai-2']);
    // mã xác minh Google + liên kết mạng xã hội
    for (const bad of ['abc', 'có dấu cách và ký tự lạ !!!!', '<script>x</script>1234567890']) assert.equal((await save(t.admin, base({ google_verify: bad }))).status, 400, bad);
    const ok = await save(t.admin, base({ google_verify: '<meta name="google-site-verification" content="aBcD1234_-xYzAbCdEf" />', same_as: ['https://www.facebook.com/phongkham'] }));
    assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.content.google_verify, 'aBcD1234_-xYzAbCdEf');
    for (const u of ['http://facebook.com/x', 'javascript:alert(1)', 'https://']) assert.equal((await save(t.admin, base({ same_as: [u] }))).status, 400, u);
    // tiêu đề / mô tả SEO bị cắt theo giới hạn
    const seo = await save(t.admin, base({ seo: { '': { title: 'T'.repeat(200), description: 'D'.repeat(400), noindex: true } } }));
    assert.equal(seo.data.content.seo[''].title.length, 70); assert.equal(seo.data.content.seo[''].description.length, 160); assert.equal(seo.data.content.seo[''].noindex, true);
    assert.equal((await save(t.admin, base({ seo: { '': { image: 9999 } } }))).status, 400, 'ảnh chia sẻ phải có trong thư viện');
  } finally { await t.stop(); }
});

test('site: trang con công khai qua nền tảng (200 / 404, nội dung dựng sẵn, JSON-LD, verify, noindex, 301 slug cũ, sitemap + lastmod, ảnh cần đồng ý)', async () => {
  const { createPlatform } = require('../core/platform');
  const web = tmp('sitepk9-web-');
  fs.writeFileSync(path.join(web, 'site.html'), '<!doctype html><html><head><meta charset="utf-8">\n<!--SITE_HEAD-->\n</head><body><div id="root"><!--SITE_BODY--></div></body></html>');
  const p = createPlatform({ dataDir: tmp('sitepk9-data-'), webDir: web, publicDir: '', log: () => {} });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', r));
  const base_ = `http://127.0.0.1:${p.server.address().port}`;
  const jar = {};
  const call = async (method, url, body) => {
    const res = await fetch(base_ + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie: jar.c || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie?.()[0]; if (sc) jar.c = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, headers: res.headers, data: type.includes('json') ? await res.json() : await res.text() };
  };
  const get = (u) => call('GET', u);
  const api = (m, u, b) => call(m, u + (u.includes('?') ? '&' : '?') + 'clinic=PKS', b);
  const ldOf = (html) => { const m = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html); assert.ok(m, 'có JSON-LD'); assert.equal((html.match(/<\/script>/g) || []).length, 1); return JSON.parse(m[1]); };
  const types = (ld) => [].concat(ld).map((x) => x['@type']);
  try {
    p.createTenant({ code: 'PKS', name: 'Phòng khám Sao Mai', plan_code: 'pro', owner_username: 'chu_s', owner_password: 'Passw0rd123' }, null, '127.0.0.1');
    const login = await call('POST', '/api/auth/login?clinic=PKS', { username: 'chu_s', password: 'Passw0rd123' });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    if (login.data.must_change_password) assert.equal((await call('POST', '/api/auth/password?clinic=PKS', { old_password: 'Passw0rd123', new_password: 'MatKhau2026chu' })).status, 200);
    const dpa = (await call('GET', '/api/sub/dpa?clinic=PKS')).data;
    assert.equal((await call('POST', '/api/sub/dpa/accept?clinic=PKS', { version: dpa.document.version, agree: true })).status, 200);
    p.tenants.withTenantDb('PKS', (db) => {
      db.run("INSERT INTO services(code, name, category, price) VALUES ('K1','Khám nội','exam',120000), ('S1','Siêu âm bụng','imaging',200000)");
      db.run("UPDATE branches SET address = '5 Lê Lợi, Huế', phone = '0234123456' WHERE id = 1");
      db.run("UPDATE users SET practice_license_no = 'CCHN-9', full_name = 'BS. Trần Thị Bình' WHERE username = 'chu_s'");
    });
    const st = (await api('GET', '/api/site/state')).data;
    const kham = st.options.services.find((s) => s.name === 'Khám nội'), echo = st.options.services.find((s) => s.name === 'Siêu âm bụng');
    const me = st.options.people[0];
    const photo = await api('POST', '/api/site/media', { kind: 'photo', alt: 'Ảnh BS Bình', data_url: dataUrl(JPG, 'image/jpeg') });
    const nimg = await api('POST', '/api/site/media', { kind: 'other', alt: 'Ảnh tin', data_url: dataUrl(PNG, 'image/png') });
    assert.equal(photo.status, 200); assert.equal(nimg.status, 200);
    const draft = (over = {}) => base({
      name: 'Phòng khám Sao Mai', google_verify: 'aBcD1234_-xYzAbCdEf', same_as: ['https://www.facebook.com/saomai'],
      seo: { '': { title: 'Sao Mai - khám tại Huế', description: 'Phòng khám Sao Mai ở Huế.' } },
      services: { hide_categories: [], hide_ids: [], meta: { [kham.id]: { slug: 'kham-noi-tong-quat', intro: 'Khám **nội** tổng quát.\n\n<script>alert(1)</script>', meta_desc: 'Khám nội có giá công khai.' } } },
      people: [{ user_id: me.user_id, show: true, specialty: 'Nội tổng quát', bio: 'Kinh nghiệm lâu năm.', photo: photo.data.id, photo_consent: false, slug: 'bs-binh' }],
      news: { enabled: true, ad_cert_no: '99/XN-SYT', ad_cert_date: today(), items: [{ title: 'Ưu đãi cuối năm', date: '2026-12-01', body: '## Nội dung\n\nGiảm **10%** phí khám.\n\n![x](/etc/passwd) <img src=x onerror=alert(1)>', image: nimg.data.id, slug: 'uu-dai-cuoi-nam' }] }, ...over });
    const put = async (c) => { const r = await api('PUT', '/api/site/draft', { content: c }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.content; };
    const publish = async () => { const r = await api('POST', '/api/site/publish', {}); assert.equal(r.status, 200, JSON.stringify(r.data)); };

    let c = await put(draft()); await publish();
    assert.equal(c.services.meta[echo.id].slug, 'siêu âm bụng'.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ /g, '-'), 'dịch vụ không khai slug được tự sinh');

    // trang con 200: dịch vụ
    const dv = await get('/pk/PKS/dich-vu/kham-noi-tong-quat');
    assert.equal(dv.status, 200); assert.match(dv.data, /<title>Khám nội - Phòng khám Sao Mai<\/title>/);
    assert.match(dv.data, /<h1>Khám nội<\/h1>/); assert.match(dv.data, /120\.000 ₫/); assert.match(dv.data, /<strong>nội<\/strong>/, 'giới thiệu qua md');
    assert.ok(!dv.data.includes('<script>alert(1)'), 'HTML thô trong Markdown bị thoát');
    assert.match(dv.data, /Địa chỉ và giờ làm việc/); assert.match(dv.data, /5 Lê Lợi, Huế/); assert.match(dv.data, /0234123456/); assert.match(dv.data, /Mo-Sa|Thứ 2 - Thứ 7/);
    assert.match(dv.data, /<link rel="canonical" href="http:\/\/127\.0\.0\.1:\d+\/pk\/PKS\/dich-vu\/kham-noi-tong-quat">/);
    const ldDv = ldOf(dv.data); assert.deepEqual(types(ldDv), ['Service', 'BreadcrumbList']);
    assert.equal(ldDv[0].offers['@type'], 'Offer'); assert.equal(ldDv[0].offers.price, 120000); assert.equal(ldDv[0].offers.priceCurrency, 'VND');
    assert.equal(ldDv[1].itemListElement.length, 3);
    assert.ok(!/google-site-verification/.test(dv.data), 'mã xác minh chỉ ở trang chủ');
    assert.equal((await get('/pk/PKS/dich-vu/' + c.services.meta[echo.id].slug)).status, 200, 'slug tự sinh');
    assert.equal((await get('/pk/PKS/dich-vu/khong-co')).status, 404);
    assert.equal((await get('/pk/PKS/dich-vu/constructor')).status, 404, 'không tra được thuộc tính hệ thống');
    assert.equal((await get('/pk/PKS/lien-he/x')).status, 404);

    // trang chủ: tên, menu trang con, verify, sameAs, priceRange
    const home = await get('/pk/PKS');
    assert.match(home.data, /<title>Sao Mai - khám tại Huế<\/title>/); assert.match(home.data, /<meta name="google-site-verification" content="aBcD1234_-xYzAbCdEf">/);
    assert.match(home.data, /class="sx-ssr"/); assert.match(home.data, /href="\/pk\/PKS\/dich-vu\/kham-noi-tong-quat"/); assert.match(home.data, /href="\/pk\/PKS\/tin"/);
    const ldHome = ldOf(home.data);
    assert.equal(ldHome['@type'], 'MedicalClinic'); assert.deepEqual(ldHome.sameAs, ['https://www.facebook.com/saomai']); assert.match(ldHome.priceRange, /^\d+ - \d+ VND$/); assert.deepEqual(ldHome.medicalSpecialty, ['Nội tổng quát']);

    // người hành nghề: chưa đồng ý thì không hiện ảnh (trang, og:image, JSON-LD, tải ảnh)
    const bs = await get('/pk/PKS/bac-si/bs-binh');
    assert.equal(bs.status, 200); assert.match(bs.data, /BS\. Trần Thị Bình/); assert.match(bs.data, /CCHN-9/);
    const ldBs = ldOf(bs.data); assert.deepEqual(types(ldBs), ['Physician', 'BreadcrumbList']); assert.equal(ldBs[0].worksFor['@type'], 'MedicalClinic');
    assert.ok(!('image' in ldBs[0]) && !bs.data.includes('og:image'), 'chưa đồng ý: không ảnh');
    assert.equal((await get(`/api/public/site/media/${photo.data.id}?clinic=PKS`)).status, 404);
    c = await put(draft({ people: [{ ...c.people[0], photo_consent: true }] })); await publish();
    const bs2 = await get('/pk/PKS/bac-si/bs-binh');
    assert.match(bs2.data, new RegExp(`og:image" content="http://127\\.0\\.0\\.1:\\d+/api/public/site/media/${photo.data.id}\\?clinic=PKS"`));
    assert.ok(ldOf(bs2.data)[0].image, 'đã đồng ý: có ảnh');

    // tin
    const tl = await get('/pk/PKS/tin'); assert.equal(tl.status, 200); assert.match(tl.data, /Ưu đãi cuối năm/);
    const tn = await get('/pk/PKS/tin/uu-dai-cuoi-nam');
    assert.equal(tn.status, 200); assert.match(tn.data, /og:type" content="article"/); assert.match(tn.data, /article:published_time" content="2026-12-01"/);
    assert.match(tn.data, /<h2[^>]*>Nội dung<\/h2>/); assert.match(tn.data, /<strong>10%<\/strong>/); assert.match(tn.data, /99\/XN-SYT/);
    assert.ok(!tn.data.includes('<img src=x') && !tn.data.includes('/etc/passwd"'), 'không chèn ảnh / HTML thô từ nội dung');
    const ldTn = ldOf(tn.data); assert.deepEqual(types(ldTn), ['NewsArticle', 'BreadcrumbList']); assert.equal(ldTn[0].datePublished, '2026-12-01'); assert.ok(ldTn[0].dateModified);
    assert.equal((await get(`/api/public/site/media/${nimg.data.id}?clinic=PKS`)).status, 200, 'ảnh của tin hiện công khai');

    // bản nháp chưa xuất bản không lộ
    await put(draft({ services: { hide_categories: [], hide_ids: [], meta: { [kham.id]: { slug: 'kham-noi-tong-quat', intro: 'CHI-LA-BAN-NHAP', meta_desc: '' } } },
      news: { enabled: true, ad_cert_no: '99/XN-SYT', ad_cert_date: today(), items: [{ title: 'TIN-NHAP-RIENG', body: 'x', date: '2026-12-02', slug: 'tin-nhap' }] } }));
    for (const u of ['/pk/PKS/dich-vu/kham-noi-tong-quat', '/pk/PKS', '/pk/PKS/tin']) assert.ok(!/CHI-LA-BAN-NHAP|TIN-NHAP-RIENG/.test((await get(u)).data), 'không lộ nháp ' + u);
    assert.equal((await get('/pk/PKS/tin/tin-nhap')).status, 404);
    await put(draft());

    // đổi slug -> 301 từ địa chỉ cũ, chỉ tới trang còn tồn tại
    const mod = (fn) => { const x = JSON.parse(JSON.stringify(c)); fn(x); return x; };
    c = await put(mod((x) => { x.services.meta[kham.id].slug = 'kham-noi-moi'; x.people[0].slug = 'bs-binh-moi'; x.news.items[0].slug = 'uu-dai-2027'; }));
    await publish();
    for (const [from, to] of [['/pk/PKS/dich-vu/kham-noi-tong-quat', '/pk/PKS/dich-vu/kham-noi-moi'], ['/pk/PKS/bac-si/bs-binh', '/pk/PKS/bac-si/bs-binh-moi'], ['/pk/PKS/tin/uu-dai-cuoi-nam', '/pk/PKS/tin/uu-dai-2027']]) {
      const r = await get(from); assert.equal(r.status, 301, from); assert.equal(r.headers.get('location'), to);
      assert.equal((await get(to)).status, 200, to);
    }
    // ẩn dịch vụ: địa chỉ cũ và mới đều 404 (không chuyển tới trang không còn)
    c = await put(mod((x) => { x.services.hide_ids = [kham.id]; })); await publish();
    for (const u of ['/pk/PKS/dich-vu/kham-noi-tong-quat', '/pk/PKS/dich-vu/kham-noi-moi']) assert.equal((await get(u)).status, 404, u);

    // noindex theo trang: thẻ robots + X-Robots-Tag, trang con theo trang danh sách; ra khỏi sitemap
    c = await put(mod((x) => { x.seo['bac-si'].noindex = true; })); await publish();
    const ni = await get('/pk/PKS/bac-si/bs-binh');
    assert.equal(ni.status, 301);
    const ni2 = await get('/pk/PKS/bac-si/bs-binh-moi');
    assert.equal(ni2.status, 200); assert.match(ni2.data, /<meta name="robots" content="noindex">/); assert.equal(ni2.headers.get('x-robots-tag'), 'noindex');
    assert.ok(!/<meta name="robots"/.test((await get('/pk/PKS')).data));

    // sitemap: có trang con và lastmod (giờ xuất bản); noindex thì không có
    const sm = (await get('/sitemap.xml')).data;
    assert.match(sm, /<loc>http:\/\/127\.0\.0\.1:\d+\/pk\/PKS\/tin\/uu-dai-2027<\/loc><lastmod>\d{4}-\d{2}-\d{2}T[\d:.]+Z<\/lastmod>/);
    assert.match(sm, /\/pk\/PKS\/dich-vu\/sieu-am-bung<\/loc><lastmod>/);
    assert.match(sm, /\/pk\/PKS<\/loc><lastmod>/);
    assert.ok(!sm.includes('/pk/PKS/bac-si'), 'trang noindex không vào sitemap');
    assert.ok(!sm.includes('kham-noi-moi'), 'dịch vụ ẩn không vào sitemap');

    // gỡ xuất bản: mọi trang con, kể cả địa chỉ cũ, 404
    assert.equal((await api('POST', '/api/site/unpublish', {})).status, 200);
    for (const u of ['/pk/PKS/dich-vu/sieu-am-bung', '/pk/PKS/tin/uu-dai-2027', '/pk/PKS/tin/uu-dai-cuoi-nam']) assert.equal((await get(u)).status, 404, u);
  } finally { await new Promise((r) => { p.server.close(() => { p.close(); r(); }); p.server.closeAllConnections?.(); }); }
});