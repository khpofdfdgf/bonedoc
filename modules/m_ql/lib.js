// Hàm dùng chung của module m_ql (app Quản lý trên điện thoại, nhóm QL đợt 4). Không giữ trạng thái.
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => fmtDate(new Date());
const addDays = (s, n) => { const d = new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n); return fmtDate(d); };
const nowLocal = () => { const d = new Date(); return `${fmtDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };

const tableExists = (db, name) => !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?", name);
const hasTables = (db, tables) => tables.every((t) => tableExists(db, t));

// Phút đã trôi qua từ một mốc thời gian lưu trong CSDL: 'YYYY-MM-DDTHH:mm:ss' (giờ máy chủ) hoặc 'YYYY-MM-DD HH:mm:ss' (CURRENT_TIMESTAMP, UTC).
const parseTs = (s) => {
  if (!s) return NaN;
  const t = String(s);
  return t.includes(' ') ? Date.parse(t.replace(' ', 'T') + 'Z') : Date.parse(t);
};
const minutesSince = (s) => { const t = parseTs(s); return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null; };
const isoOf = (s) => { const t = parseTs(s); return Number.isFinite(t) ? new Date(t).toISOString() : (s ? String(s) : null); };

// Che bớt số định danh dài (CCCD, tài khoản ngân hàng, mã số thuế): chỉ giữ 4 ký tự cuối.
const mask = (v) => { const s = String(v ?? ''); return s.length > 4 ? '•'.repeat(Math.min(8, s.length - 4)) + s.slice(-4) : s; };
const clip = (v, n = 120) => { const s = String(v ?? '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// Chi nhánh nằm trong phạm vi của người dùng cho kho thuốc: chi nhánh của mình, hoặc nằm trong phạm vi khu vực (như pharmacy/util.js inScope + branchOf).
const phBranchOk = (q, branchId) => Number(branchId || 1) === Number(q.user.branch_id || 1) || q.scope.has(branchId, 'pharmacy');

// Lý do chặn duyệt thuốc kiểm soát đặc biệt (pharmacy/util.js needLicense): chỉ dược sĩ có chứng chỉ hành nghề còn hạn. null = không bị chặn.
const ctrlBlock = (q) => {
  if (!q.user.roles.includes('pharmacist')) return 'Thuốc kiểm soát đặc biệt: chỉ dược sĩ có chứng chỉ hành nghề được duyệt';
  const lic = q.checkLicense(q.user.id);
  return lic.ok ? null : 'Thuốc kiểm soát đặc biệt: ' + lic.reason;
};

module.exports = { today, addDays, nowLocal, tableExists, hasTables, parseTs, minutesSince, isoOf, mask, clip, phBranchOk, ctrlBlock };
