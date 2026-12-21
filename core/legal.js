// Tham số pháp lý (lương tối thiểu, BHXH, thuế TNCN, thời hạn lưu trữ...).
// Đọc từ config/legal-params.json để kế toán/pháp chế cập nhật mà không sửa code.
const fs = require('node:fs');
const path = require('node:path');
const FILE = path.join(__dirname, '..', 'config', 'legal-params.json');
let cache, mtime;
function get() {
  const st = fs.statSync(FILE);
  if (!cache || st.mtimeMs !== mtime) { cache = JSON.parse(fs.readFileSync(FILE, 'utf8')); mtime = st.mtimeMs; }
  return cache;
}
module.exports = { get, FILE };
