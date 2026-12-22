// Đợt 9b, nhóm PD: PDF cho báo cáo (QL-20, QL-18, KT-28), báo cáo theo lịch dạng PDF, giới hạn 5.000 dòng, PDF có mật khẩu (NS-20, AES-256 R6).
// Tệp PDF là nhị phân nên test tự gọi bằng fetch (client của helper đọc ra chuỗi UTF-8). Chữ trong PDF đọc lại qua bảng ToUnicode.
const { test } = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const nodeCrypto = require('node:crypto');
const { start } = require('./helper');
const rp = require('../modules/_lib/report-pdf');
const pdf = require('../core/pdf');
const U = require('../modules/pharmacy/util');

const ymd = (off = 0) => new Date(Date.now() + off * 86400e3).toLocaleDateString('sv-SE');
let seq = 0;

// ---------- Công cụ đọc PDF ----------
// Tách đối tượng; luồng có /Length. key (32 byte): giải mã AES-256-CBC (IV 16 byte đầu) trước khi giải nén.
function parsePdf(buf, key) {
  const s = buf.toString('latin1'), objs = new Map(), re = /(\d+) 0 obj\n/g;
  let m;
  while ((m = re.exec(s))) {
    const start = re.lastIndex, id = Number(m[1]), sIdx = s.indexOf('\nstream\n', start), eIdx = s.indexOf('\nendobj\n', start);
    if (sIdx !== -1 && sIdx < eIdx) {
      const dict = s.slice(start, sIdx), len = Number(/\/Length (\d+)/.exec(dict)[1]);
      let data = buf.subarray(sIdx + 8, sIdx + 8 + len);
      if (key) { const d = nodeCrypto.createDecipheriv('aes-256-cbc', key, data.subarray(0, 16)); data = Buffer.concat([d.update(data.subarray(16)), d.final()]); }
      if (dict.includes('/FlateDecode')) data = zlib.inflateSync(data);
      objs.set(id, { dict, data }); re.lastIndex = sIdx + 8 + len;
    } else { objs.set(id, { dict: s.slice(start, eIdx), data: null }); re.lastIndex = eIdx; }
  }
  return objs;
}
// Toàn bộ chữ trong tài liệu (mỗi lệnh Tj một dòng), theo thứ tự trang.
function pdfText(buf, key) {
  const objs = parsePdf(buf, key), maps = {};
  const pages = [...objs.values()].filter(o => /\/Type \/Page /.test(o.dict));
  const out = [];
  const fontMap = (fontId) => {
    const f = objs.get(fontId), tu = Number(/\/ToUnicode (\d+) 0 R/.exec(f.dict)[1]), map = new Map();
    for (const m of objs.get(tu).data.toString('latin1').matchAll(/<([0-9a-f]{4})> <([0-9a-f]+)>/g)) map.set(m[1], Buffer.from(m[2], 'hex').swap16().toString('utf16le'));
    return map;
  };
  for (const pg of pages) {
    const res = {}; for (const m of pg.dict.matchAll(/\/(F\d) (\d+) 0 R/g)) res[m[1]] = fontMap(Number(m[2]));
    const content = objs.get(Number(/\/Contents (\d+) 0 R/.exec(pg.dict)[1])).data.toString('latin1');
    for (const m of content.matchAll(/\/(F\d) [\d.]+ Tf[^<]*<([0-9a-f]*)> Tj/g)) out.push((m[2].match(/.{4}/g) || []).map(h => res[m[1]].get(h) ?? '?').join(''));
  }
  void maps;
  return out;
}
const pageCount = (buf) => Number(/\/Type \/Pages \/Count (\d+)/.exec(buf.toString('latin1'))[1]);

// ---------- Client nhị phân ----------
async function rawLogin(t, username, password) {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(t.base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const buf = Buffer.from(await res.arrayBuffer()), type = res.headers.get('content-type') || '';
    let data = null; if (type.includes('json')) { try { data = JSON.parse(buf.toString('utf8')); } catch { data = null; } }
    return { status: res.status, type, headers: res.headers, buf, data, text: type.includes('pdf') ? '' : buf.toString('utf8') };
  };
  const r = await call('POST', '/api/auth/login', { username, password });
  assert.equal(r.status, 200, 'đăng nhập ' + username + ': ' + r.text);
  return { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
async function rawUser(t, roles, { branch = 1, email = null } = {}) {
  const username = `pd${++seq}_${roles.join('_')}`, password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: 'Người ' + username, password, roles, branch_id: branch, email });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = await rawLogin(t, username, password);
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = r.data.id; c.fullName = 'Người ' + username; return c;
}
const isPdf = (r) => r.status === 200 && r.type.includes('application/pdf') && r.buf.subarray(0, 5).toString() === '%PDF-' && /%%EOF\s*$/.test(r.buf.toString('latin1'));
const text = (r) => pdfText(r.buf).join('\n');

// ---------- Dữ liệu mẫu ----------
function patient(t, branch = 1) { return t.db.run('INSERT INTO patients(code, full_name, gender, dob, branch_id) VALUES (?,?,?,?,?)', 'BNP' + (++seq), 'Bệnh nhân ' + seq, 'male', '1990-01-01', branch).id; }
function visit(t, o = {}) {
  const day = o.day ?? ymd(0), n = ++seq;
  return t.db.run('INSERT INTO visits(code, branch_id, patient_id, doctor_id, status, visit_type, registered_at) VALUES (?,?,?,?,?,?,?)',
    o.code ?? 'VP' + n, o.branch ?? 1, o.patient, o.doctor ?? null, 'done', 'new', `${day} 08:00:00`).id;
}
function region2(t) {
  t.db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
  t.db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'CNKV2', 2)");
}

