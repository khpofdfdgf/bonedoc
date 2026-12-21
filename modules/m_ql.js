// Module app Quản lý / chủ phòng khám trên điện thoại (/m, nhóm QL đợt 4). KHÔNG có menu, KHÔNG có bảng riêng, chỉ ĐỌC.
// Gom số liệu và việc chờ duyệt của nhiều module vào một lần gọi cho màn hình điện thoại (xem docs/modules/m_ql.md):
//  - GET /api/m/ql/today?branch_id=       số liệu hôm nay (lượt khám, chờ khám, lịch hẹn, doanh thu)
//  - GET /api/m/ql/approvals[?type=]      việc chờ duyệt người này ĐƯỢC quyết (+ /count cho huy hiệu tab)
//  - GET /api/m/ql/alerts                 cảnh báo (kết quả nguy kịch chưa xác nhận, kho, chứng chỉ, quản trị, kiosk, phá kính, bảo trì)
// Quyết định (duyệt/từ chối) do app gọi ĐÚNG route gốc ghi trong `decide` của từng việc; module này không duyệt hộ, nên quyền, phạm vi và nhật ký giữ nguyên như bản máy tính.
const approvals = require('./m_ql/approvals');
const alerts = require('./m_ql/alerts');
const today = require('./m_ql/today');

const QL = ['owner', 'admin', 'manager'];

module.exports = {
  name: 'm_ql',
  routes(r, ctx) {
    r.get('/api/m/ql/today', QL, (q) => today.build(q, ctx));

    r.get('/api/m/ql/approvals', QL, (q) => {
      const only = q.query.type ? String(q.query.type) : null;
      if (only && !approvals.TYPE_LIST.some((t) => t.type === only)) q.fail(400, 'Loại việc không hợp lệ', { field: 'type' });
      const items = approvals.collect(q, ctx, { only, withAudit: true });
      return { items, types: approvals.TYPE_LIST.filter((t) => items.some((x) => x.type === t.type)) };
    });

    r.get('/api/m/ql/approvals/count', QL, (q) => {
      const by_type = {};
      for (const x of approvals.collect(q, ctx)) by_type[x.type] = (by_type[x.type] || 0) + 1;
      return { count: Object.values(by_type).reduce((s, n) => s + n, 0), by_type };
    });

    r.get('/api/m/ql/alerts', QL, (q) => {
      const items = alerts.collect(q, ctx);
      return { items, high: items.filter((x) => x.severity === 'high').length };
    });
  },
};
