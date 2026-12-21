// Phạm vi dữ liệu theo khu vực của một tài khoản.
//
// Phòng khám -> khu vực (regions) -> chi nhánh (branches.region_id). Tài khoản có khu vực chính (theo chi nhánh)
// và khu vực thêm (user_regions). Nhóm liên kết (region_links) cho các khu vực trong nhóm dùng chung một số phần
// dữ liệu (scopes). KHÔNG tự bắc cầu: nhóm {1,2} và nhóm {2,3} không cho KV1 thấy KV3.
// Chủ phòng khám thấy mọi khu vực.
//
// Dùng trong module: q.scope.sql('p.branch_id', 'patients') -> { sql, params } ghép vào WHERE;
// q.scope.has(branchId, 'records'); q.scope.branches('pharmacy'); q.scope.canAdminRegion(regionId).
const SCOPES = ['patients', 'records', 'pharmacy', 'staff', 'reports'];
const SCOPE_LABELS = {
  patients: 'Bệnh nhân & lịch hẹn', records: 'Bệnh án', pharmacy: 'Kho thuốc', staff: 'Nhân sự', reports: 'Báo cáo',
};

function makeScope(db, user) {
  const cache = {};
  const isOwner = user.kind === 'owner';
  // Đối tác không có phạm vi dữ liệu nội bộ: module tự lọc dữ liệu đối tác theo q.user.partner_id.
  if (user.kind === 'partner') {
    const none = () => [];
    return { isOwner: false, home: () => null, own: none, regions: none, branches: none, sql: () => ({ sql: '0=1', params: [] }), has: () => false,
      adminRegions: none, canAdminRegion: () => false, canAdminBranch: () => false, regionOfBranch: (bid) => db.get('SELECT region_id FROM branches WHERE id = ?', Number(bid) || 1)?.region_id ?? 1,
      summary: () => ({ owner: false, partner: true, home_region: null, regions: [], admin_regions: [], shared: Object.fromEntries(SCOPES.map(k => [k, []])) }) };
  }
  const roles = Array.isArray(user.roles) ? user.roles : String(user.roles || '').split(',').filter(Boolean);
  const allRegions = () => (cache.all ??= db.all('SELECT id FROM regions ORDER BY id').map(r => r.id));
  const regionOfBranch = (bid) => db.get('SELECT region_id FROM branches WHERE id = ?', Number(bid) || 1)?.region_id ?? 1;
  const home = () => (cache.home ??= regionOfBranch(user.branch_id || 1));
  const memberships = () => (cache.mem ??= db.all('SELECT region_id, is_admin FROM user_regions WHERE user_id = ?', user.id));
  const own = () => (cache.own ??= [...new Set([home(), ...memberships().map(m => m.region_id)])].sort((a, b) => a - b));

  function regions(kind = 'patients') {
    if (!SCOPES.includes(kind)) throw new Error(`Phạm vi không hợp lệ: ${kind}`);
    if (isOwner) return allRegions();
    const key = 'r:' + kind;
    if (cache[key]) return cache[key];
    const mine = new Set(own());
    const links = db.all('SELECT id, scopes FROM region_links WHERE active = 1').filter(l => String(l.scopes).split(',').includes(kind));
    for (const l of links) {
      const mem = db.all('SELECT region_id FROM region_link_members WHERE link_id = ?', l.id).map(x => x.region_id);
      if (mem.some(x => own().includes(x))) for (const x of mem) mine.add(x);
    }
    return (cache[key] = [...mine].sort((a, b) => a - b));
  }
  function branches(kind = 'patients') {
    const key = 'b:' + kind;
    if (cache[key]) return cache[key];
    const rs = regions(kind);
    if (!rs.length) return (cache[key] = []);
    return (cache[key] = db.all(`SELECT id FROM branches WHERE COALESCE(region_id, 1) IN (${rs.map(() => '?').join(',')}) ORDER BY id`, ...rs).map(b => b.id));
  }
  // Điều kiện SQL lọc theo chi nhánh. col do code truyền vào (không phải dữ liệu người dùng).
  function sql(col, kind = 'patients') {
    if (!/^[A-Za-z_][\w.]*$/.test(col)) throw new Error('Tên cột không hợp lệ');
    if (isOwner || regions(kind).length >= allRegions().length) return { sql: '1=1', params: [] };
    const b = branches(kind);
    return b.length ? { sql: `COALESCE(${col}, 1) IN (${b.map(() => '?').join(',')})`, params: b } : { sql: '0=1', params: [] };
  }
  const has = (branchId, kind = 'patients') => isOwner || branches(kind).includes(Number(branchId) || 1);
  const adminRegions = () => {
    if (isOwner) return allRegions();
    if (!roles.includes('admin')) return [];
    return (cache.adm ??= [...new Set([home(), ...memberships().filter(m => m.is_admin).map(m => m.region_id)])].sort((a, b) => a - b));
  };
  const canAdminRegion = (rid) => adminRegions().includes(Number(rid));
  const canAdminBranch = (bid) => canAdminRegion(regionOfBranch(bid));
  const summary = () => ({
    owner: isOwner, home_region: home(), regions: own(), admin_regions: adminRegions(),
    shared: Object.fromEntries(SCOPES.map(k => [k, regions(k)])),
  });
  return { isOwner, home, own, regions, branches, sql, has, adminRegions, canAdminRegion, canAdminBranch, regionOfBranch, summary };
}

module.exports = { SCOPES, SCOPE_LABELS, makeScope };
