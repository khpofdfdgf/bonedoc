// Mã bản giao diện (thư mục web/dist đã dựng): SHA-256 của mọi tệp (đường dẫn + nội dung), lấy 16 ký tự hex.
// Máy chủ trả mã này ở GET /api/platform/public/build (platform/modules/appbuild.js). App Windows / Android đóng sẵn giao diện
// ghi mã của bản mình mang theo vào web/bundle.json (scripts/pkg/common.js buildAppBundle). Hai mã bằng nhau: app dùng giao diện
// có sẵn trong app; khác nhau: app tải giao diện từ máy chủ, để giao diện luôn khớp với API của máy chủ.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SKIP = new Set(['bundle.json']);   // tệp riêng của app, không có ở máy chủ
const cache = new Map();                 // thư mục -> { at, id }

// Mọi tệp dưới dir, đường dẫn tương đối dùng '/', sắp xếp để hai máy tính ra cùng một mã. Bỏ tệp/thư mục bắt đầu bằng '.'.
function list(dir, rel = '') {
  const out = [];
  for (const n of fs.readdirSync(path.join(dir, rel)).sort()) {
    if (n.startsWith('.')) continue;
    const r = rel ? rel + '/' + n : n, st = fs.statSync(path.join(dir, r));
    if (st.isDirectory()) out.push(...list(dir, r));
    else if (st.isFile() && !(rel === '' && SKIP.has(n))) out.push(r);
  }
  return out;
}

function compute(dir) {
  const h = crypto.createHash('sha256');
  for (const f of list(dir)) { h.update(f + '\0'); h.update(fs.readFileSync(path.join(dir, f))); h.update('\0'); }
  return h.digest('hex').slice(0, 16);
}

// null khi chưa dựng giao diện (không có index.html). Giữ kết quả maxAgeMs (mặc định 60 giây) để không băm lại mỗi lần hỏi.
function buildId(dir, { maxAgeMs = 60e3 } = {}) {
  const root = path.resolve(dir), c = cache.get(root);
  if (c && Date.now() - c.at < maxAgeMs) return c.id;
  let id = null;
  try { if (fs.existsSync(path.join(root, 'index.html'))) id = compute(root); } catch { id = null; }
  cache.set(root, { at: Date.now(), id });
  return id;
}

module.exports = { buildId, list };
