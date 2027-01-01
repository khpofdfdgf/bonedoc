// Pháº§n má»m quáº£n lÃ½ phÃ²ng khÃ¡m (nhiá»u phÃ²ng khÃ¡m). KhÃ´ng cáº§n cÃ i thÆ° viá»‡n. Cáº§n Node >= 22.5.
// Dá»¯ liá»‡u: DATA_DIR (máº·c Ä‘á»‹nh ./data): platform.db + tenants/<MA>/clinic.db. PhÃ²ng khÃ¡m cÅ© data/clinic.db thÃ nh PK001.
// WORKERS=N (hoáº·c auto): cháº¡y N tiáº¿n trÃ¬nh sau má»™t cá»•ng (cÃ¢n báº±ng táº£i trong mÃ¡y, xem core/cluster.js); máº·c Ä‘á»‹nh 1 = nhÆ° trÆ°á»›c.
const cluster = require('node:cluster');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const { resolveWorkers, runPrimary } = require('./core/cluster');

const workers = cluster.isPrimary ? resolveWorkers(DATA_DIR) : Number(process.env.BD_WORKERS || 1);

if (cluster.isPrimary && workers > 1) {
  // Tiáº¿n trÃ¬nh Ä‘iá»u phá»‘i: khÃ´ng má»Ÿ CSDL, chá»‰ cháº¡y vÃ  canh cÃ¡c tiáº¿n trÃ¬nh con.
  console.log(`PhÃ²ng khÃ¡m: http://${HOST}:${PORT}  (${workers} tiáº¿n trÃ¬nh)`);
  console.log(`Cá»•ng quáº£n trá»‹ há»‡ thá»‘ng: http://${HOST}:${PORT}/platform`);
  runPrimary({ dataDir: DATA_DIR, workers });
} else {
  const { createPlatform } = require('./core/platform');
  const runtime = require('./core/runtime');
  const platform = createPlatform({ dataDir: DATA_DIR });
  platform.server.listen(PORT, HOST, () => {
    if (!runtime.clustered) {
      console.log(`PhÃ²ng khÃ¡m: http://${HOST}:${PORT}`);
      console.log(`Cá»•ng quáº£n trá»‹ há»‡ thá»‘ng: http://${HOST}:${PORT}/platform`);
    }
  });
  // Táº¯t Ãªm: ngá»«ng nháº­n káº¿t ná»‘i má»›i, chá» yÃªu cáº§u Ä‘ang cháº¡y xong (tá»‘i Ä‘a ~10 giÃ¢y), Ä‘Ã³ng CSDL rá»“i thoÃ¡t. Báº¥m láº§n hai = thoÃ¡t ngay.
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
    process.on('disconnect', stop);   // tiáº¿n trÃ¬nh Ä‘iá»u phá»‘i máº¥t: tá»± thoÃ¡t
  }
}
