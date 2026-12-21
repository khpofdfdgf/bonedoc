// Module phòng khám "pa_share": chia sẻ tóm tắt sức khỏe giữa các phòng khám qua app bệnh nhân (xem docs/modules/pa_share.md).
// Phòng khám đóng hai vai: NGUỒN (dịch vụ summary/fullRecord/logExternal do nền tảng gọi) và BÊN XEM (route /api/pa-share/... cho bác sĩ).
// Mặc định bệnh nhân TẮT chia sẻ; điều kiện đồng ý, lượt khám mở, nhật ký: ở nền tảng (platform/modules/patient_share.js).
const schema = require('./pa_share/schema');
const service = require('./pa_share/service');
const routes = require('./pa_share/routes');

module.exports = {
  name: 'pa_share',
  feature: 'patient_app',
  migrate(db) { schema.migrate(db); },
  routes(r, ctx) {
    ctx.services.pa_share = service.make(ctx);
    routes(r, ctx);
  },
  menu: [],
};
