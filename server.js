// Phần mềm quản lý phòng khám (nhiều phòng khám). Không cần cài thư viện. Cần Node >= 22.5.
// Dữ liệu: DATA_DIR (mặc định ./data): platform.db + tenants/<MA>/clinic.db. Phòng khám cũ data/clinic.db thành PK001.
// WORKERS=N (hoặc auto): chạy N tiến trình sau một cổng (cân bằng tải trong máy, xem core/cluster.js); mặc định 1 = như trước.
const cluster = require('node:cluster');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const { resolveWorkers, runPrimary } = require('./core/cluster');

const workers = cluster.isPrimary ? resolveWorkers(DATA_DIR) : Number(process.env.BD_WORKERS || 1);

if (cluster.isPrimary && workers > 1) {
  // Tiến trình điều phối: không mở CSDL, chỉ chạy và canh các tiến trình con.
  console.log(`Phòng khám: http://${HOST}:${PORT}  (${workers} tiến trình)`);
  console.log(`Cổng quản trị hệ thống: http://${HOST}:${PORT}/platform`);
  runPrimary({ dataDir: DATA_DIR, workers });
} else {
  const { createPlatform } = require('./core/platform');
  const runtime = require('./core/runtime');
  const platform = createPlatform({ dataDir: DATA_DIR });
  platform.server.listen(PORT, HOST, () => {
    if (!runtime.clustered) {
      console.log(`Phòng khám: http://${HOST}:${PORT}`);
      console.log(`Cổng quản trị hệ thống: http://${HOST}:${PORT}/platform`);
    }
  });
  // Tắt êm: ngừng nhận kết nối mới, chờ yêu cầu đang chạy xong (tối đa ~10 giây), đóng CSDL rồi thoát. Bấm lần hai = thoát ngay.
  let stopping = false;
  const stop = () => {
    if (stopping) process.exit(0);
    stopping = true;
    runtime.resign();
    platform.drain(10e3).then(() => { platform.close(); process.exit(0); }, () => process.exit(1));
  };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  if (runtime.clustered) {
    process.on('message', (m) => {
      if (m?.bdcmd === 'shutdown') stop();
      else if (m?.bdcmd === 'resign') runtime.resign();
    });
    process.on('disconnect', stop);   // tiến trình điều phối mất: tự thoát
  }
}
