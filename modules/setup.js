// Mô-đun "Thiết lập phòng khám" (Đợt 9, nhóm CH): danh sách việc cần làm khi bắt đầu dùng, mỗi việc có trạng thái tính từ dữ liệu thật.
// Chỉ đọc dữ liệu của các mô-đun khác (kiểm bảng có tồn tại trước). Việc không dùng được ẩn đi; lưu ở bảng settings, khóa 'setup.hidden'.
// Danh sách và cách tính: modules/setup/tasks.js. Xem docs/guide/quan-tri/thiet-lap-phong-kham.md.
const T = require('./setup/tasks');

module.exports = {
  name: 'setup',
  menu: [{ key: 'adm_setup', label: 'Thiết lập phòng khám', roles: ['admin'], icon: 'circle-check', group: 'admin', order: 1.5 }],

  routes(r, ctx) {
    const { fail } = ctx;
    const env = (q) => ({ db: q.db, platform: ctx.platform, user: q.user, hasFeature: ctx.hasFeature });

    r.get('/api/setup/tasks', ['admin'], (q) => ({ groups: T.GROUPS.map(([key, label]) => ({ key, label })), ...T.compute(env(q)) }));
    r.get('/api/setup/summary', ['admin'], (q) => T.compute(env(q)).summary);

    // Ẩn / hiện lại một việc (áp dụng cho cả phòng khám). Chỉ ẩn được việc mình thấy.
    r.put('/api/setup/tasks/:key/hidden', ['admin'], (q) => {
      const key = q.params.key;
      const all = T.compute(env(q)).tasks;
      if (!all.some((t) => t.key === key)) fail(404, 'Không thấy việc này');
      if (typeof q.body.hidden !== 'boolean') fail(400, 'Cần chọn ẩn hoặc hiện', { field: 'hidden' });
      let cur = [];
      try { cur = JSON.parse(q.db.get("SELECT value FROM settings WHERE key = 'setup.hidden'")?.value || '[]').filter((k) => typeof k === 'string'); } catch { cur = []; }
      const next = q.body.hidden ? [...new Set([...cur, key])] : cur.filter((k) => k !== key);
      q.db.run("INSERT INTO settings(key, value) VALUES ('setup.hidden', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(next));
      q.audit(q.body.hidden ? 'hide' : 'show', 'setup_task', key);
      return { ok: true, hidden: next };
    });
  },
};
