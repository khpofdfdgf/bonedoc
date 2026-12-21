// Module Giao thuốc (xem docs/modules/delivery.md, docs/spec/07.json). Bảng riêng tiền tố delivery_.
// Dược tạo dòng deliveries (packed); module này lo vòng đời, ảnh xác nhận, mã nhận hàng, thu hộ. Tài chính xác nhận cod_handovers.
const schema = require('./delivery/schema');
const routes = require('./delivery/routes');

module.exports = {
  name: 'delivery',
  feature: 'delivery',
  migrate(db) { schema.migrate(db); },
  routes(r, ctx) { routes(r, ctx); },
  menu: [
    { key: 'dl_ship', label: 'Đơn cần giao', roles: ['shipper'], icon: 'truck', group: 'delivery', order: 10 },
    { key: 'dl_dispatch', label: 'Điều phối giao thuốc', roles: ['perm:delivery.dispatch'], icon: 'route', group: 'delivery', order: 20 },
    { key: 'dl_proofs', label: 'Ảnh xác nhận', roles: ['perm:delivery.proof_view'], icon: 'camera', group: 'delivery', order: 30 },
    { key: 'dl_config', label: 'Phí và cấu hình giao', roles: ['perm:delivery.config'], icon: 'settings', group: 'delivery', order: 40 },
    { key: 'dl_partner', label: 'Đơn vận chuyển', roles: ['partner'], partner_types: ['logistics'], icon: 'truck', group: 'partner', order: 10 },
  ],
  permissions: {
    'delivery.dispatch': { label: 'Điều phối giao thuốc: gán người giao, theo dõi, giao lại, hoàn kho', roles: ['pharmacist', 'manager'] },
    'delivery.proof_view': { label: 'Xem ảnh xác nhận giao hàng (mỗi lần xem ghi nhật ký)', roles: ['pharmacist', 'manager'] },
    'delivery.config': { label: 'Cấu hình giao thuốc: phí giao, số lần giao lại, mã nhận hàng', roles: ['manager', 'admin'] },
  },
};
