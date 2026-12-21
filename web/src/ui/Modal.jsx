// Hộp thoại (dùng thẻ <dialog> gốc: khóa tiêu điểm, phím Esc, nền mờ).
//   const [open, setOpen] = useState(false);
//   <Modal open={open} title="Sửa bệnh nhân" onClose={() => setOpen(false)}
//     footer={<><Button onClick={() => setOpen(false)}>Hủy</Button><Button variant="pri" type="submit" form="f1">Lưu</Button></>}>
//     <form id="f1" onSubmit={...}>...</form>
//   </Modal>
// size: undefined | 'wide' | 'full'. Chỉ dựng nội dung khi open = true.
import { useEffect, useRef } from 'react';
import { Button } from './basic.jsx';
import { Icon } from './Icon.jsx';
import { cx } from '../lib/format.js';

export function Modal({ open, title, icon, onClose, footer, size, className, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => () => { if (ref.current?.open) ref.current.close(); }, []);
  return (
    <dialog
      ref={ref}
      className={cx('modal', size, className)}
      onCancel={(e) => { e.preventDefault(); onClose?.(); }}
      onClick={(e) => { if (e.target === ref.current) onClose?.(); }}
      aria-label={typeof title === 'string' ? title : undefined}
    >
      {open && (
        <div className="modal-in">
          <div className="modal-head">
            {icon && <Icon name={icon} />}
            <h3>{title}</h3>
            {onClose && <Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={onClose} />}
          </div>
          <div className="modal-body">{children}</div>
          {footer && <div className="modal-foot">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
