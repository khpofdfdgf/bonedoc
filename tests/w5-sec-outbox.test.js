// Đợt 5 (nhóm OUTBOX): nháp báo cáo CĐHA trong hộp thư đi. 409 = xung đột (không xóa im lặng), không take_over trong thân xếp hàng,
// hạn theo việc (nháp dp 8 giờ), xóa theo người dùng khi đăng xuất. Hàm thuần của web/src/lib/outbox-core.js, không phụ thuộc giờ trong ngày.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const core = () => import('../web/src/lib/outbox-core.js');
const item = (o = {}) => ({ id: 1, userId: 7, clinic: 'PK001', method: 'POST', url: '/api/imaging/ptl/orders/5/report', label: 'Nháp báo cáo CĐHA', key: 'dp:ptl:5', createdAt: 0, attempts: 0, nextAt: 0, status: 'pending', ...o });

test('W5 outbox: 409 của nháp dp là xung đột (failed, bỏ thân, có lời báo); việc khác vẫn là trùng', async () => {
  const { classify, applyOutcome } = await core();
  assert.equal(classify({ status: 409 }, item()), 'conflict');
  assert.equal(classify({ status: 409 }, item({ key: 'dp:in:9' })), 'conflict');
  assert.equal(classify({ status: 409 }, item({ key: 'gh:fail:3' })), 'duplicate');
  assert.equal(classify({ status: 409 }, item({ key: null })), 'duplicate');
  assert.equal(classify({ status: 409 }), 'duplicate');
  assert.equal(classify({ status: 200 }, item()), 'ok');
  assert.equal(classify({ network: true }, item()), 'retry');
  const a = applyOutcome(item({ body: { iv: 1, data: 2 } }), 'conflict', 1);
  assert.equal(a.remove, undefined, 'không xóa im lặng');
  assert.equal(a.patch.status, 'failed');
  assert.equal(a.patch.body, null);
  assert.match(a.patch.error, /chưa lưu/);
  assert.match(a.patch.error, /đã ký/);
  assert.deepEqual(applyOutcome(item({ key: 'gh:fail:3' }), 'duplicate', 1), { remove: true });
});

test('W5 outbox: take_over không bao giờ nằm trong thân xếp hàng', async () => {
  const { queueBody } = await core();
  const body = { description: 'a', conclusion: 'b', take_over: true };
  const q = queueBody(body);
  assert.equal('take_over' in q, false);
  assert.equal(q.description, 'a');
  assert.equal(body.take_over, true, 'không sửa thân gốc (gửi trực tiếp lúc có mạng vẫn tiếp quản)');
  assert.deepEqual(queueBody({ a: 1 }), { a: 1 });
  assert.equal(queueBody(null), null);
  // outbox.js phải dùng queueBody khi niêm phong thân
  const src = fs.readFileSync(path.join(__dirname, '../web/src/lib/outbox.js'), 'utf8');
  assert.match(src, /seal\(core\.queueBody\(body\)\)/);
});

test('W5 outbox: hạn theo việc: nháp dp 8 giờ, việc khác 24 giờ', async () => {
  const { expired, expiredAll, expirePatch, ttlOf, DP_EXPIRE_MS, EXPIRE_MS } = await core();
  assert.equal(DP_EXPIRE_MS, 8 * 3600e3);
  const dp = item(), other = item({ id: 2, key: 'gh:fail:3' }), none = item({ id: 3, key: null, method: 'PUT' });
  assert.equal(ttlOf(dp), DP_EXPIRE_MS);
  assert.equal(ttlOf(other), EXPIRE_MS);
  assert.equal(expired(dp, DP_EXPIRE_MS), false);
  assert.equal(expired(dp, DP_EXPIRE_MS + 1), true);
  assert.equal(expired(other, DP_EXPIRE_MS + 1), false);
  assert.equal(expired(none, EXPIRE_MS + 1), true);
  const now = DP_EXPIRE_MS + 1;
  assert.deepEqual(expiredAll([dp, other, none], now).map((x) => x.id), [1]);
  const p = expirePatch(dp);
  assert.equal(p.status, 'failed'); assert.equal(p.body, null);
  assert.match(p.error, /Quá hạn \(hơn 8 giờ/);
  assert.match(expirePatch(other).error, /hơn 24 giờ/);
  assert.match(expirePatch().error, /hơn 24 giờ/);
});

test('W5 outbox: đăng xuất xóa mọi việc (chờ + không gửi được) của người đó, giữ của người khác', async () => {
  const { ofUser } = await core();
  const items = [item({ id: 1 }), item({ id: 2, status: 'failed', body: null }), item({ id: 3, clinic: 'PK002' }), item({ id: 4, userId: 8 })];
  assert.deepEqual(ofUser(items, 7).map((x) => x.id), [1, 2, 3]);
  assert.deepEqual(ofUser(items, 9), []);
  // khung nhân viên: hỏi khi còn việc chờ, đồng ý thì xóa rồi mới đăng xuất
  const shell = fs.readFileSync(path.join(__dirname, '../web/src/staff/Shell.jsx'), 'utf8');
  assert.match(shell, /Đăng xuất sẽ xóa chúng/);
  assert.ok(shell.indexOf('await clearMine()') < shell.indexOf('onLogout();'));
});
