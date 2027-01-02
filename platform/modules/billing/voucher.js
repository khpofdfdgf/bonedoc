// Logic kiểm tra & áp mã giảm giá (voucher) cho gói cước nền tảng.
// Quy tắc làm tròn: nếu mức giảm >= giá trị đơn hàng (xuống 0 đồng hoặc âm/dư), luôn làm tròn về 0 đồng.
const VOUCHER_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,29}$/;

const normalizeCode = (raw) => String(raw ?? '').trim().toUpperCase();

const parseJson = (s, d) => {
  if (s == null || s === '') return d;
  try {
    const v = JSON.parse(s);
    return v ?? d;
  } catch {
    return d;
  }
};

function todayVn() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
}

function shapeVoucher(row) {
  if (!row) return null;
  return {
    ...row,
    active: !!row.active,
    plan_codes: parseJson(row.plan_codes, []),
  };
}

function evaluateVoucher(pdb, rawCode, { subtotal = 0, planCode = null, today = todayVn() } = {}) {
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false, error: 'Chưa nhập mã giảm giá' };
  const row = pdb.get('SELECT * FROM bill_vouchers WHERE code = ?', code);
  if (!row) return { ok: false, error: `Không tìm thấy mã giảm giá "${code}"` };
  if (!row.active) return { ok: false, error: `Mã giảm giá "${code}" đang tạm khóa` };
  if (row.valid_from && today < row.valid_from) return { ok: false, error: `Mã giảm giá "${code}" chưa đến ngày áp dụng (${row.valid_from})` };
  if (row.valid_to && today > row.valid_to) return { ok: false, error: `Mã giảm giá "${code}" đã hết hạn (${row.valid_to})` };
  if (row.max_uses != null && row.used_count >= row.max_uses) return { ok: false, error: `Mã giảm giá "${code}" đã hết lượt sử dụng` };

  const plans = parseJson(row.plan_codes, []);
  if (plans.length && planCode && !plans.includes(planCode)) {
    return { ok: false, error: `Mã giảm giá "${code}" không áp dụng cho gói "${planCode}"` };
  }

  const base = Math.max(0, Math.round(Number(subtotal) || 0));
  if (row.min_order > 0 && base < row.min_order) {
    return { ok: false, error: `Đơn tối thiểu để dùng mã "${code}" là ${row.min_order.toLocaleString('vi-VN')} ₫` };
  }

  let rawDiscount = 0;
  if (row.kind === 'percent') {
    rawDiscount = Math.round(base * (Number(row.value) || 0) / 100);
    if (row.max_discount != null && rawDiscount > row.max_discount) {
      rawDiscount = row.max_discount;
    }
  } else {
    rawDiscount = Math.round(Number(row.value) || 0);
  }

  // Làm tròn về 0 đồng nếu mã giảm giá >= giá trị hóa đơn (không để âm tiền)
  const discount = Math.min(base, Math.max(0, rawDiscount));
  const finalSubtotal = Math.max(0, base - discount);
  const clampedToZero = rawDiscount >= base && base > 0;

  return {
    ok: true,
    voucher: shapeVoucher(row),
    code: row.code,
    raw_discount: rawDiscount,
    discount,
    subtotal_after: finalSubtotal,
    clamped_to_zero: clampedToZero,
  };
}

module.exports = {
  VOUCHER_CODE_RE,
  normalizeCode,
  shapeVoucher,
  evaluateVoucher,
};
