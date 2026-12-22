// App nhân viên trên điện thoại (/m): đường dẫn, app theo vai trò (phần nền đợt 4).
const { test } = require('node:test');
const assert = require('node:assert');
const { startPA } = require('./pa_helper');

test('m0: /m chuyển sang /m/ (phạm vi service worker), /m/ phục vụ staff.html', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const r1 = await fetch(s.base + '/m', { redirect: 'manual' });
    assert.equal(r1.status, 302);
    assert.equal(r1.headers.get('location'), '/m/');
    const r2 = await fetch(s.base + '/m?clinic=PKA', { redirect: 'manual' });
    assert.equal(r2.headers.get('location'), '/m/?clinic=PKA', 'giữ tham số');
    const r3 = await fetch(s.base + '/m/', { redirect: 'manual' });
    // 200 khi đã dựng giao diện (web/dist), 503 "chưa dựng giao diện" khi chưa: cả hai đều là trang HTML, không phải 404
    assert.ok([200, 503].includes(r3.status), 'trạng thái ' + r3.status);
    assert.match(r3.headers.get('content-type') || '', /text\/html/);
    // /modules/* không bị ảnh hưởng bởi /m
    const r4 = await fetch(s.base + '/modules/queue_tv.html', { redirect: 'manual' });
    assert.notEqual(r4.status, 302);
  } finally { await s.stop(); }
});

test('m0: giờ UTC của SQLite và giờ địa phương (staff/time.js)', async () => {
  const { tsMs, localStamp } = await import('../web/src/staff/time.js');
  assert.equal(tsMs('2026-12-21 15:00:00'), Date.UTC(2026, 11, 21, 15, 0, 0), 'CURRENT_TIMESTAMP là giờ UTC');
  assert.equal(tsMs('2026-12-21T22:00'), new Date(2026, 11, 21, 22, 0).getTime(), 'giờ máy chủ tự ghi là giờ địa phương');
  const d = new Date(Date.UTC(2026, 11, 21, 15, 0, 0));
  assert.equal(localStamp('2026-12-21 15:00:00'), `${d.toLocaleDateString('sv-SE')} ${d.toTimeString().slice(0, 5)}`);
  assert.equal(localStamp('2026-12-21T09:30'), '2026-12-21 09:30');
  assert.equal(localStamp(''), '');
  assert.equal(localStamp('không phải giờ'), 'không phải giờ');
  assert.ok(Number.isNaN(tsMs(null)));
});

test('m0: app theo vai trò (apps.js)', async () => {
  const { APPS, appsFor, appOfScreen } = await import('../web/src/staff/apps.js');
  const keys = (roles, kind, perms = []) => appsFor({ roles, kind, perms }).map((a) => a.key);
  const pkeys = (partner_type, partner_role = null) => appsFor({ kind: 'partner', roles: ['partner'], partner_type, partner_role, perms: [] }).map((a) => a.key);
  // Đợt 5: đối tác theo loại + vị trí; nhân viên giao hàng; bác sĩ có quyền đọc CĐHA thêm app Đọc phim
  assert.deepEqual(pkeys('imaging', 'staff'), ['cd']);
  assert.deepEqual(pkeys('imaging', 'doctor'), ['dp', 'cd'], 'bác sĩ đọc phim: mặc định Đọc phim');
  assert.deepEqual(pkeys('buyer'), ['mt']);
  assert.deepEqual(pkeys('logistics'), ['gh']);
  assert.deepEqual(pkeys('insurer'), [], 'loại đối tác chưa có app');
  assert.deepEqual(keys(['shipper']), ['gh']);
  assert.deepEqual(keys(['doctor'], 'staff', ['clinical.imaging_report']), ['bs', 'dp'], 'bác sĩ: mặc định app Bác sĩ');
  assert.deepEqual(keys(['partner'], 'staff', ['clinical.imaging_report']), [], 'không có vai trò bác sĩ thì không có app Đọc phim');
  assert.deepEqual(keys(['doctor']), ['bs']);
  assert.deepEqual(keys(['receptionist']), ['tt']);
  assert.deepEqual(keys(['nurse']), ['dd']);
  assert.deepEqual(keys(['technician']), ['ktv']);
  assert.deepEqual(keys(['pharmacist']), ['ds']);
  for (const r of ['owner', 'admin', 'manager']) assert.deepEqual(keys([r]), ['ql']);
  assert.deepEqual(keys(['doctor', 'manager']), ['bs', 'ql'], 'nhiều vai trò: nhiều app');
  assert.deepEqual(keys(['cashier']), [], 'thu ngân chưa có app điện thoại');
  assert.deepEqual(keys(['doctor'], 'partner'), [], 'đối tác không dùng app của nhân viên');
  assert.equal(appOfScreen('ktv_order')?.key, 'ktv');
  assert.equal(appOfScreen('me'), null);
  for (const a of APPS) {
    assert.ok(a.tabs.length >= 2 && a.tabs.length <= 5, a.key + ': 2-5 tab');
    assert.equal(a.tabs.at(-1).key, 'me', a.key + ': tab cuối là Tôi');
    for (const t of a.tabs.slice(0, -1)) assert.ok(t.key.startsWith(a.key + '_'), `${a.key}: tab ${t.key} đúng tiền tố`);
  }
});
