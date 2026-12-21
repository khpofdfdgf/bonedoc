// Quyền riêng tư và dữ liệu của tôi: xem phần dữ liệu app giữ, tải bản sao (JSON), xóa tài khoản. Cả hai việc cuối cần xác nhận lại bằng OTP
// (papi tự mở hộp nhập mã khi máy chủ báo need_elevation). Bệnh án do từng phòng khám giữ: xin bản sao ở phòng khám.
import { useState } from 'react';
import { papi, toast, usePapi } from '../lib.js';
import { Btn, Field, Input, Item, Load, Screen, Section, Sheet } from '../ui.jsx';
import { dtLocal } from '../lk/util.js';
import '../lk/lk.css';

export const tab = 'account';

function save(name, obj) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30e3);
}

export default function Privacy({ me }) {
  const hist = usePapi('/account/dsr');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const links = me.links || [];

  const exportData = async () => {
    setBusy(true);
    try {
      const r = await papi('/account/export', 'POST', {});
      save(`du-lieu-tai-khoan-${new Date().toLocaleDateString('sv-SE')}.json`, r);
      toast('Đã tải bản sao dữ liệu tài khoản'); hist.reload();
    } catch { /* đã có thông báo lỗi hoặc đã hủy xác nhận */ } finally { setBusy(false); }
  };
  const del = async () => {
    setBusy(true);
    try { await papi('/account/delete', 'POST', { confirm: word.trim() }); location.hash = '#home'; location.reload(); }
    catch { setBusy(false); }
  };
  return (
    <Screen title="Quyền riêng tư và dữ liệu" back="account">
      <Section title="Dữ liệu app đang giữ">
        <div className="pa-card pa-stack">
          <p className="pa-muted">App giữ số điện thoại, họ tên, ngày sinh, hồ sơ người nhà, các liên kết với phòng khám và nhật ký thao tác của bạn. Dữ liệu mã hóa khi lưu. Bệnh án vẫn do từng phòng khám giữ ({links.length} phòng khám đang liên kết).</p>
        </div>
      </Section>
      <Section title="Quyền của bạn">
        <div className="pa-list">
          <Item icon="download" title="Tải bản sao dữ liệu tài khoản" sub="Tệp JSON. Cần xác nhận lại bằng mã OTP" onClick={busy ? undefined : exportData} />
          <Item icon="file-medical" title="Xem điều khoản xử lý dữ liệu" href="#terms" />
          <Item icon="link" title="Quản lý liên kết phòng khám" href="#links" />
        </div>
        <p className="pa-fine">Muốn bản sao bệnh án: đề nghị trực tiếp với phòng khám nơi bạn khám.</p>
      </Section>
      <Section title="Lịch sử yêu cầu">
        <Load s={hist} empty={(d) => !d.length} emptyView={<p className="pa-muted">Chưa có yêu cầu nào.</p>}>
          {(rows) => <div className="pa-list">{rows.map((h) => <Item key={h.id} icon={h.kind === 'export' ? 'download' : 'trash'} title={h.kind === 'export' ? 'Xuất dữ liệu' : 'Xóa tài khoản'} sub={dtLocal(h.done_at || h.created_at)} />)}</div>}
        </Load>
      </Section>
      <div className="lk-danger-zone">
        <b>Xóa tài khoản</b>
        <p className="pa-muted">Hủy mọi liên kết, xóa tên và ngày sinh trong app, đăng xuất mọi thiết bị. Không thể hoàn tác. Bệnh án ở phòng khám vẫn được giữ theo quy định. Bạn có thể đăng ký lại bằng số điện thoại này.</p>
        <Btn kind="danger" icon="trash" block onClick={() => { setWord(''); setOpen(true); }}>Xóa tài khoản của tôi</Btn>
      </div>
      <Sheet open={open} title="Xóa tài khoản" onClose={() => setOpen(false)}
        footer={<><Btn kind="secondary" onClick={() => setOpen(false)}>Không xóa</Btn><Btn kind="danger" busy={busy} disabled={word.trim() !== 'XOA'} onClick={del}>Xóa vĩnh viễn</Btn></>}>
        <div className="pa-stack">
          <p>Gõ <b>XOA</b> để xác nhận. Sau đó bạn sẽ nhập mã OTP gửi tới số điện thoại.</p>
          <Field label="Gõ XOA"><Input value={word} onChange={(e) => setWord(e.target.value)} autoCapitalize="characters" autoComplete="off" aria-label="Gõ XOA để xác nhận" /></Field>
        </div>
      </Sheet>
    </Screen>
  );
}
