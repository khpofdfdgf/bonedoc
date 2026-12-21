// Dải báo ở đầu app nhân viên: "Đang mất mạng", "Còn N việc chờ gửi" (+ Gửi lại), "Đăng nhập lại để gửi", "N việc không gửi được" (bảng trượt: lý do + Bỏ).
// Dùng lib/outbox.js. Không hiện gì khi có mạng và hộp thư trống.
import { useState } from 'react';
import { useOutbox } from '../lib/outbox.js';
import { Btn, Icon, Item, Sheet, ask } from '../staff/ui.js';
import './OutboxBanner.css';

export default function OutboxBanner() {
  const box = useOutbox();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const nFail = box.failed.length;
  if (!box.offline && !box.pending && !nFail && !box.needLogin) return null;
  const resend = async () => { setBusy(true); try { await box.flush(); } finally { setBusy(false); } };
  const drop = async (f) => { if (await ask(`Bỏ việc "${f.label}"? Việc này sẽ không được gửi.`, { title: 'Bỏ việc không gửi được', ok: 'Bỏ', cancel: 'Giữ lại' })) box.discard(f.id); };
  return (
    <div className="wp-ob" role="status" aria-live="polite" data-testid="outbox-banner">
      {box.offline && (
        <div className="wp-ob-row wp-ob-off"><Icon name="alert-triangle" size={18} /><span><b>Đang mất mạng.</b> Chỉ một số việc được lưu trên máy để gửi sau.</span></div>
      )}
      {box.pending > 0 && (
        <div className="wp-ob-row wp-ob-wait">
          <Icon name="upload" size={18} />
          <span>{box.needLogin ? <><b>Đăng nhập lại để gửi</b> {box.pending} việc chờ</> : <>Còn <b>{box.pending}</b> việc chờ gửi</>}</span>
          {!box.offline && !box.needLogin ? <Btn kind="secondary" busy={busy || box.running} onClick={resend}>Gửi lại</Btn> : null}
        </div>
      )}
      {nFail > 0 && (
        <button type="button" className="wp-ob-row wp-ob-fail" onClick={() => setOpen(true)}>
          <Icon name="circle-x" size={18} /><span><b>{nFail}</b> việc không gửi được</span><Icon name="chevron-right" size={18} />
        </button>
      )}
      <Sheet open={open && nFail > 0} title="Việc không gửi được" onClose={() => setOpen(false)}>
        <div className="pa-list">
          {box.failed.map((f) => <Item key={f.id} icon="circle-x" title={f.label} sub={f.error || 'Không gửi được'} right={<Btn kind="secondary" onClick={() => drop(f)}>Bỏ</Btn>} />)}
        </div>
        <p className="pa-muted">Nhập lại việc này trên màn hình tương ứng nếu vẫn cần.</p>
      </Sheet>
    </div>
  );
}
