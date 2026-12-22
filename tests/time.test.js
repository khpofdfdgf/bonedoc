// Giờ hiển thị: web/src/lib/format.js (date / day / dmy) và core/time.js. Thuần, không máy chủ, không phụ thuộc múi giờ máy chạy test.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const T = require('../core/time');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);

// [vào, giờ hiển thị 'YYYY-MM-DD HH:MM', ngày]
const CASES = [
  ['2026-12-21 02:30:00', '2026-12-21 09:30', '2026-12-21'],       // UTC của SQLite
  ['2026-12-21 20:00:00', '2026-12-22 03:00', '2026-12-22'],       // qua nửa đêm
  ['2026-12-31 18:00:00', '2027-01-01 01:00', '2027-01-01'],       // qua năm
  ['2026-12-21T02:30:00Z', '2026-12-21 09:30', '2026-12-21'],      // toISOString()
  ['2026-12-21T02:30:00.123Z', '2026-12-21 09:30', '2026-12-21'],
  ['2026-12-21T09:30:00+07:00', '2026-12-21 09:30', '2026-12-21'],
  ['2026-12-21T09:30:00+0700', '2026-12-21 09:30', '2026-12-21'],
  ['2026-12-21T00:30:00+09:00', '2026-12-20 22:30', '2026-12-20'],
  ['2026-12-21T09:30:00', '2026-12-21 09:30', '2026-12-21'],       // giờ địa phương: giữ nguyên
  ['2026-12-21T23:59', '2026-12-21 23:59', '2026-12-21'],
  ['2026-12-21 09:30', '2026-12-21 09:30', '2026-12-21'],          // có dấu cách, không giây: giữ nguyên (xem shortcut trong core/time.js)
  ['2026-12-21', '2026-12-21', '2026-12-21'],                      // chỉ ngày: không đổi
];

test('format.js: date / day / dmy đổi UTC sang giờ Việt Nam, giữ giờ địa phương và ngày', async () => {
  const F = await imp('lib/format.js');
  for (const [inp, shown, d] of CASES) {
    assert.equal(F.date(inp), shown, 'date ' + inp);
    assert.equal(F.day(inp), d, 'day ' + inp);
  }
  assert.equal(F.dmy('2026-12-21 20:00:00'), '22/12/2026');
  assert.equal(F.dmy('2026-12-21T09:30:00'), '21/12/2026');
  assert.equal(F.dmy('2026-12-21'), '21/12/2026');
  assert.equal(F.dmy('1990'), '1990');   // năm sinh đứng riêng
  for (const empty of ['', null, undefined]) {
    assert.equal(F.date(empty), ''); assert.equal(F.day(empty), ''); assert.equal(F.dmy(empty), '');
  }
  assert.equal(F.date('không phải giờ'), 'không phải giờ'); // không đọc được: cắt như cũ
  assert.equal(F.date('2026-13-45 99:99:99'), '2026-13-45 99:99'.slice(0, 16));
});

test('core/time.js: toVn / vnStamp / vnDay / isUtc khớp format.js', async () => {
  const F = await imp('lib/format.js');
  for (const [inp, shown, d] of CASES) {
    assert.equal(T.vnStamp(inp), shown, 'vnStamp ' + inp);
    assert.equal(T.vnDay(inp), d, 'vnDay ' + inp);
    assert.equal(T.vnStamp(inp), F.date(inp), 'khớp format.date ' + inp);
    assert.equal(F.toVn(inp), T.toVn(inp), 'khớp toVn ' + inp);
  }
  assert.equal(T.toVn('2026-12-21 02:30:00'), '2026-12-21T09:30:00');
  assert.equal(T.vnStamp('2026-12-21 02:30:45', { seconds: true }), '2026-12-21 09:30:45');
  assert.equal(T.vnStamp('2026-12-21T09:30', { seconds: true }), '2026-12-21 09:30');
  assert.equal(T.vnStamp(''), ''); assert.equal(T.vnStamp(null), ''); assert.equal(T.toVn(undefined), '');
  assert.equal(T.isUtc('2026-12-21 02:30:00'), true);
  assert.equal(T.isUtc('2026-12-21T02:30:00Z'), true);
  assert.equal(T.isUtc('2026-12-21T09:30:00'), false);
  assert.equal(T.isUtc('2026-12-21'), false);
  assert.equal(T.isUtc('2026-12-21 99:99:99'), false);
});

test('core/time.js: vnNow theo giờ Việt Nam, không phụ thuộc TZ của tiến trình', () => {
  assert.equal(T.vnNow(Date.UTC(2026, 11, 21, 17, 0, 0)), '2026-12-22T00:00:00');
  assert.equal(T.vnNow(new Date('2026-06-30T16:59:59Z')), '2026-06-30T23:59:59');
  assert.match(T.vnNow(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  assert.equal(T.utcMs('2026-12-21 00:00:00'), Date.UTC(2026, 11, 21));
  assert.equal(T.utcMs('2026-12-21T09:30:00'), null);
});

test('readiness: dòng "Múi giờ máy chủ" Đạt ở +07:00, Cảnh báo khi lệch', () => {
  const R = require('../platform/modules/readiness');
  const none = { live: false, missing: [] };
  const deps = (tzOffsetMin) => ({ keySource: () => 'CLINIC_KEY', sms: none, email: none, company: { get: () => ({}) }, dataDir: null, legalDir: path.join(__dirname, '..', 'docs', 'legal-keys'), demo: () => ({ users: 0, files: 0 }), tzOffsetMin });
  const row = (off) => R.evaluate({}, deps(off)).rows.find((r) => r.key === 'timezone');
  assert.equal(row(420).status, 'ok');
  assert.equal(row(0).status, 'warn');
  assert.match(row(0).detail, /UTC\+00:00/);
  assert.match(row(-300).detail, /UTC-05:00/);
  assert.deepEqual(row(0).env, ['TZ']);
});