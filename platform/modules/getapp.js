// Mô-đun nền tảng "getapp" (Đợt 6, nhóm APP): API công khai cho trang tải / cài app /tai-app. Xem docs/modules/getapp.md.
//   GET /api/platform/public/app-qr[?pk=MÃ]   -> SVG mã QR mở app (chỉ mã hóa địa chỉ của chính máy chủ)
//   GET /api/platform/public/getapp[?pk=MÃ]   -> { clinic: { code, name } | null }  (tên phòng khám để chào trên trang)
// Không có bảng dữ liệu. Giới hạn tần suất theo IP.
const { rateLimiter } = require('../../core/app');

const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
const HOST = /^[A-Za-z0-9.-]+(:\d{1,5})?$/;
const CODE = /^[A-Za-z0-9]{2,20}$/;
const HIDDEN = new Set(['suspended', 'closed', 'locked']);
const MAX_PER_MIN = 30;

// Gốc địa chỉ của chính máy chủ: PUBLIC_URL, không có thì Host hợp lệ của yêu cầu (giống modules/pa_link.js). Không hợp lệ -> null.
function originOf(headers = {}) {
  const env = String(process.env.PUBLIC_URL || '').replace(/\/+$/, '');
  if (ORIGIN.test(env)) return env;
  const host = String(headers.host || '');
  if (!HOST.test(host)) return null;
  const local = /^(localhost|127\.|\[?::1)/.test(host);
  const https = !local && String(headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  return `${https ? 'https' : 'http'}://${host}`;
}

function routes(pr, pctx) {
  const { tenants, QR, fail } = pctx;
  const rl = rateLimiter({ windowMs: 60e3 });
  const limit = (q) => {
    const k = 'getapp:' + (q.ip || '?');
    if (rl.count(k) >= MAX_PER_MIN) fail(429, 'Bạn thử quá nhiều lần. Vui lòng đợi một phút.');
    rl.note(k);
  };
  // Phòng khám hiển thị được: có thật và không bị khóa / đóng. Mã sai hay bị khóa đều trả null (không phân biệt).
  const clinicOf = (pk) => {
    const code = String(pk || '').trim().toUpperCase();
    if (!CODE.test(code)) return null;
    const row = tenants.rowOf(code);
    return row && !HIDDEN.has(row.status) ? { code: row.code, name: String(row.name || row.code) } : null;
  };

  pr.get('/api/platform/public/app-qr', pr.PUBLIC, (q) => {
    limit(q);
    const origin = originOf(q.headers);
    if (!origin) fail(400, 'Không xác định được địa chỉ máy chủ');
    const c = clinicOf(q.query.pk);
    const url = origin + '/app' + (c ? '?pk=' + encodeURIComponent(c.code) : '');
    return q.file(QR.svg(url, 6), 'image/svg+xml; charset=utf-8', 'app-qr.svg', { inline: true });
  });

  pr.get('/api/platform/public/getapp', pr.PUBLIC, (q) => {
    limit(q);
    return { clinic: clinicOf(q.query.pk) };
  });
}

module.exports = { name: 'getapp', routes, originOf };