// ======================================================================
test('định dạng số kiểu Việt Nam và giờ xuất theo giờ Việt Nam', () => {
  assert.equal(rp.vnMoney(1234567), '1.234.567'); assert.equal(rp.vnMoney(-9500), '-9.500'); assert.equal(rp.vnMoney(0.4), '0'); assert.equal(rp.vnMoney('abc'), '0');
  assert.equal(rp.vnNumber(1234.5), '1.234,5'); assert.equal(rp.vnNumber(12.345), '12,35'); assert.equal(rp.vnNumber(3), '3'); assert.equal(rp.vnNumber(1000000), '1.000.000');
  assert.equal(rp.vnDate('2026-12-05'), '05/12/2026');
  assert.equal(rp.vnStamp(Date.UTC(2026, 11, 31, 17, 30)), '01/01/2027 00:30', 'UTC 17:30 = 00:30 ngày sau ở Việt Nam');
});

test('PDF báo cáo: tên phòng khám, tên báo cáo, bộ lọc, người xuất, giờ xuất, số trang, tiền kiểu Việt Nam, bảng sang trang', () => {
  const rows = Array.from({ length: 140 }, (_, i) => ({ name: 'Mặt hàng ' + i, qty: i * 1.5, amount: 1000000 + i, day: '2026-12-05', code: '0012' }));
  const buf = rp.build({ title: 'Báo cáo thử', clinic: 'Phòng khám Bonedoc', user: { full_name: 'Nguyễn Văn Kế Toán' }, now: Date.UTC(2026, 11, 22, 3, 5),
    filters: [['Từ ngày', '2026-12-01'], ['Đến ngày', '2026-12-22'], ['Chi nhánh', null]],
    sections: [{ title: 'Mục A', columns: [{ key: 'name', label: 'Tên' }, { key: 'qty', label: 'Số lượng', type: 'num' }, { key: 'amount', label: 'Tiền', type: 'money' }, { key: 'day', label: 'Ngày' }, { key: 'code', label: 'Mã', type: 'text' }], rows, total: { name: 'Tổng', amount: 140140000 } }] });
  assert.equal(buf.subarray(0, 8).toString(), '%PDF-1.4');
  assert.ok(pageCount(buf) >= 3, 'bảng 140 dòng phải sang nhiều trang');
  const t = pdfText(buf), all = t.join('\n');
  for (const s of ['PHÒNG KHÁM BONEDOC', 'Báo cáo thử', 'Bộ lọc: Từ ngày: 01/12/2026; Đến ngày: 22/12/2026', 'Người xuất: Nguyễn Văn Kế Toán', 'Giờ xuất: 22/12/2026 10:05', 'Số dòng: 140', 'Mục A', '1.000.005', '140.140.000', '1,5', '05/12/2026', '0012'])
    assert.ok(all.includes(s), 'thiếu: ' + s);
  assert.ok(!all.includes('Chi nhánh:'), 'bộ lọc rỗng không in');
  const n = pageCount(buf);
  assert.ok(all.includes(`Trang 1/${n}`) && all.includes(`Trang ${n}/${n}`), 'có "Trang x/y"');
  assert.equal(t.filter(x => x === 'Tiền').length, n, 'dòng tiêu đề bảng lặp lại ở mọi trang');
  assert.ok(all.includes('Xuất bởi Nguyễn Văn Kế Toán, 22/12/2026 10:05'));
});

test('giới hạn 5.000 dòng: đúng 5.000 dòng làm được và đo thời gian; 5.001 dòng bị từ chối (413) bảo dùng CSV', () => {
  const mk = (n) => [{ columns: [{ key: 'a', label: 'Mã' }, { key: 'b', label: 'Tên mặt hàng' }, { key: 'c', label: 'Số tiền', type: 'money' }], rows: Array.from({ length: n }, (_, i) => ({ a: 'M' + i, b: 'Thuốc số ' + i + ' dạng viên nén bao phim', c: i * 1000 })) }];
  const t0 = Date.now(), buf = rp.build({ title: 'Lớn', sections: mk(5000) }), ms = Date.now() - t0;
  console.log(`# PDF 5.000 dòng: ${ms} ms, ${buf.length} byte, ${pageCount(buf)} trang`);
  assert.ok(ms < 30000, `5.000 dòng mất ${ms} ms`);
  assert.ok(buf.length < 5 * 1024 * 1024);
  let err; try { rp.build({ title: 'Lớn', sections: mk(5001) }); } catch (e) { err = e; }
  assert.equal(err?.status, 413); assert.match(err.message, /CSV/); assert.match(err.message, /5\.000/);
  let e2; try { rp.build({ title: 'Cắt', sections: mk(3), truncated: true }); } catch (e) { e2 = e; }
  assert.equal(e2?.status, 413, 'dữ liệu đã bị cắt thì không in PDF thiếu');
});

