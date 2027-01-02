// Tính toán giới hạn dung lượng mã nguồn Kiosk (tính theo KB) từ gói cước & phần mua thêm của phòng khám.
// Không dùng thư viện ngoài.
const DEFAULT_KIOSK_CODE_KB = 1024;      // 1 MB mặc định khi chạy đơn lẻ / chưa cấu hình gói
const HARD_MAX_KIOSK_CODE_KB = 16 * 1024; // 16 MB trần an toàn máy chủ khi gói đặt "Không giới hạn" (null)

function getKioskCodeLimits(tenant) {
  const limits = tenant?.limits;
  if (!limits || !Object.prototype.hasOwnProperty.call(limits, 'kiosk_code_kb')) {
    return {
      unlimited: false,
      kb: DEFAULT_KIOSK_CODE_KB,
      bytes: DEFAULT_KIOSK_CODE_KB * 1024,
      maxBody: 24e6,
    };
  }
  const raw = limits.kiosk_code_kb;
  if (raw === null || raw === undefined) {
    return {
      unlimited: true,
      kb: null,
      bytes: HARD_MAX_KIOSK_CODE_KB * 1024,
      maxBody: 24e6,
    };
  }
  const n = Math.max(0, Math.floor(Number(raw) || 0));
  const clampedKb = Math.min(n, HARD_MAX_KIOSK_CODE_KB);
  return {
    unlimited: false,
    kb: n,
    bytes: clampedKb * 1024,
    maxBody: Math.max(2 * 1024 * 1024, Math.min(24e6, Math.ceil(clampedKb * 1024 * 2) + 256 * 1024)),
  };
}

function formatKb(bytes) {
  return Math.max(1, Math.ceil(bytes / 1024));
}

function kioskCodeLimitError(label, actualBytes, limitInfo) {
  const actualKb = formatKb(actualBytes);
  if (limitInfo.unlimited) {
    return `${label} quá lớn (${actualKb} KB, vượt trần an toàn máy chủ ${HARD_MAX_KIOSK_CODE_KB} KB).`;
  }
  return `${label} quá lớn (${actualKb} KB / giới hạn gói cước ${limitInfo.kb} KB). Vui lòng rút gọn mã hoặc liên hệ quản trị nền tảng nâng dung lượng Kiosk.`;
}

module.exports = {
  DEFAULT_KIOSK_CODE_KB,
  HARD_MAX_KIOSK_CODE_KB,
  getKioskCodeLimits,
  kioskCodeLimitError,
};
