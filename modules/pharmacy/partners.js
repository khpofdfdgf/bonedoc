// Đối tác (bảo hiểm, xét nghiệm, bệnh viện chuyển tuyến) và hợp đồng.
const U = require('./util');
const { today, isDate, has } = U;

const TYPES = ['insurance', 'lab', 'hospital', 'other', 'buyer', 'logistics', 'imaging'];   // buyer: đối tác mua thuốc (B2B); logistics: vận chuyển; imaging: trung tâm CĐHA (CT, MRI...)

function routes(r, ctx) {
  const { db } = ctx;
  const RD = ['manager', 'accountant', 'receptionist'], WR = ['manager', 'accountant'];

  const contractStatus = (c, t = today()) => c.terminated ? 'terminated' : c.end_date < t ? 'expired' : c.start_date > t ? 'upcoming' : 'active';
  const withStatus = (c) => ({ ...c, status: contractStatus(c) });

  r.get('/api/ph/partners', RD, (q) => {
    const { type, active, search } = q.query, like = search ? `%${String(search).toLowerCase()}%` : null;
    return db.all(`SELECT * FROM ph_partners WHERE (? IS NULL OR active = ?) AND (? IS NULL OR lower(name) LIKE ? OR lower(code) LIKE ?) ORDER BY name`,
      active ?? null, active ?? null, like, like, like).filter(p => !type || p.types.split(',').includes(type)).map(p => ({ ...p, types: p.types.split(',') }));
  });
  // Danh sách rút gọn (id, tên) cho người chọn đối tác khi lập phiếu xét nghiệm/chuyển tuyến: bác sĩ, kỹ thuật viên không xem hồ sơ pháp lý đối tác.
  r.get('/api/ph/partner-options', ['doctor', 'technician', 'nurse', 'receptionist', 'manager', 'accountant'], (q) => {
    const t = String(q.query.type || '');
    if (!['lab', 'hospital', 'insurance', 'imaging'].includes(t)) q.fail(400, 'type phải là lab | hospital | insurance | imaging');
    return db.all('SELECT id, name, types FROM ph_partners WHERE active = 1 ORDER BY name').filter(p => p.types.split(',').includes(t)).map(p => ({ id: p.id, name: p.name }));
  });
  const cleanTypes = (q, t) => {
    const ts = [...new Set([].concat(t || []))];
    if (!ts.length || ts.some(x => !TYPES.includes(x))) q.fail(400, `Loại đối tác phải thuộc: ${TYPES.join(', ')}`);
    return ts.join(',');
  };
  // Hồ sơ đối tác mua thuốc: giấy chứng nhận đủ điều kiện kinh doanh dược (số + hạn), nhóm giá, hạn mức, kỳ hạn thanh toán 7/15/30 ngày.
  const b2bFields = (q, b, types) => {
    const o = {}, isBuyer = String(types).split(',').includes('buyer');
    for (const k of ['license_no', 'license_expiry', 'group_id', 'credit_limit', 'payment_days', 'branch_id', 'facility_type', 'license_address', 'license_copy_ref']) if (b[k] !== undefined) o[k] = b[k];
    if (o.license_expiry && !isDate(o.license_expiry)) q.fail(400, 'Hạn giấy chứng nhận không hợp lệ (YYYY-MM-DD)');
    if (o.payment_days !== undefined && ![7, 15, 30].includes(o.payment_days)) q.fail(400, 'Kỳ hạn thanh toán chỉ nhận 7, 15 hoặc 30 ngày');
    if (o.credit_limit !== undefined && !(Number.isInteger(o.credit_limit) && o.credit_limit >= 0)) q.fail(400, 'Hạn mức công nợ phải là số nguyên >= 0');
    if (o.group_id != null && !db.get('SELECT 1 AS x FROM ph_price_groups WHERE id = ?', o.group_id)) q.fail(400, 'Nhóm giá không tồn tại');
    if (o.facility_type != null && !U.buyerTypes(q.legal).includes(o.facility_type)) q.fail(400, 'Loại cơ sở phải thuộc: ' + U.buyerTypes(q.legal).join(', '));
    if (o.branch_id != null && (!U.isWholesale(db, o.branch_id) || (q.scope && !q.scope.has(o.branch_id, 'pharmacy')))) q.fail(400, 'Kho xuất hàng phải là kho bán buôn (loại wholesale) trong phạm vi của bạn');
    if (isBuyer && b.active !== 0 && b.active !== false && b.license_no !== undefined && !String(b.license_no || '').trim()) q.fail(400, 'Đối tác mua thuốc cần số giấy chứng nhận đủ điều kiện kinh doanh dược');
    return o;
  };
  r.post('/api/ph/partners', WR, (q) => {
    const b = q.body;
    if (!b.name) q.fail(400, 'Thiếu tên đối tác');
    const types = cleanTypes(q, b.types);
    const extra = b2bFields(q, b, types);
    const code = b.code || 'DT' + String(db.get('SELECT COALESCE(MAX(id),0)+1 AS n FROM ph_partners').n).padStart(4, '0');
    const { id } = db.run(`INSERT INTO ph_partners(code, name, types, tax_code, address, contact, phone, email, bank_account, notes, license_no, license_expiry, group_id, credit_limit, payment_days, branch_id, facility_type, license_address, license_copy_ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      code, b.name, types, b.tax_code ?? null, b.address ?? null, b.contact ?? null, b.phone ?? null, b.email ?? null, b.bank_account ?? null, b.notes ?? null,
      extra.license_no ?? null, extra.license_expiry ?? null, extra.group_id ?? null, extra.credit_limit ?? 0, extra.payment_days ?? 30, extra.branch_id ?? null, extra.facility_type ?? null, extra.license_address ?? null, extra.license_copy_ref ?? null);
    q.audit('create', 'ph_partner', id, { code, types }); return { id, code };
  });
  r.put('/api/ph/partners/:id', WR, (q) => {
    const id = Number(q.params.id), cur = db.get('SELECT * FROM ph_partners WHERE id = ?', id);
    if (!cur) q.fail(404, 'Không thấy đối tác');
    const b = { ...q.body }; if (b.types !== undefined) b.types = cleanTypes(q, b.types);
    Object.assign(b, b2bFields(q, b, b.types ?? cur.types));
    const sets = ['name', 'types', 'tax_code', 'address', 'contact', 'phone', 'email', 'bank_account', 'notes', 'active', 'license_no', 'license_expiry', 'group_id', 'credit_limit', 'payment_days', 'branch_id', 'facility_type', 'license_address', 'license_copy_ref'].filter(k => b[k] !== undefined);
    for (const k of sets) db.run(`UPDATE ph_partners SET ${k} = ? WHERE id = ?`, typeof b[k] === 'boolean' ? +b[k] : b[k], id);
    q.audit('update', 'ph_partner', id, Object.fromEntries(sets.map(k => [k, { old: cur[k], new: b[k] }]))); return { ok: true };
  });   // không xóa đối tác: ngừng hợp tác bằng active = 0
  r.get('/api/ph/partners/:id', RD, (q) => {
    const p = db.get('SELECT * FROM ph_partners WHERE id = ?', Number(q.params.id));
    if (!p) q.fail(404, 'Không thấy đối tác');
    return { ...p, types: p.types.split(','), contracts: db.all('SELECT * FROM ph_contracts WHERE partner_id = ? ORDER BY start_date DESC', p.id).map(withStatus) };
  });

  // ---------- Hợp đồng
  const overlap = (partner_id, scope, start, end, selfId) => db.all('SELECT * FROM ph_contracts WHERE partner_id = ? AND terminated = 0 AND id <> ?', partner_id, selfId ?? 0)
    .find(c => c.scope.trim().toLowerCase() === String(scope || '').trim().toLowerCase() && c.start_date <= end && start <= c.end_date);
  const check = (q, c, selfId) => {
    if (!isDate(c.start_date) || !isDate(c.end_date)) q.fail(400, 'Ngày bắt đầu/kết thúc không hợp lệ (YYYY-MM-DD)');
    if (c.end_date < c.start_date) q.fail(400, 'Ngày kết thúc phải sau ngày bắt đầu');
    if (!(c.commission_pct >= 0 && c.commission_pct <= 100)) q.fail(400, 'Tỷ lệ hoa hồng phải trong 0..100');
    const o = overlap(c.partner_id, c.scope, c.start_date, c.end_date, selfId);
    if (o) q.fail(409, `Chồng lấn thời gian với hợp đồng ${o.contract_no} cùng phạm vi`);
  };
  r.get('/api/ph/contracts', RD, (q) => {
    const rows = db.all('SELECT c.*, p.name AS partner_name FROM ph_contracts c JOIN ph_partners p ON p.id = c.partner_id WHERE (? IS NULL OR c.partner_id = ?) ORDER BY c.end_date', q.query.partner_id ?? null, q.query.partner_id ?? null).map(withStatus);
    return q.query.status ? rows.filter(x => x.status === q.query.status) : rows;
  });
  r.post('/api/ph/contracts', WR, (q) => {
    const b = { scope: '', commission_pct: 0, ...q.body };
    if (!b.contract_no) q.fail(400, 'Thiếu số hợp đồng');
    const p = db.get('SELECT * FROM ph_partners WHERE id = ?', b.partner_id);
    if (!p) q.fail(404, 'Không thấy đối tác');
    if (!p.active) q.fail(409, 'Đối tác đã ngừng hợp tác');
    check(q, b);
    const { id } = db.run(`INSERT INTO ph_contracts(contract_no, partner_id, type, start_date, end_date, scope, payment_terms, commission_pct, attachment, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      b.contract_no, b.partner_id, b.type ?? null, b.start_date, b.end_date, b.scope, b.payment_terms ?? null, b.commission_pct, b.attachment ?? null, q.user.id);
    q.audit('create', 'ph_contract', id, { contract_no: b.contract_no }); return { id };
  });
  const snapshot = (c, userId) => db.run('INSERT INTO ph_contract_versions(contract_id, version, snapshot, changed_by) VALUES (?,?,?,?)', c.id, c.version, JSON.stringify(c), userId);
  r.put('/api/ph/contracts/:id', WR, (q) => {
    const id = Number(q.params.id), cur = db.get('SELECT * FROM ph_contracts WHERE id = ?', id);
    if (!cur) q.fail(404, 'Không thấy hợp đồng');
    if (cur.terminated) q.fail(409, 'Hợp đồng đã chấm dứt');
    const b = { ...cur };
    for (const k of ['type', 'start_date', 'end_date', 'scope', 'payment_terms', 'commission_pct', 'attachment']) if (q.body[k] !== undefined) b[k] = q.body[k];
    check(q, b, id);
    return db.tx(() => {
      snapshot(cur, q.user.id);   // lưu phiên bản trước khi sửa
      db.run(`UPDATE ph_contracts SET type=?, start_date=?, end_date=?, scope=?, payment_terms=?, commission_pct=?, attachment=?, version=version+1, updated_by=? WHERE id=?`,
        b.type, b.start_date, b.end_date, b.scope, b.payment_terms, b.commission_pct, b.attachment, q.user.id, id);
      q.audit('update', 'ph_contract', id, { old: { end_date: cur.end_date, commission_pct: cur.commission_pct }, new: { end_date: b.end_date, commission_pct: b.commission_pct } });
      return { version: cur.version + 1 };
    });
  });
  r.post('/api/ph/contracts/:id/terminate', WR, (q) => {
    const id = Number(q.params.id), cur = db.get('SELECT * FROM ph_contracts WHERE id = ?', id);
    if (!cur) q.fail(404, 'Không thấy hợp đồng');
    if (!q.body.reason) q.fail(400, 'Phải có lý do chấm dứt');
    snapshot(cur, q.user.id);
    db.run('UPDATE ph_contracts SET terminated = 1, terminated_reason = ?, version = version + 1, updated_by = ? WHERE id = ?', q.body.reason, q.user.id, id);
    q.audit('terminate', 'ph_contract', id, { reason: q.body.reason }); return { ok: true };
  });
  r.get('/api/ph/contracts/:id/versions', RD, (q) => db.all('SELECT * FROM ph_contract_versions WHERE contract_id = ? ORDER BY version', Number(q.params.id)).map(v => ({ ...v, snapshot: JSON.parse(v.snapshot) })));
  // Hợp đồng đang hiệu lực tại một ngày (để áp bảng giá/hoa hồng cho giao dịch mới)
  r.get('/api/ph/contracts/effective', RD, (q) => {
    const date = q.query.date ?? today();
    return db.all('SELECT * FROM ph_contracts WHERE partner_id = ? AND terminated = 0 AND start_date <= ? AND end_date >= ?', q.query.partner_id ?? 0, date, date).map(withStatus);
  });
  // Hợp đồng sắp hết hạn theo mốc cấu hình (mặc định 60/30/7 ngày)
  r.get('/api/ph/contracts/expiring', RD, (q) => {
    const t = today(), tiers = [...U.config(db, q.legal).contract_warn_days].sort((a, b) => a - b);
    return db.all('SELECT c.*, p.name AS partner_name FROM ph_contracts c JOIN ph_partners p ON p.id = c.partner_id WHERE c.terminated = 0 AND c.end_date >= ? ORDER BY c.end_date', t)
      .map(c => ({ ...c, days_left: U.daysBetween(t, c.end_date) })).map(c => ({ ...c, tier: tiers.find(x => c.days_left <= x) })).filter(c => c.tier !== undefined);
  });
}

module.exports = { routes, TYPES };