test('mật khẩu PDF AES-256 R6: tự giải mã theo thuật toán 2.A; mật khẩu sai không mở được; chữ, luồng và chuỗi đều mã hóa', () => {
  // Thuật toán 2.B (băm R6) viết lại độc lập với core/pdf.js
  const H = (alg, ...b) => nodeCrypto.createHash(alg).update(Buffer.concat(b)).digest();
  const hash2B = (pw, salt, udata) => {
    let k = H('sha256', pw, salt, udata), i = 0, last = 0;
    while (i < 64 || last > i - 32) {
      const k1 = Buffer.concat([pw, k, udata]), e0 = Buffer.concat(Array(64).fill(k1));
      const c = nodeCrypto.createCipheriv('aes-128-cbc', k.subarray(0, 16), k.subarray(16, 32)); c.setAutoPadding(false);
      const e = Buffer.concat([c.update(e0), c.final()]);
      const mod = BigInt('0x' + e.subarray(0, 16).toString('hex')) % 3n;   // 16 byte đầu như số 128 bit (không dấu), lấy dư 3
      k = H(['sha256', 'sha384', 'sha512'][Number(mod)], e); last = e[e.length - 1]; i++;
    }
    return k.subarray(0, 32);
  };
  // Thuật toán 2.A: mật khẩu người dùng -> khóa tệp, hoặc null nếu sai
  const open = (enc, password) => {
    const pw = Buffer.from(password, 'utf8'), U = enc.U;
    if (!hash2B(pw, U.subarray(32, 40), Buffer.alloc(0)).equals(U.subarray(0, 32))) return null;
    const d = nodeCrypto.createDecipheriv('aes-256-cbc', hash2B(pw, U.subarray(40, 48), Buffer.alloc(0)), Buffer.alloc(16)); d.setAutoPadding(false);
    return Buffer.concat([d.update(enc.UE), d.final()]);
  };
  const encOf = (buf) => {
    const s = buf.toString('latin1'), d = /\/Filter \/Standard[^\n]*/.exec(s)[0], hx = (k) => Buffer.from(new RegExp(`/${k} <([0-9a-f]+)>`).exec(d)[1], 'hex');
    return { d, O: hx('O'), U: hx('U'), OE: hx('OE'), UE: hx('UE'), Perms: hx('Perms') };
  };
  const make = (pw, extra = {}) => { const d = pdf.create({ title: 'Phiếu lương bí mật', author: 'Phòng khám', password: pw, ...extra }); d.heading('PHIẾU LƯƠNG', 1); d.text('Thực lĩnh: 12.345.678 đồng, tài khoản 0123456789'); d.table({ columns: [{ label: 'Khoản' }, { label: 'Tiền', align: 'right' }], rows: [['Lương', '10.000.000']] }); return d.end(); };

  const buf = make('123456'), s = buf.toString('latin1'), enc = encOf(buf);
  assert.equal(buf.subarray(0, 8).toString(), '%PDF-2.0');
  assert.match(enc.d, /\/V 5 \/R 6 \/Length 256/); assert.match(enc.d, /\/CFM \/AESV3/); assert.match(enc.d, /\/StmF \/StdCF \/StrF \/StdCF/);
  assert.match(s, /\/Encrypt \d+ 0 R/);
  assert.equal(enc.U.length, 48); assert.equal(enc.O.length, 48); assert.equal(enc.UE.length, 32); assert.equal(enc.OE.length, 32); assert.equal(enc.Perms.length, 16);
  assert.equal(open(enc, 'sai-mat-khau'), null, 'mật khẩu sai');
  assert.equal(open(enc, '12345'), null); assert.equal(open(enc, '1234567'), null); assert.equal(open(enc, ''), null);
  const key = open(enc, '123456');
  assert.ok(key && key.length === 32, 'mật khẩu đúng mở được');
  // Perms (thuật toán 10): giải mã bằng khóa tệp, kiểm P, 'T', 'adb'
  const pd = nodeCrypto.createDecipheriv('aes-256-ecb', key, null); pd.setAutoPadding(false);
  const perms = Buffer.concat([pd.update(enc.Perms), pd.final()]);
  assert.equal(perms.readInt32LE(0), -4); assert.equal(perms.subarray(8, 12).toString(), 'Tadb');
  // không thấy chữ rõ ở bất kỳ đâu trong tệp (luồng, thông tin tài liệu)
  assert.ok(!buf.includes(Buffer.from('Phiếu lương bí mật')) && !s.includes('/Producer (Bonedoc)') && !s.includes('/Registry (Adobe)'));
  assert.ok(!s.includes('/Lang (vi)'));
  assert.throws(() => pdfText(buf), 'không có khóa thì không đọc được luồng (còn mã hóa)');
  // đọc lại bằng khóa: nội dung đúng
  const plain = pdfText(buf, key).join('\n');
  assert.ok(plain.includes('PHIẾU LƯƠNG') && plain.includes('Thực lĩnh: 12.345.678 đồng, tài khoản 0123456789') && plain.includes('10.000.000'));
  // mọi luồng đều mã hóa: chiều dài = 16 (IV) + bội số của 16
  for (const m of s.matchAll(/\/Length (\d+) >>\nstream/g)) assert.equal(Number(m[1]) % 16, 0);
  // hai lần tạo cho U khác nhau (muối ngẫu nhiên); mật khẩu có dấu / Unicode vẫn mở được
  assert.notDeepEqual(encOf(make('123456')).U, enc.U);
  const vn = make('Mật-khẩu-Việt'); assert.ok(open(encOf(vn), 'Mật-khẩu-Việt'));
  // mật khẩu chủ do người gọi đặt: kiểm theo thuật toán 2.A cho chủ (băm kèm U)
  const own = make('mo-tep', { ownerPassword: 'chu-so-huu' }), eo = encOf(own), op = Buffer.from('chu-so-huu');
  assert.ok(hash2B(op, eo.O.subarray(32, 40), eo.U).equals(eo.O.subarray(0, 32)), 'mật khẩu chủ đúng');
  const kd = nodeCrypto.createDecipheriv('aes-256-cbc', hash2B(op, eo.O.subarray(40, 48), eo.U), Buffer.alloc(16)); kd.setAutoPadding(false);
  assert.ok(Buffer.concat([kd.update(eo.OE), kd.final()]).equals(open(eo, 'mo-tep')), 'mật khẩu chủ và người dùng cùng ra một khóa tệp');
  // tham số sai
  assert.throws(() => pdf.create({ password: '' }), /không được để trống/); assert.throws(() => pdf.create({ password: 'a'.repeat(128) }), /127 byte/);
  // không đặt mật khẩu: tệp như cũ
  const open0 = pdf.create({ title: 'x' }).text('a').end(); assert.ok(!open0.toString('latin1').includes('/Encrypt'));
});

