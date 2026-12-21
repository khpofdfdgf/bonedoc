// WP: logic thuần của hộp thư đi (web/src/lib/outbox-core.js): phân loại lỗi, giãn cách, chống trùng theo key, đúng người, hết hạn.
const { test } = require('node:test');
const assert = require('node:assert');

const core = () => import('../web/src/lib/outbox-core.js');
const item = (o = {}) => ({ id: 1, userId: 7, clinic: 'PKA', method: 'PUT', url: '/api/x', label: 'Việc', key: null, createdAt: 1000, attempts: 0, nextAt: 0, status: 'pending', ...o });

test('WP: outbox: phân loại kết quả gửi (ok, trùng 409, hết phiên 401, thử lại, từ chối)', async () => {
  const { classify, shouldQueue } = await core();
  for (const s of [200, 201, 204]) assert.equal(classify({ status: s }), 'ok');
  assert.equal(classify({ status: 409 }), 'duplicate');
  assert.equal(classify({ status: 401 }), 'auth');
  for (const r of [{ network: true }, { status: 0 }, { status: 408 }, { status: 429 }, { status: 500 }, { status: 502 }, { status: 503 }, { status: 504 }, null]) assert.equal(classify(r), 'retry', JSON.stringify(r));
  for (const s of [400, 402, 403, 404, 422]) assert.equal(classify({ status: s }), 'fail', String(s));
  // send(): chỉ mất mạng / 502-504 mới xếp hàng; 4xx và 500 ném lỗi cho màn hình
  assert.equal(shouldQueue({ network: true }), true);
  for (const s of [502, 503, 504]) assert.equal(shouldQueue({ status: s }), true);
  for (const s of [400, 401, 403, 404, 409, 500]) assert.equal(shouldQueue({ status: s }), false, String(s));
});

test('WP: outbox: giãn cách gửi lại tăng dần, có trần', async () => {
  const { backoff, applyOutcome, BASE_DELAY_MS, MAX_DELAY_MS } = await core();
  assert.deepEqual([1, 2, 3, 4].map((n) => backoff(n)), [30e3, 60e3, 120e3, 240e3]);
  assert.equal(backoff(20), MAX_DELAY_MS);
  assert.equal(backoff(1), BASE_DELAY_MS);
  assert.ok(backoff(1, 1) > backoff(1) && backoff(1, 1) <= BASE_DELAY_MS * 1.2);
  const r = applyOutcome(item({ attempts: 1 }), 'retry', 5000);
  assert.deepEqual(r, { patch: { attempts: 2, nextAt: 5000 + 60e3 } });
});

test('WP: outbox: kết quả áp lên việc: ok/trùng -> bỏ; 401 -> dừng cả lượt; 4xx -> không gửi được kèm lỗi máy chủ', async () => {
  const { applyOutcome, expirePatch } = await core();
  assert.deepEqual(applyOutcome(item(), 'ok', 1), { remove: true });
  assert.deepEqual(applyOutcome(item(), 'duplicate', 1), { remove: true });
  assert.deepEqual(applyOutcome(item(), 'auth', 1), { stop: true });
  // không gửi được nữa: bỏ luôn thân yêu cầu (dữ liệu sức khỏe) khỏi máy
  assert.deepEqual(applyOutcome(item(), 'fail', 1, { error: 'Giá trị không hợp lệ' }), { patch: { status: 'failed', error: 'Giá trị không hợp lệ', body: null } });
  assert.equal(applyOutcome(item(), 'fail', 1, {}).patch.error, 'Máy chủ từ chối');
  assert.equal(applyOutcome(item(), 'fail', 1, { error: 'x'.repeat(500) }).patch.error.length, 200);
  assert.deepEqual(expirePatch().status, 'failed');
  assert.match(expirePatch().error, /Quá hạn/);
});

test('WP: outbox: chống trùng theo key (thay bản mới), không đụng việc của người/phòng khám khác', async () => {
  const { enqueue } = await core();
  let q = [];
  q = enqueue(q, item({ id: 1, key: 'vitals:5', createdAt: 1 }));
  q = enqueue(q, item({ id: 2, key: 'vitals:6', createdAt: 2 }));
  q = enqueue(q, item({ id: 3, key: 'vitals:5', createdAt: 3 }));
  assert.deepEqual(q.map((x) => x.id), [2, 3], 'cùng key: bản cũ bị thay');
  q = enqueue(q, item({ id: 4, key: 'vitals:5', userId: 8 }));
  q = enqueue(q, item({ id: 5, key: 'vitals:5', clinic: 'PKB' }));
  assert.deepEqual(q.map((x) => x.id), [2, 3, 4, 5], 'người khác / phòng khám khác giữ nguyên');
  q = enqueue(q, item({ id: 6, key: null })); q = enqueue(q, item({ id: 7, key: null }));
  assert.deepEqual(q.map((x) => x.id), [2, 3, 4, 5, 6, 7], 'không key: không chống trùng');
  const failed = [item({ id: 1, key: 'k', status: 'failed' })];
  assert.equal(enqueue(failed, item({ id: 2, key: 'k' })).length, 2, 'việc đã hỏng không bị thay');
});

test('WP: outbox: chỉ gửi việc của đúng người + phòng khám, theo thứ tự tạo, tôn trọng giãn cách (trừ khi bấm Gửi lại)', async () => {
  const { due, summary } = await core();
  const items = [
    item({ id: 1, createdAt: 30 }), item({ id: 2, createdAt: 10 }), item({ id: 3, createdAt: 20, nextAt: 9999 }),
    item({ id: 4, userId: 8, createdAt: 5 }), item({ id: 5, clinic: 'PKB', createdAt: 6 }), item({ id: 6, status: 'failed', error: 'Lỗi', label: 'Hỏng', createdAt: 7 }),
  ];
  assert.deepEqual(due(items, { userId: 7, clinic: 'PKA', now: 100 }).map((x) => x.id), [2, 1]);
  assert.deepEqual(due(items, { userId: 7, clinic: 'PKA', now: 100, force: true }).map((x) => x.id), [2, 3, 1]);
  assert.deepEqual(due(items, { userId: 8, clinic: 'PKA', now: 100 }).map((x) => x.id), [4]);
  assert.deepEqual(due(items, { userId: 9, clinic: 'PKA', now: 100 }), []);
  assert.deepEqual(summary(items, 7, 'PKA'), { pending: 3, failed: [{ id: 6, label: 'Hỏng', error: 'Lỗi' }] });
  assert.deepEqual(summary(items, 9, 'PKA'), { pending: 0, failed: [] });
});

test('WP: outbox: hết hạn sau 24 giờ; hộp thư có giới hạn số việc', async () => {
  const { expired, EXPIRE_MS, hasRoom, MAX_ITEMS } = await core();
  assert.equal(expired(item({ createdAt: 0 }), EXPIRE_MS), false);
  assert.equal(expired(item({ createdAt: 0 }), EXPIRE_MS + 1), true);
  const many = Array.from({ length: MAX_ITEMS }, (_, i) => item({ id: i + 1 }));
  assert.equal(hasRoom(many, 7, 'PKA'), false);
  assert.equal(hasRoom(many, 8, 'PKA'), true);
});
