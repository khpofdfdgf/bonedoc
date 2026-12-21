// Module Kho thuốc & Đối tác (xem docs/modules/pharmacy.md). Bảng riêng tiền tố ph_.
const schema = require('./pharmacy/schema');
const schema2 = require('./pharmacy/schema2');
const drugs = require('./pharmacy/drugs');
const stock = require('./pharmacy/stock');
const dispense = require('./pharmacy/dispense');
const suppliers = require('./pharmacy/suppliers');
const partners = require('./pharmacy/partners');
const retail = require('./pharmacy/retail');
const b2b = require('./pharmacy/b2b');
const fulfil = require('./pharmacy/fulfil');
const insurance = require('./pharmacy/insurance');
const labref = require('./pharmacy/labref');
const commission = require('./pharmacy/commission');
const reports = require('./pharmacy/reports');

module.exports = {
  name: 'pharmacy',
  migrate(db) {
    schema.migrate(db);
    schema2.migrate(db);
    drugs.seed(db);   // chỉ nạp khi bảng drugs trống
  },
  routes(r, ctx) {
    drugs.routes(r, ctx); stock.routes(r, ctx); dispense.routes(r, ctx); suppliers.routes(r, ctx); partners.routes(r, ctx); retail.routes(r, ctx);
    b2b.routes(r, ctx); fulfil.routes(r, ctx); insurance.routes(r, ctx); labref.routes(r, ctx); commission.routes(r, ctx); reports.routes(r, ctx);
  },
  menu: [
    { key: 'ph_drugs', label: 'Danh mục thuốc', roles: ['pharmacist', 'manager', 'doctor'], icon: 'pill', group: 'pharmacy', order: 10 },
    { key: 'ph_stock', label: 'Kho thuốc', roles: ['pharmacist', 'manager', 'accountant'], icon: 'package', group: 'pharmacy', order: 20 },
    { key: 'ph_dispense', label: 'Phát thuốc', roles: ['pharmacist'], icon: 'clipboard-list', group: 'pharmacy', order: 30 },
    { key: 'ph_retail', label: 'Bán lẻ & trả thuốc', roles: ['pharmacist', 'manager'], icon: 'receipt', group: 'pharmacy', order: 40 },
    { key: 'ph_suppliers', label: 'Nhà cung cấp', roles: ['pharmacist', 'manager', 'accountant'], icon: 'truck', group: 'pharmacy', order: 50 },
    { key: 'ph_partners', label: 'Đối tác', roles: ['manager', 'accountant', 'receptionist'], icon: 'handshake', group: 'pharmacy', order: 60 },
    { key: 'ph_rxship', label: 'Đơn thuốc giao tận nơi', roles: ['pharmacist', 'manager'], icon: 'map-pin', group: 'pharmacy', order: 70 },
    { key: 'ph_returns_in', label: 'Nhận hàng hoàn', roles: ['pharmacist', 'manager'], icon: 'refresh', group: 'pharmacy', order: 75 },
    { key: 'ph_b2b', label: 'Bán buôn đối tác', roles: ['pharmacist', 'manager', 'accountant'], icon: 'store', group: 'pharmacy', order: 80, feature: 'partner_sales' },
    { key: 'ph_insurance', label: 'Bảo hiểm', roles: ['accountant', 'cashier', 'manager'], icon: 'shield', group: 'pharmacy', order: 90 },
    { key: 'ph_lab', label: 'Xét nghiệm gửi ngoài', roles: ['technician', 'doctor', 'nurse', 'manager', 'accountant'], icon: 'flask', group: 'pharmacy', order: 100 },
    { key: 'ph_referral', label: 'Chuyển tuyến', roles: ['doctor', 'receptionist', 'manager'], icon: 'route', group: 'pharmacy', order: 110 },
    { key: 'ph_commission', label: 'Hoa hồng đối tác', roles: ['accountant', 'manager'], icon: 'percent', group: 'pharmacy', order: 120 },
    { key: 'ph_reports', label: 'Báo cáo kho & nhật ký', roles: ['manager', 'accountant', 'pharmacist'], icon: 'chart', group: 'pharmacy', order: 130 },
    // Cổng đối tác mua thuốc (chỉ tài khoản đối tác loại buyer; mọi dữ liệu lọc theo q.user.partner_id)
    { key: 'ph_ptl_shop', partner_types: ['buyer'], label: 'Đặt hàng', roles: ['partner'], icon: 'shopping-cart', group: 'partner', order: 10, feature: 'partner_sales' },
    { key: 'ph_ptl_orders', partner_types: ['buyer'], label: 'Đơn hàng & giao hàng', roles: ['partner'], icon: 'truck', group: 'partner', order: 20, feature: 'partner_sales' },
    { key: 'ph_ptl_debt', partner_types: ['buyer'], label: 'Công nợ & hóa đơn', roles: ['partner'], icon: 'wallet', group: 'partner', order: 30, feature: 'partner_sales' },
  ],
  permissions: {
    'pharmacy.controlled': { label: 'Sổ, báo cáo, kiểm tra hằng ngày thuốc kiểm soát đặc biệt', roles: ['pharmacist', 'manager'] },
    'pharmacy.short_dated': { label: 'Ngoại lệ nhập lô cận date', roles: ['pharmacist', 'manager'] },
    'pharmacy.unit_factor': { label: 'Sửa hệ số quy đổi đơn vị khi đã có tồn kho', roles: ['manager'] },
    'pharmacy.po_approve': { label: 'Duyệt đơn đặt hàng', roles: ['manager'] },
    'pharmacy.b2b_approve': { label: 'Duyệt/từ chối đơn đối tác mua thuốc', roles: ['manager'] },
    'pharmacy.commission': { label: 'Quy tắc, đối soát, chốt và thanh toán hoa hồng đối tác', roles: ['accountant', 'manager'] },
    'pharmacy.audit': { label: 'Tra cứu nhật ký thao tác của kho và đối tác', roles: ['manager', 'admin'] },
  },
};
