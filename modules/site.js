// Module Trang web phòng khám (Đợt 6, xem docs/modules/site.md). Bảng riêng tiền tố site_.
// Người quản lý soạn nháp, xem trước, xuất bản; trang công khai /pk/<MÃ> lấy dữ liệu từ GET /api/public/site (chỉ bản đã xuất bản).
// ctx.services.site = { publicMeta({ page, sub, origin }), sitemap() } cho core/site-html.js.
const schema = require('./site/schema');
const routes = require('./site/routes');

module.exports = {
  name: 'site',
  migrate(db) { schema.migrate(db); },
  routes(r, ctx) { routes(r, ctx); },
  menu: [
    { key: 'site_editor', label: 'Trang web phòng khám', roles: ['perm:site.manage'], icon: 'globe', group: 'admin', order: 14 },
  ],
  permissions: {
    'site.manage': { label: 'Soạn và xuất bản trang web công khai của phòng khám (giới thiệu, dịch vụ và giá, người hành nghề, ảnh, tin / ưu đãi)', roles: ['admin', 'manager'] },
  },
};
