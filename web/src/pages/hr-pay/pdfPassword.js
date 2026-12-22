// Tải PDF phiếu lương có mật khẩu (B-8). Mật khẩu KHÔNG đi trên URL: gửi bằng POST (thân JSON), nhận lại tệp rồi lưu.
// Không lưu mật khẩu ở đâu cả (không localStorage, không trạng thái ngoài hộp nhập).
import { clinic } from '../../lib/api.js';

export const PW_RULE = 'Tối thiểu 8 ký tự, có cả chữ và số.';

// Trả lời lỗi bằng tiếng Việt, hoặc '' khi hợp lệ. Cùng luật với máy chủ (modules/hr/docs.js).
export function passwordError(pw, again) {
  if (pw.length < 8) return 'Mật khẩu tối thiểu 8 ký tự';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Mật khẩu cần có cả chữ và số';
  if (pw !== again) return 'Hai lần nhập mật khẩu chưa giống nhau';
  return '';
}

export async function downloadProtectedPdf(slipId, password) {
  const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' };
  if (clinic()) h['X-Clinic'] = clinic();
  const r = await fetch(`/api/hr/payslips/${slipId}/pdf`, { method: 'POST', headers: h, body: JSON.stringify({ password }), credentials: 'same-origin' });
  if (!r.ok) {
    const d = (r.headers.get('content-type') || '').includes('json') ? await r.json().catch(() => ({})) : {};
    throw new Error(d.error || `Không tải được PDF (${r.status})`);
  }
  const cd = r.headers.get('content-disposition') || '';
  const name = /filename="?([^";]+)"?/i.exec(cd)?.[1] || `phieu-luong-${slipId}.pdf`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
