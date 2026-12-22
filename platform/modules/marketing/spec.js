// Danh sách tính năng của phần mềm cho trang /phan-mem/tinh-nang (Đợt 9, nhóm PM).
// Nguồn: docs/spec/01..14.json (đọc lúc chạy, giữ 10 phút); không có thư mục docs thì dùng spec-snapshot.json (chụp lúc viết,
// dạng [mã, tên, 'd' xong | 'p' một phần | 'x' khác]). Chỉ hiện tính năng 'done' và 'partial'; trạng thái khác không được nêu.
// Cách làm mới bản chụp: xem docs/modules/marketing.md.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '..', '..', 'docs', 'spec');
const SNAP = path.join(__dirname, 'spec-snapshot.json');

let cache = null;   // { at, map: Map(id -> { id, name, status }) }
function load() {
  if (cache && Date.now() - cache.at < 600e3) return cache.map;
  const map = new Map();
  try {
    for (let i = 1; i <= 14; i++) {
      const j = JSON.parse(fs.readFileSync(path.join(DIR, String(i).padStart(2, '0') + '.json'), 'utf8'));
      for (const f of j.features) map.set(f.id, { id: f.id, name: String(f.name), status: f.status === 'done' ? 'done' : f.status === 'partial' ? 'partial' : 'other' });
    }
  } catch {
    map.clear();
    for (const [id, name, s] of JSON.parse(fs.readFileSync(SNAP, 'utf8'))) map.set(id, { id, name, status: s === 'd' ? 'done' : s === 'p' ? 'partial' : 'other' });
  }
  cache = { at: Date.now(), map };
  return map;
}

// r('TD', 1, 28) -> ['TD-01', ..., 'TD-28']
const r = (p, a, b) => Array.from({ length: b - a + 1 }, (_, k) => `${p}-${String(a + k).padStart(2, '0')}`);

// Nhóm tính năng (mỗi nhóm một trang /phan-mem/tinh-nang/<slug>). Mã trùng nhóm khác thì chỉ tính ở nhóm đầu tiên chứa nó.
const GROUPS = [
  { slug: 'tiep-don', name: 'Tiếp đón và lịch hẹn', ids: r('TD', 1, 28), related: ['kham-benh', 'cham-soc-khach-hang', 'app-nguoi-benh'] },
  { slug: 'kham-benh', name: 'Khám bệnh và kê đơn', ids: [...r('KB', 1, 18), ...r('KB', 23, 30)], related: ['xet-nghiem-cdha', 'nha-thuoc', 'tiep-don'] },
  { slug: 'xet-nghiem-cdha', name: 'Xét nghiệm và chẩn đoán hình ảnh', ids: [...r('KB', 19, 22), 'KT-25', 'QL-32', ...r('CH', 1, 10), ...r('DT', 4, 12)], related: ['kham-benh', 'doi-tac', 'app-nhan-vien'] },
  { slug: 'nha-thuoc', name: 'Kho thuốc và nhà thuốc', ids: [...r('KT', 1, 21), 'KT-28', 'KT-29', 'KT-36', 'KT-37'], related: ['giao-thuoc', 'tai-chinh', 'doi-tac'] },
  { slug: 'tai-chinh', name: 'Thu phí, bảo hiểm và hóa đơn', ids: r('TC', 1, 28), related: ['nha-thuoc', 'nhan-su-luong', 'quan-tri'] },
  { slug: 'nhan-su-luong', name: 'Nhân sự và lương', ids: r('NS', 1, 28), related: ['quan-tri', 'tai-chinh', 'app-nhan-vien'] },
  { slug: 'cham-soc-khach-hang', name: 'Chăm sóc khách hàng', ids: r('QL', 1, 11), related: ['tin-nhan-sms-email', 'tiep-don', 'app-nguoi-benh'] },
  { slug: 'quan-tri', name: 'Quản trị, báo cáo và an toàn dữ liệu', ids: [...r('QL', 12, 31), ...r('QL', 33, 35), 'DN-08', 'DN-09'], related: ['tai-chinh', 'nhan-su-luong', 'trang-web'] },
  { slug: 'giao-thuoc', name: 'Giao thuốc tận nơi', ids: [...r('GT', 1, 29), 'DT-14'], related: ['nha-thuoc', 'doi-tac', 'app-nhan-vien'] },
  { slug: 'app-nguoi-benh', name: 'App cho người bệnh', ids: [...r('AB', 1, 22), ...r('DN', 3, 7)], related: ['tiep-don', 'tin-nhan-sms-email', 'xet-nghiem-cdha'] },
  { slug: 'doi-tac', name: 'Cổng đối tác', ids: ['KT-22', 'KT-23', 'KT-24', 'KT-26', 'KT-27', ...r('KT', 30, 35), ...r('DT', 1, 3), 'DT-13'], related: ['xet-nghiem-cdha', 'giao-thuoc', 'nha-thuoc'] },
  { slug: 'app-nhan-vien', name: 'App nhân viên trên điện thoại', ids: r('NV', 1, 20), related: ['kham-benh', 'tiep-don', 'quan-tri'] },
  { slug: 'trang-web', name: 'Trang web phòng khám và dùng thử', ids: r('WB', 1, 12), related: ['app-nguoi-benh', 'tiep-don', 'quan-tri'] },
  { slug: 'tin-nhan-sms-email', name: 'Tin nhắn SMS, email và thông báo', ids: [...r('SM', 1, 13), 'DN-01', 'DN-02', 'DN-10', ...r('TB', 1, 6)], related: ['cham-soc-khach-hang', 'app-nguoi-benh', 'tiep-don'] },
];

const bySlug = new Map(GROUPS.map((g) => [g.slug, g]));

// Tính năng của một nhóm: [{ id, name, status: 'done' | 'partial' }] (bỏ mã không có trong spec và trạng thái khác).
function featuresOf(slug) {
  const g = bySlug.get(slug);
  if (!g) return [];
  const spec = load(), taken = new Set();
  for (const o of GROUPS) { if (o === g) break; for (const id of o.ids) taken.add(id); }
  return g.ids.filter((id) => !taken.has(id)).map((id) => spec.get(id)).filter((f) => f && f.status !== 'other');
}

module.exports = { GROUPS, bySlug, featuresOf, load };
