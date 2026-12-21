// Phần mềm quản lý phòng khám (nhiều phòng khám). Không cần cài thư viện. Cần Node >= 22.5.
// Dữ liệu: DATA_DIR (mặc định ./data): platform.db + tenants/<MÃ>/clinic.db. Phòng khám cũ data/clinic.db thành PK001.
const path = require('node:path');
const { createPlatform } = require('./core/platform');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const platform = createPlatform({ dataDir: process.env.DATA_DIR || path.join(__dirname, 'data') });
platform.server.listen(PORT, HOST, () => {
  console.log(`Phòng khám: http://${HOST}:${PORT}`);
  console.log(`Cổng quản trị hệ thống: http://${HOST}:${PORT}/platform`);
});
const stop = () => { platform.server.close(); platform.close(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