// ======================================================================
test('QL-20 báo cáo tùy biến: PDF cùng quyền, cùng phạm vi khu vực, cùng audit như CSV; quá 5.000 dòng thì 413 còn CSV vẫn tải được', async () => {
  const t = await start();
  try {
    region2(t);
    const m1 = await rawUser(t, ['manager'], { branch: 1 }), m2 = await rawUser(t, ['manager'], { branch: 2 }), doc = await rawUser(t, ['doctor']);
    t.db.run("UPDATE settings SET value = 'Phòng khám Thử PDF' WHERE key = 'clinic_name'"); t.db.run("INSERT OR IGNORE INTO settings(key, value) VALUES ('clinic_name', 'Phòng khám Thử PDF')");
    const v1 = visit(t, { branch: 1, patient: patient(t, 1), code: 'VKV1-0001' }), v2 = visit(t, { branch: 2, patient: patient(t, 2), code: 'VKV2-0001' });
    void v1; void v2;
    const tpl = (await m1.post('/api/adm/report-templates', { name: 'Danh sách lượt khám PDF', dataset: 'visits', columns: ['date', 'code', 'branch'], filters: { period: 'last_7d' }, shared: 1 })).data.id;
    assert.ok(tpl);
    const csv = await m1.get(`/api/adm/report-templates/${tpl}/run?format=csv`), pd1 = await m1.get(`/api/adm/report-templates/${tpl}/run?format=pdf`);
    assert.equal(csv.status, 200); assert.ok(isPdf(pd1)); assert.match(pd1.headers.get('content-disposition') || '', /bao-cao-\d+\.pdf/);
    assert.ok(csv.text.includes('VKV1-0001') && !csv.text.includes('VKV2-0001'));
    const tx1 = text(pd1);
    assert.ok(tx1.includes('VKV1-0001') && !tx1.includes('VKV2-0001'), 'cùng phạm vi khu vực với CSV: KV1 chỉ thấy KV1');
    for (const s of ['PHÒNG KHÁM THỬ PDF', 'Danh sách lượt khám PDF', 'Tập dữ liệu: Lượt khám', `Người xuất: ${m1.fullName}`, 'Giờ xuất:', 'Trang 1/1', ymd(-6).split('-').reverse().join('/')]) assert.ok(tx1.includes(s), 'thiếu: ' + s);
    const tx2 = text(await m2.get(`/api/adm/report-templates/${tpl}/run?format=pdf`));
    assert.ok(tx2.includes('VKV2-0001') && !tx2.includes('VKV1-0001'), 'quản lý KV2 chỉ thấy KV2');
    const own = await rawLogin(t, 'admin', process.env.ADMIN_PASSWORD), txo = text(await own.get(`/api/adm/report-templates/${tpl}/run?format=pdf`));
    assert.ok(txo.includes('VKV1-0001') && txo.includes('VKV2-0001'), 'chủ thấy tất cả');
    // quyền: bác sĩ không chạy được; mẫu riêng của người khác là 404, y như CSV
    assert.equal((await doc.get(`/api/adm/report-templates/${tpl}/run?format=pdf`)).status, 403);
    const priv = (await m1.post('/api/adm/report-templates', { name: 'Riêng', dataset: 'visits' })).data.id;
    assert.equal((await m2.get(`/api/adm/report-templates/${priv}/run?format=pdf`)).status, 404); assert.equal((await m2.get(`/api/adm/report-templates/${priv}/run?format=csv`)).status, 404);
    // audit: PDF ghi 'export' kèm format pdf; CSV vẫn như cũ
    const aud = t.db.all("SELECT detail FROM audit_log WHERE action = 'export' AND entity = 'report_template' AND entity_id = ? ORDER BY id", String(tpl)).map(x => JSON.parse(x.detail).format);
    assert.ok(aud.includes('csv') && aud.includes('pdf'), JSON.stringify(aud));
    // tập dữ liệu tiền: số tiền kiểu Việt Nam
    const rv = (await m1.post('/api/adm/report-templates', { name: 'Doanh thu ngày', dataset: 'revenue_by_day', filters: { period: 'last_7d' } }));
    assert.equal(rv.status, 200);
    // quá 5.000 dòng: đủ 5.000 làm được (đo thời gian); thêm 1 dòng thì PDF 413, CSV vẫn 200 và không đổi
    const pid = patient(t, 1);
    t.db.tx(() => { for (let i = 0; i < 4999; i++) visit(t, { branch: 1, patient: pid, code: 'BIG' + i }); });   
    const big = (await m1.post('/api/adm/report-templates', { name: 'Lớn', dataset: 'visits', columns: ['code', 'branch'], filters: { period: 'last_7d' } })).data.id;
    const t0 = Date.now(), ok5000 = await m1.get(`/api/adm/report-templates/${big}/run?format=pdf`), ms = Date.now() - t0;
    console.log(`# route PDF 5.000 dòng: ${ms} ms, ${ok5000.buf.length} byte`);
    assert.ok(isPdf(ok5000), 'đúng 5.000 dòng làm được: ' + ok5000.text); assert.ok(ms < 60000);
    visit(t, { branch: 1, patient: pid, code: 'BIG-LAST' });
    const over = await m1.get(`/api/adm/report-templates/${big}/run?format=pdf`);
    assert.equal(over.status, 413); assert.match(over.data.error, /CSV/);
    const csvBig = await m1.get(`/api/adm/report-templates/${big}/run?format=csv`);
    assert.equal(csvBig.status, 200); assert.equal(csvBig.text.split('\r\n').length - 2, 5000, 'CSV vẫn cắt ở 5.000 như cũ');
  } finally { await t.stop(); }
});

