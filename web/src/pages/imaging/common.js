// Dùng chung cho các trang CĐHA đối tác (nhóm HA): nhãn, định dạng, hàm tải ảnh cho DicomViewer.
import { clinic } from '../../lib/api.js';
import { date } from '../../lib/format.js';

export const MODALITIES = { CT: 'CT (cắt lớp vi tính)', MR: 'MRI (cộng hưởng từ)', XR: 'X-quang', US: 'Siêu âm', MG: 'Nhũ ảnh', OT: 'Khác' };
export const PRIORITIES = { routine: 'Thường', urgent: 'Ưu tiên', stat: 'Khẩn' };
export const STATUS = {
  sent: ['warn', 'Đã gửi'], scheduled: ['warn', 'Đã hẹn'], in_progress: ['warn', 'Đang chụp'], submitted: ['ok', 'Đã nộp kết quả'], completed: ['ok', 'Đã nhận kết quả'], cancelled: ['bad', 'Đã hủy'],
};
// Trạng thái báo cáo (report_state của máy chủ): [màu, nhãn]
export const REPORT_STATE = { draft: ['warn', 'Nháp'], signed: ['ok', 'Đã ký'], pdf: ['ok', 'PDF của trung tâm'], returned: ['bad', 'Bị trả lại'] };
export const SOURCE_LABEL = { doctor: 'Bác sĩ đọc phim ký trên hệ thống (chữ ký mô phỏng)', pdf: 'PDF kết quả của trung tâm' };
export const PDF_NOTICE = 'PDF do đối tác tải lên, chữ ký chưa được xác thực trong phần mềm.';
export const MATCH = { ok: 'Khớp hồ sơ', mismatch: 'LỆCH hồ sơ', unknown: 'Không có thông tin để đối chiếu' };

export const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
export const stamp = (s) => date(s);   // UTC (created_at...) đổi sang giờ Việt Nam; giờ hẹn / chụp máy chủ ghi giờ địa phương giữ nguyên

// Tải tệp ảnh có cookie phiên (DicomViewer gọi để lấy ArrayBuffer)
export async function loadBuffer(url) {
  const h = { 'X-Requested-With': 'clinic' };
  const c = clinic();
  if (c) h['X-Clinic'] = c;
  const r = await fetch(url, { credentials: 'same-origin', headers: h });
  if (!r.ok) throw new Error(`Không tải được ảnh (${r.status})`);
  return r.arrayBuffer();
}
