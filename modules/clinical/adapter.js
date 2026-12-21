// Adapter "Đơn thuốc quốc gia" (liên thông đơn thuốc). CHỈ CÓ CHẾ ĐỘ 'mock': không gọi mạng.
// Khi triển khai thật: cần đăng ký cơ sở KCB với Cục Quản lý Khám, chữa bệnh / hệ thống đơn thuốc quốc gia
// để có mã cơ sở, tài khoản kết nối và đặc tả API chính thức; sau đó bổ sung chế độ 'live' tại đây.
// Cấu trúc payload dưới đây là cấu trúc dự kiến, cần đối chiếu với đặc tả chính thức của đơn vị tiếp nhận.
const crypto = require('node:crypto');

function buildPayload({ rx, items, patient, doctor, branch, weight }) {
  return {
    ma_co_so_kcb: branch?.license_no || null,
    ten_co_so_kcb: branch?.name || null,
    ma_don_thuoc_noi_bo: rx.code,
    loai_don_thuoc: rx.rx_type,                    // normal | narcotic | psychotropic | traditional
    ngay_gio_ke_don: rx.issued_at,
    bac_si: { ho_ten: doctor.full_name, so_cchn: doctor.practice_license_no },
    benh_nhan: {
      ma_bn: patient.code, ho_ten: patient.full_name, ngay_sinh: patient.dob, gioi_tinh: patient.gender,
      dia_chi: patient.address, can_nang_kg: weight ?? null, ma_the_bhyt: patient.insurance_no || null,
      nguoi_giam_ho: patient.guardian_name || null,
    },
    chan_doan: { ma_icd10: rx.diagnosis_icd, mo_ta: rx.diagnosis_text },
    thuoc: items.map((i, idx) => ({
      stt: idx + 1, ten_hoat_chat: i.active_ingredient, ham_luong: i.strength, ten_thuoc: i.drug_name,
      dang_bao_che: i.dosage_form, so_dang_ky: i.registration_no, so_luong: i.quantity, don_vi: i.unit,
      lieu_dung: i.dose, so_lan_ngay: i.frequency, duong_dung: i.route, so_ngay: i.days, cach_dung: i.instructions,
    })),
    loi_dan: rx.advice || null,
    ngay_tai_kham: rx.followup_date || null,
  };
}

function submit(payload, mode = 'mock') {
  if (mode !== 'mock') throw new Error('Chỉ hỗ trợ chế độ mock; cần đăng ký với cơ quan quản lý để dùng chế độ thật');
  const digest = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return {
    mode: 'mock',
    national_rx_code: 'MOCK-' + digest.slice(0, 16).toUpperCase(),
    accepted: true,
    note: 'Mô phỏng. Chưa gửi tới hệ thống đơn thuốc quốc gia; cần đăng ký với cơ quan quản lý/nhà cung cấp.',
  };
}

module.exports = { buildPayload, submit };