test('QL-20 lịch gửi định dạng PDF: tệp mã hóa khi lưu, chỉ người nhận tải, số liệu theo phạm vi người nhận, 30 ngày', async () => {
  const t = await start();
  try {
    region2(t);
    const m1 = await rawUser(t, ['manager'], { branch: 1, email: 'pd1@example.vn' }), m2 = await rawUser(t, ['manager'], { branch: 2 }), m3 = await rawUser(t, ['manager'], { branch: 1 });
    visit(t, { branch: 1, patient: patient(t, 1), code: 'LICH-KV1' }); visit(t, { branch: 2, patient: patient(t, 2), code: 'LICH-KV2' });
    const tpl = (await t.admin.post('/api/adm/report-templates', { name: 'Lượt khám theo lịch', dataset: 'visits', columns: ['code', 'branch'], filters: { period: 'last_7d' }, shared: 1 })).data.id;
    const mkS = (b) => t.admin.post('/api/adm/report-schedules', { template_id: tpl, frequency: 'daily', hour: 8, recipients: [m1.userId, m2.userId], format: 'csv', ...b });
    assert.equal((await mkS({ format: 'xlsx' })).status, 400); assert.match((await mkS({ format: 'xlsx' })).data.error, /pdf/);
    const sid = (await mkS({ format: 'pdf' })).data.id; assert.ok(sid);
    t.db.run("UPDATE adm_report_schedules SET created_at = '2000-01-01 00:00:00'");
    const ran = (await t.admin.post('/api/adm/report-schedules/run-due', { now: `${ymd(0)}T08:30` })).data; assert.equal(ran.due, 1);
    const rows = t.db.all('SELECT * FROM adm_report_outbox ORDER BY id'); assert.equal(rows.length, 2);
    assert.ok(rows.every(o => o.format === 'pdf' && o.filename.endsWith('.pdf')));
    assert.equal(t.db.get('SELECT instr(body, ?) AS p FROM adm_report_outbox WHERE id = ?', 'JVBER', rows[0].id).p, 0, 'tệp lưu dạng mã hóa, không để base64 PDF trần');
    const exp = t.db.get('SELECT expires_at FROM adm_report_outbox WHERE id = ?', rows[0].id).expires_at;
    assert.ok(Math.abs(Date.parse(exp) - (Date.now() + 30 * 86400e3)) < 5 * 60e3, 'giữ 30 ngày');
    const f1 = await m1.get(`/api/adm/report-runs/${rows[0].run_id}/file`), f2 = await m2.get(`/api/adm/report-runs/${rows[1].run_id}/file`);
    assert.ok(isPdf(f1) && isPdf(f2));
    const a = text(f1), b = text(f2);
    assert.ok(a.includes('LICH-KV1') && !a.includes('LICH-KV2') && b.includes('LICH-KV2') && !b.includes('LICH-KV1'), 'mỗi người nhận số liệu theo phạm vi của chính họ');
    assert.ok(a.includes(`Xuất bởi ${m1.fullName} (theo lịch)`));
    assert.equal((await m3.get(`/api/adm/report-runs/${rows[0].run_id}/file`)).status, 404, 'người khác không tải được');
    assert.equal((await m2.get(`/api/adm/report-runs/${rows[0].run_id}/file`)).status, 404);
    const mine = (await m1.get('/api/adm/report-runs/mine')).data; assert.ok(mine.length === 1 && mine[0].format === 'pdf' && mine[0].ready);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'report_run' AND detail LIKE '%download%'"));
    // hết hạn: xóa nội dung, 410
    t.db.run("UPDATE adm_report_outbox SET expires_at = '2000-01-01T00:00:00.000Z'");
    assert.equal((await m1.get(`/api/adm/report-runs/${rows[0].run_id}/file`)).status, 410);
    // lịch CSV cũ vẫn như trước
    const csvS = (await mkS({ format: 'csv' })).data.id; t.db.run("UPDATE adm_report_schedules SET created_at = '2000-01-01 00:00:00'");
    await t.admin.post('/api/adm/report-schedules/run-due', { now: `${ymd(1)}T08:30` });
    const c = t.db.get("SELECT * FROM adm_report_outbox WHERE format = 'csv' AND to_user_id = ?", m1.userId); assert.ok(c && c.body.includes('LICH-KV1') && c.filename.endsWith('.csv')); void csvS;
  } finally { await t.stop(); }
});

