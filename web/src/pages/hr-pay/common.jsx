// Mã dùng chung của nhóm Nhân sự - Lương (hr_payroll, hr_adjust, hr_shifts, hr_timesheet, hr_attendance, hr_kpi).
import { useCallback, useRef, useState } from 'react';
import { ApiError } from '../../lib/api.js';
import { useApi } from '../../lib/hooks.js';
import { addDays, today } from '../../lib/format.js';
import { Button, Empty, Field, Loading, Modal, Tag, toast } from '../../ui/index.js';
import { PW_RULE, downloadProtectedPdf, passwordError } from './pdfPassword.js';

// Nút "Tải PDF có mật khẩu" (B-8): hộp nhập mật khẩu hai lần, rồi tải bằng POST. Mật khẩu chỉ nằm trong hộp này, không lưu ở đâu.
export function ProtectedPdfButton({ slipId }) {
  const [open, setOpen] = useState(false), [pw, setPw] = useState(''), [again, setAgain] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const close = () => { setOpen(false); setPw(''); setAgain(''); setErr(''); };
  const submit = async (e) => {
    e.preventDefault();
    const bad = passwordError(pw, again);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    try { await downloadProtectedPdf(slipId, pw); close(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>Tải PDF có mật khẩu</Button>
      <Modal open={open} title="Tải PDF có mật khẩu" icon="lock" onClose={close}
        footer={<><Button onClick={close}>Hủy</Button><Button variant="pri" type="submit" form={`pdfpw-${slipId}`} disabled={busy}>Tải PDF</Button></>}>
        <form id={`pdfpw-${slipId}`} onSubmit={submit} autoComplete="off">
          <p>Đặt mật khẩu để mở tệp PDF. {PW_RULE} Mật khẩu không được lưu: quên thì tải lại và đặt mật khẩu mới.</p>
          <Field label="Mật khẩu"><input name="pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus /></Field>
          <Field label="Nhập lại mật khẩu"><input name="pw2" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></Field>
          {err && <p className="err" role="alert">{err}</p>}
        </form>
      </Modal>
    </>
  );
}

// Tài khoản đã liên kết hồ sơ nhân viên chưa? (/api/hr/me trả { employee: null } khi chưa liên kết, không phải lỗi)
export function useLinked() {
  const st = useApi('/api/hr/me');
  return { linked: !!st.data?.employee, employee: st.data?.employee || null, ready: st.data !== undefined || !!st.error, error: st.error };
}

export const UNLINKED_TEXT = 'Tài khoản này chưa liên kết hồ sơ nhân viên. Nhờ bộ phận Nhân sự liên kết hồ sơ để dùng chức năng này.';
export const Unlinked = ({ icon = 'user', text = UNLINKED_TEXT }) => <Empty text={text} icon={icon} />;

// Chờ biết trạng thái liên kết rồi mới hiện nội dung
export function WhenReady({ link, children }) {
  if (!link.ready) return <Loading />;
  return children;
}

// Chạy một thao tác ghi: báo thành công, tải lại (after), lỗi API đã có toast. Trả kết quả (hoặc undefined khi lỗi).
export function useDo(after) {
  const [busy, setBusy] = useState(false);
  const ref = useRef(after);
  ref.current = after;
  const run = useCallback(async (fn, ok) => {
    setBusy(true);
    try {
      const r = await fn();
      if (ok) toast(typeof ok === 'function' ? ok(r) : ok);
      if (ref.current) await ref.current(r);
      return r === undefined ? true : r;
    } catch (e) {
      if (!(e instanceof ApiError)) { console.error(e); toast(e.message || String(e), true); }
      return undefined;
    } finally { setBusy(false); }
  }, []);
  return [run, busy];
}

// Nhãn trạng thái: map = { status: [tone, text] }
export const StatusTag = ({ status, map }) => {
  const m = map[status];
  return <Tag tone={m ? m[0] : 'warn'}>{m ? m[1] : String(status ?? '')}</Tag>;
};

export const REQ_STATUS = {
  pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'], cancelled: ['bad', 'Đã hủy'],
  revoked: ['bad', 'Đã thu hồi'], paid: ['ok', 'Đã chi'],
};

// Thứ Hai của tuần chứa ngày d (YYYY-MM-DD)
export function mondayOf(d = today()) {
  const x = new Date(String(d).slice(0, 10) + 'T00:00:00');
  return addDays(d, -((x.getDay() + 6) % 7));
}

export const sumBy = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);

// Ghi chú pháp lý hiển thị cùng dữ liệu lương (tham số cụ thể do máy chủ cấu hình theo ngày hiệu lực)
export const LEGAL = {
  tax: 'Thuế TNCN tính theo biểu lũy tiến từng phần, sau khi trừ bảo hiểm bắt buộc, giảm trừ bản thân và người phụ thuộc đã đăng ký. Mức giảm trừ và biểu thuế lấy theo ngày hiệu lực cấu hình trên máy chủ.',
  insurance: 'Lương đóng BHXH, BHYT, BHTN không thấp hơn lương tối thiểu vùng và không vượt trần theo quy định tại ngày của kỳ lương. Tỷ lệ đóng của người lao động và đơn vị lấy từ tham số pháp lý của hệ thống.',
  overtime: 'Làm thêm giờ được trả ít nhất 150% (ngày thường), 200% (ngày nghỉ hằng tuần), 300% (ngày lễ, Tết) đơn giá giờ làm việc. Làm việc ban đêm được trả thêm ít nhất 30%; làm thêm giờ vào ban đêm được trả thêm 20% tiền lương làm việc ban ngày (Bộ luật Lao động 2019, Điều 98). Chỉ làm thêm khi người lao động đồng ý và trong giới hạn giờ làm thêm theo luật.',
  minWage: 'Lương cơ bản trên hợp đồng không được thấp hơn lương tối thiểu vùng nơi đơn vị đặt trụ sở. Phiếu lương có cảnh báo khi vi phạm.',
};
