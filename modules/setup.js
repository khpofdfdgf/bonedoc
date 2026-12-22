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
      const task = all.find((t) => t.key === key);
      if (!task) fail(404, 'Không thấy việc này');
      if (typeof q.body.hidden !== 'boolean') fail(400, 'Cần chọn ẩn hoặc hiện', { field: 'hidden' });
      // B-16: danh sách ẩn dùng chung cả phòng khám; việc nhóm an toàn (2FA chủ, sao lưu...) chỉ chủ phòng khám được ẩn, để quản trị khác không che cảnh báo khỏi chủ.
      if (q.body.hidden && task.group === 'safety' && !q.user.isOwner) fail(403, 'Chỉ chủ phòng khám được ẩn việc thuộc nhóm An toàn dữ liệu');
      let cur = [];
      try { cur = JSON.parse(q.db.get("SELECT value FROM settings WHERE key = 'setup.hidden'")?.value || '[]').filter((k) => typeof k === 'string'); } catch { cur = []; }
      const next = q.body.hidden ? [...new Set([...cur, key])] : cur.filter((k) => k !== key);
      q.db.run("INSERT INTO settings(key, value) VALUES ('setup.hidden', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(next));
      q.audit(q.body.hidden ? 'hide' : 'show', 'setup_task', key);
      return { ok: true, hidden: next };
    });
  },
};