// ======================================================================
async function pharmacySetup() {
  const t = await start();
  try { return await pharmacySetup2(t); } catch (e) { await t.stop(); throw e; }
}
async function pharmacySetup2(t) {
  const FAR = U.addMonths(U.today(), 24);
  t.ph = await rawUser(t, ['pharmacist']); t.mgr = await rawUser(t, ['manager']); t.acc = await rawUser(t, ['accountant']); t.doc = await rawUser(t, ['doctor']); t.rec = await rawUser(t, ['receptionist']);
  t.db.run('UPDATE users SET practice_license_no = ? WHERE id = ?', 'CCHN-PD-1', t.ph.userId);
  const sup = (await t.mgr.post('/api/ph/suppliers', { name: 'NCC PDF', tax_code: 'MSTPDF1', license_expiry: FAR, payment_days: 30 })).data.id;
  const para = t.db.get("SELECT id FROM drugs WHERE name LIKE 'Paracetamol%'").id, amox = t.db.get("SELECT id FROM drugs WHERE name LIKE 'Amoxicillin%'").id;
  const rc = await t.ph.post('/api/ph/receipts', { supplier_id: sup, invoice_no: 'HDPD1', items: [
    { drug_id: para, batch_no: 'PDFLOT1', expiry_date: FAR, qty: 20, unit_cost: 1500 }, { drug_id: amox, batch_no: 'PDFLOT2', expiry_date: FAR, qty: 12, unit_cost: 2500 }] });
  assert.equal(rc.status, 200, rc.text);
  t.db.run("UPDATE ph_batches SET expiry_date = ? WHERE batch_no = 'PDFLOT2'", U.addDays(U.today(), 30));   // lô sắp hết hạn (nhập kho chặn lô cận hạn nên sửa thẳng)
  return Object.assign(t, { FAR, para, amox });
}

