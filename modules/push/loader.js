// Nạp nguồn tin đẩy modules/push/sources/*.js theo hợp đồng docs/WAVE4_BRIEF.md mục 6.1 (xem docs/modules/push.md).
// Tệp nguồn là CommonJS, export mảng nguồn; không giữ trạng thái (mọi phòng khám dùng chung một bản nạp).
const fs = require('node:fs');
const path = require('node:path');

const KEY_RE = /^[a-z][a-z0-9_]{1,59}$/;
const TABLE_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MIN_EVERY = 15;
const DIR = path.join(__dirname, 'sources');

// Chuẩn hóa một nguồn; ném lỗi (chữ tiếng Việt, không có dữ liệu) nếu sai hợp đồng.
function normalize(s) {
  if (!s || typeof s !== 'object') throw new Error('nguồn không phải đối tượng');
  if (!KEY_RE.test(String(s.key))) throw new Error(`key "${s.key}" không hợp lệ (a-z0-9_, bắt đầu bằng chữ)`);
  if (!Array.isArray(s.tables) || !s.tables.every((t) => TABLE_RE.test(String(t)))) throw new Error('tables phải là mảng tên bảng');
  for (const f of ['start', 'scan', 'body']) if (typeof s[f] !== 'function') throw new Error(`thiếu hàm ${f}`);
  if (typeof s.kind !== 'string' || !/^[a-z0-9_]{1,40}$/.test(s.kind)) throw new Error('kind không hợp lệ');
  if (typeof s.title !== 'string' || !s.title) throw new Error('thiếu title');
  return { key: s.key, tables: s.tables.map(String), every: Math.max(MIN_EVERY, Number(s.every) || MIN_EVERY), start: s.start, scan: s.scan,
    kind: s.kind, quiet: Math.max(0, Number(s.quiet ?? 60)), urgent: !!s.urgent, title: s.title, body: s.body, ref: typeof s.ref === 'string' ? s.ref : '', area: s.area || 'patients' };
}

// -> { sources: [...], errors: [{ file, error }] }. Tệp lỗi hoặc nguồn sai hợp đồng bị bỏ qua, nguồn khác vẫn chạy.
function loadSources(dir = DIR) {
  const sources = [], errors = [], seen = new Set();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort(); } catch { return { sources, errors }; }
  for (const f of files) {
    let list;
    try { list = require(path.join(dir, f)); } catch (e) { errors.push({ file: f, error: e.name }); continue; }
    for (const raw of [].concat(list || [])) {
      try {
        const s = normalize(raw);
        if (seen.has(s.key)) throw new Error(`trùng key ${s.key}`);
        seen.add(s.key); sources.push(s);
      } catch (e) { errors.push({ file: f, error: e.message }); }
    }
  }
  return { sources, errors };
}

module.exports = { loadSources, normalize, MIN_EVERY };