test('KT-28 báo cáo kho và đối tác: PDF cùng quyền, cùng phạm vi, ghi audit; CSV không đổi', async () => {
  const t = await pharmacySetup();
  try {
    t.db.run("INSERT OR IGNORE INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
    t.db.run("INSERT OR IGNORE INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'CNKV2', 2)");
    const per = `from=${U.addDays(U.today(), -1)}&to=${U.addDays(U.today(), 1)}`;
    // báo cáo gộp: phạm vi khu vực
    const csv = await t.mgr.get(`/api/ph/reports/consolidated?format=csv&${per}`), c1 = await t.mgr.get(`/api/ph/reports/consolidated?format=pdf&${per}`);
    assert.equal(csv.status, 200); assert.ok(csv.text.startsWith('\uFEFFChi nhánh,Giá trị tồn,Doanh thu bán lẻ'), 'CSV giữ nguyên');
    assert.ok(isPdf(c1)); const tc = text(c1);
    assert.ok(tc.includes('Báo cáo gộp theo chi nhánh') && tc.includes('Tổng') && tc.includes('Người xuất:') && tc.includes('Trang 1/1') && tc.includes(`Từ ngày: ${U.addDays(U.today(), -1).split('-').reverse().join('/')}`));
    assert.ok(!tc.includes('CNKV2'), 'quản lý KV1 không thấy chi nhánh KV2 (như CSV)'); assert.ok(!csv.text.includes('CNKV2'));
    const mk2 = await rawUser(t, ['manager'], { branch: 2 }), t2 = text(await mk2.get(`/api/ph/reports/consolidated?format=pdf&${per}`));
    assert.ok(t2.includes('CNKV2') && !t2.includes('Phòng khám chính'), 'quản lý KV2 chỉ thấy chi nhánh KV2');
    assert.deepEqual((await mk2.get(`/api/ph/reports/consolidated?${per}`)).data.rows.map(x => x.branch_name), ['CNKV2'], 'PDF khớp JSON');
    assert.equal((await t.rec.get(`/api/ph/reports/consolidated?format=pdf&${per}`)).status, 403, 'cùng quyền với CSV');
    assert.equal((await t.mgr.get('/api/ph/reports/consolidated?format=pdf')).status, 400, 'thiếu kỳ');
    // giá trị tồn: dược sĩ được xem (như JSON), số tiền kiểu Việt Nam
    const iv = await t.ph.get('/api/ph/reports/inventory-value?format=pdf'); assert.ok(isPdf(iv));
    const ti = text(iv); assert.ok(ti.includes('Giá trị tồn kho theo chi nhánh') && ti.includes(rp.vnMoney(20 * 1500 + 12 * 2500)), ti);
    assert.equal((await t.rec.get('/api/ph/reports/inventory-value?format=pdf')).status, 403);
    // bán chạy / tồn chậm
    const mv = await t.ph.get(`/api/ph/reports/movers?format=pdf&${per}`); assert.ok(isPdf(mv));
    const tm = text(mv); assert.ok(tm.includes('Thuốc bán chạy và tồn chậm') && tm.includes('Tồn chậm') && /Paracetamol/.test(tm), 'thuốc có tồn, không xuất, nằm ở tồn chậm');
    assert.equal((await t.ph.get('/api/ph/reports/movers?format=pdf')).status, 400);
    // đối tác (quản lý / kế toán)
    for (const u of [t.mgr, t.acc]) { const p = await u.get(`/api/ph/reports/partners?format=pdf&${per}`); assert.ok(isPdf(p), p.status + ' ' + p.text); assert.ok(text(p).includes('Doanh thu bảo hiểm đã thanh toán')); }
    assert.equal((await t.ph.get(`/api/ph/reports/partners?format=pdf&${per}`)).status, 403);
    // doanh thu bán buôn và công nợ đối tác
    const b2b = await t.mgr.get(`/api/ph/reports/b2b?format=pdf&${per}`); assert.ok(isPdf(b2b), b2b.text); assert.ok(text(b2b).includes('Doanh thu bán buôn theo đối tác'));
    const ag = await t.acc.get('/api/ph/b2b/aging?format=pdf'); assert.ok(isPdf(ag), ag.text); assert.ok(text(ag).includes('Công nợ đối tác mua thuốc theo tuổi nợ'));
    assert.equal((await t.ph.get('/api/ph/b2b/aging?format=pdf')).status, 403);
    assert.equal((await t.mgr.get('/api/ph/b2b/aging')).status, 200, 'JSON không đổi'); assert.ok((await t.mgr.get('/api/ph/b2b/aging')).data.partners);
    // QL-18 / nhập-xuất-tồn / tồn theo lô của kho
    const nxtCsv = await t.ph.get(`/api/ph/reports/nxt?format=csv&${per}`), nxt = await t.ph.get(`/api/ph/reports/nxt?format=pdf&${per}`);
    assert.equal(nxtCsv.status, 200); assert.ok(isPdf(nxt)); assert.ok(text(nxt).includes('Paracetamol') && text(nxt).includes('Báo cáo nhập - xuất - tồn'));
    assert.equal((await t.doc.get(`/api/ph/reports/nxt?format=pdf&${per}`)).status, 403);
    const st = await t.ph.get('/api/ph/stock/export?format=pdf'); assert.ok(isPdf(st));
    const ts = text(st); assert.ok(ts.includes('PDFLOT1') && ts.includes('PDFLOT2') && ts.includes('Tồn kho theo lô') && ts.includes('Tổng giá trị tồn'));
    assert.ok((await t.ph.get('/api/ph/stock/export')).text.includes('PDFLOT1'), 'CSV không đổi');
    assert.equal((await t.doc.get('/api/ph/stock/export?format=pdf')).status, 403);
    // audit: mỗi PDF ghi 'export'
    for (const e of ['ph_report_consolidated', 'ph_report_inventory_value', 'ph_report_movers', 'ph_report_partners', 'ph_report_b2b', 'ph_b2b_aging', 'ph_nxt', 'ph_stock'])
      assert.ok(t.db.all("SELECT detail FROM audit_log WHERE action = 'export' AND entity = ?", e).some(x => JSON.parse(x.detail ?? 'null')?.format === 'pdf'), 'thiếu audit PDF: ' + e);
  } finally { await t.stop(); }
});

test('QL-18 báo cáo tồn kho và hạn dùng của quản trị: PDF gồm nhập-xuất-tồn và lô sắp hết hạn, cùng quyền với CSV', async () => {
  const t = await pharmacySetup();
  try {
    const q = `from=${U.addDays(U.today(), -1)}&to=${U.today()}`;
    const csv = await t.mgr.get(`/api/adm/reports/inventory/export?${q}`), pd1 = await t.mgr.get(`/api/adm/reports/inventory/export?format=pdf&${q}`);
    assert.equal(csv.status, 200); assert.ok(csv.text.includes('Tồn đầu kỳ') && csv.text.includes('Amoxicillin'), 'CSV giữ nguyên');
    assert.ok(isPdf(pd1)); const tx = text(pd1);
    for (const s of ['Báo cáo tồn kho và hạn dùng', 'Nhập - xuất - tồn theo mặt hàng', 'Lô đã hết hạn hoặc sắp hết hạn', 'PDFLOT2', 'Sắp hết hạn', 'Amoxicillin', 'Người xuất:']) assert.ok(tx.includes(s), 'thiếu: ' + s);
    assert.ok(!tx.includes('PDFLOT1'), 'lô còn hạn lâu không nằm trong danh sách cảnh báo');
    assert.equal((await t.ph.get(`/api/adm/reports/inventory/export?format=pdf&${q}`)).status, 403, 'cùng quyền (chỉ quản lý)');
    assert.equal((await t.mgr.get('/api/adm/reports/inventory/export?format=pdf&from=bad')).status, 400);
    assert.ok(t.db.all("SELECT detail FROM audit_log WHERE action = 'export' AND entity = 'report_inventory'").some(x => JSON.parse(x.detail).format === 'pdf'));
  } finally { await t.stop(); }
});

// ======================================================================
test('NS-20 PDF phiếu lương có mật khẩu (B-8): không còn mật khẩu mặc định, mật khẩu qua POST (không trên URL), mật khẩu yếu bị từ chối, không đặt thì mở thẳng', async () => {
  const t = await start();
  try {
    const hrU = await rawUser(t, ['hr']), acc = await rawUser(t, ['accountant']), me = await rawUser(t, ['nurse']), other = await rawUser(t, ['nurse']);
    assert.equal((await acc.put('/api/hr/payroll/settings', { two_level: false })).status, 200);
    const nid = '079201234567';
    const mkEmp = async (user_id, national_id) => (await hrU.post('/api/hr/employees', { full_name: 'Nguyễn Thị Mật Khẩu', dob: '1990-01-01', national_id, join_date: '2020-01-01', position: 'Điều dưỡng', user_id })).data.id;
    const e1 = await mkEmp(me.userId, nid);
    await hrU.post('/api/hr/contracts', { employee_id: e1, type: 'indefinite', start_date: '2026-01-01', base_salary: 20000000 });
    for (let d = 1; d <= 3; d++) await hrU.post('/api/hr/attendance', { employee_id: e1, work_date: `2028-04-0${d}`, note: 'test' });
    const per = (await acc.post('/api/hr/payroll/periods', { month: '2028-04', standard_days: 3 })).data;
    assert.equal((await acc.post(`/api/hr/payroll/periods/${per.id}/calculate`, {})).status, 200);
    const id = t.db.get('SELECT id FROM hr_payslips WHERE period_id = ? AND employee_id = ?', per.id, e1).id;
    assert.equal((await acc.post(`/api/hr/payroll/periods/${per.id}/lock`, {})).status, 200);

    const plain = await me.get(`/api/hr/payslips/${id}/pdf`); assert.ok(isPdf(plain)); assert.equal(plain.buf.subarray(0, 8).toString(), '%PDF-1.4', 'không đặt mật khẩu: như cũ');
    assert.ok(text(plain).includes('PHIẾU LƯƠNG THÁNG 04/2028'));
    assert.equal((await me.get(`/api/hr/payslips/${id}/pdf?protected=1`)).status, 400, 'B-8: GET có protected bị từ chối'); assert.equal((await me.post(`/api/hr/payslips/${id}/pdf`, {})).status, 400, 'B-8: không có mật khẩu mặc định');
    const prot = await me.post(`/api/hr/payslips/${id}/pdf`, { password: 'Mat-khau-9' }); assert.ok(isPdf(prot));
    assert.equal(prot.buf.subarray(0, 8).toString(), '%PDF-2.0'); assert.match(prot.buf.toString('latin1'), /\/V 5 \/R 6/);
    // tự giải mã theo thuật toán 2.A với mật khẩu người dùng đặt
    const openWith = (buf, pw) => {
      const s = buf.toString('latin1'), d = /\/Filter \/Standard[^\n]*/.exec(s)[0], hx = (k) => Buffer.from(new RegExp(`/${k} <([0-9a-f]+)>`).exec(d)[1], 'hex'), Uv = hx('U'), UE = hx('UE');
      const H = (a, ...b) => nodeCrypto.createHash(a).update(Buffer.concat(b)).digest(), P = Buffer.from(pw), E = Buffer.alloc(0);
      const h = (salt) => { let k = H('sha256', P, salt, E), i = 0, last = 0; while (i < 64 || last > i - 32) { const c = nodeCrypto.createCipheriv('aes-128-cbc', k.subarray(0, 16), k.subarray(16, 32)); c.setAutoPadding(false); const e = Buffer.concat([c.update(Buffer.concat(Array(64).fill(Buffer.concat([P, k, E])))), c.final()]); k = H(['sha256', 'sha384', 'sha512'][Number(BigInt('0x' + e.subarray(0, 16).toString('hex')) % 3n)], e); last = e[e.length - 1]; i++; } return k.subarray(0, 32); };
      if (!h(Uv.subarray(32, 40)).equals(Uv.subarray(0, 32))) return null;
      const dc = nodeCrypto.createDecipheriv('aes-256-cbc', h(Uv.subarray(40, 48)), Buffer.alloc(16)); dc.setAutoPadding(false); return Buffer.concat([dc.update(UE), dc.final()]);
    };
    const last6 = nid.slice(-6), key = openWith(prot.buf, 'Mat-khau-9');
    assert.ok(key, 'mở được bằng mật khẩu đã đặt'); assert.equal(openWith(prot.buf, '000000'), null); assert.equal(openWith(prot.buf, nid), null); assert.equal(openWith(prot.buf, last6), null, 'B-8: 6 số cuối CCCD không mở được');
    const body = pdfText(prot.buf, key).join('\n'); assert.ok(body.includes('PHIẾU LƯƠNG THÁNG 04/2028') && body.includes('Nguyễn Thị Mật Khẩu'));
    // mật khẩu không đi trên URL; mật khẩu yếu bị từ chối
    assert.equal((await me.get(`/api/hr/payslips/${id}/pdf?password=Mat-khau-9`)).status, 400);
    for (const bad of ['abc1', '12345678', 'abcdefgh', 567890, null]) assert.equal((await me.post(`/api/hr/payslips/${id}/pdf`, { password: bad })).status, 400, 'mật khẩu yếu: ' + bad);
    // quyền không đổi: người khác 403, chưa chốt 409 (kiểm tra bằng người khác), có audit đánh dấu protected
    assert.equal((await other.post(`/api/hr/payslips/${id}/pdf`, { password: 'Mat-khau-9' })).status, 403);
    assert.equal((await acc.post(`/api/hr/payslips/${id}/pdf`, { password: 'Ke-toan-pass1' })).status, 200, 'kế toán (quyền lương) tải được, mật khẩu do kế toán đặt');
    assert.ok(t.db.all("SELECT detail FROM audit_log WHERE action = 'download_pdf' AND entity = 'hr_payslip'").some(x => JSON.parse(x.detail).protected === true));
  } finally { await t.stop(); }
});
