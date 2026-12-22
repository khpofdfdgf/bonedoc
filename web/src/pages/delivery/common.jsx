// Mã dùng chung của màn hình Giao thuốc (thay public/modules/dl_common.js, window.DL): nhãn trạng thái, dòng thời gian,
// nén ảnh bằng canvas, ô chụp ảnh gói hàng, ô ký tên, GPS một lần, xem ảnh xác nhận (mỗi lần xem ghi nhật ký ở máy chủ).
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { Button, Icon, Modal, Tag, toast } from '../../ui/index.js';
import s from './delivery.module.css';

export const ST = {
  packed: ['warn', 'Chờ gán'], assigned: ['', 'Đã gán, chờ nhận'], in_transit: ['warn', 'Đang giao'], delivered: ['ok', 'Đã giao'],
  failed: ['bad', 'Giao không thành công'], returned: ['', 'Đã hoàn kho'], cancelled: ['', 'Đã hủy'], pending: ['', 'Chờ đóng gói'],
};
export const EV = {
  assign: 'Gán người giao', reassign: 'Đổi người giao', redeliver: 'Cho giao lại', pickup: 'Nhận hàng, bắt đầu giao', delivered: 'Đã giao',
  failed: 'Giao không thành công', return: 'Hoàn về kho', cancel: 'Hủy đơn', otp_wrong: 'Nhập sai mã nhận hàng', otp_locked: 'Mã nhận hàng bị khóa',
  otp_resend: 'Người giao gửi lại mã', otp_reset: 'Điều phối gửi mã mới', fee: 'Tính lại phí giao', cod_submitted: 'Nộp tiền thu hộ', return_failed: 'Hoàn kho không thành công', cold_temp: 'Ghi nhiệt độ hàng lạnh', cold_alert: 'Cảnh báo hàng lạnh',
};
export const REASONS = {
  no_answer: 'Không liên lạc được người nhận', wrong_address: 'Sai hoặc không tìm thấy địa chỉ', refused: 'Người nhận từ chối nhận', absent: 'Người nhận vắng mặt',
  wrong_otp: 'Người nhận không có mã nhận hàng', other: 'Lý do khác', photo_refused: 'Người nhận từ chối chụp ảnh',
};

export const DlTag = ({ status }) => <Tag tone={ST[status]?.[0] || undefined}>{ST[status]?.[1] || status}</Tag>;
export const mapUrl = (addr) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr || '');
export const telUrl = (p) => 'tel:' + String(p || '').replace(/[^\d+]/g, '');

// Thu nhỏ ảnh bằng canvas: cạnh dài tối đa 1280 px, JPEG, giảm chất lượng đến khi <= 900 KB.
export function shrinkImage(file, maxSide = 1280, maxBytes = 900 * 1024) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      let q = 0.8;
      let out = c.toDataURL('image/jpeg', q);
      while (out.length * 0.75 > maxBytes && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      c.width = c.height = 0;   // trả bộ nhớ canvas
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh')); };
    img.src = url;
  });
}

// Vị trí một lần lúc xác nhận (chỉ gọi khi cấu hình capture_gps bật; mặc định tắt). Không có / bị từ chối: trả {}.
export const getGeo = () => new Promise((ok) => {
  if (!navigator.geolocation) { ok({}); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => ok({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
    () => ok({}),
    { timeout: 4000, maximumAge: 60000 },
  );
});

// Ô chụp ảnh gói hàng (camera sau trên điện thoại), nén bằng canvas, xem trước. value = data URL hoặc null.
export function PhotoInput({ label, value, onChange }) {
  const inp = useRef(null);
  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try { onChange(await shrinkImage(f)); } catch (err) { onChange(null); toast(err.message, true); }
  };
  return (
    <div>
      <label className={s.field}>
        {label}
        <input ref={inp} className={s.fileIn} type="file" accept="image/*" capture="environment" onChange={pick} />
      </label>
      {value && (
        <>
          <img className={s.photo} alt="Ảnh gói hàng đã chọn" src={value} />
          <div className={s.btns}><Button variant="ghost" icon="x" onClick={() => { onChange(null); if (inp.current) inp.current.value = ''; }}>Chụp lại</Button></div>
        </>
      )}
    </div>
  );
}

// Ô ký tên bằng ngón tay (canvas). Gắn ref để gọi: ref.current.empty() / clear() / data().
export function SignPad({ ref, label }) {
  const cv = useRef(null);
  const st = useRef({ drawing: false, dirty: false });
  useEffect(() => {
    const c = cv.current;
    const r = c.getBoundingClientRect();
    c.width = Math.max(200, Math.round(r.width));
    c.height = Math.round(r.height) || 150;
    const x = c.getContext('2d');
    x.lineWidth = 2.5; x.lineCap = 'round'; x.strokeStyle = '#111';
    return () => { c.width = 0; c.height = 0; };   // dọn canvas khi rời trang
  }, []);
  const pos = (e) => {
    const c = cv.current, r = c.getBoundingClientRect();
    return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height];
  };
  const down = (e) => {
    const c = cv.current, x = c.getContext('2d');
    st.current.drawing = true; st.current.dirty = true;
    c.setPointerCapture(e.pointerId);
    const [px, py] = pos(e);
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + 0.1, py + 0.1); x.stroke();
  };
  const move = (e) => {
    if (!st.current.drawing) return;
    const x = cv.current.getContext('2d'), [px, py] = pos(e);
    x.lineTo(px, py); x.stroke();
  };
  const up = () => { st.current.drawing = false; };
  useImperativeHandle(ref, () => ({
    empty: () => !st.current.dirty,
    clear: () => { const c = cv.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); st.current.dirty = false; },
    data: () => (st.current.dirty ? cv.current.toDataURL('image/png') : null),
  }), []);
  return <canvas ref={cv} className={s.pad} aria-label={label || 'Ô ký tên'} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}

export function Timeline({ events }) {
  if (!events?.length) return <span className="muted">Chưa có</span>;
  return events.map((e) => (
    <div className={s.line} key={e.id ?? e.at + e.event}>
      <time>{date(e.at)}</time>
      <span>{EV[e.event] || e.event}{e.actor ? ' · ' + e.actor : ''}</span>
    </div>
  ));
}

// Xem ảnh xác nhận: mỗi lần mở là một lần ghi nhật ký ở máy chủ. Trả [open(deliveryId, proofId), phần tử Modal].
export function useProofViewer() {
  const [p, setP] = useState(null);
  const open = useCallback(async (deliveryId, proofId) => {
    try { setP(await api(`/api/delivery/${deliveryId}/proofs/${proofId}`)); } catch { /* api đã báo lỗi */ }
  }, []);
  const node = (
    <Modal open={!!p} title={p?.kind === 'delivered' ? 'Ảnh xác nhận đã giao' : 'Ảnh giao không thành công'} icon="camera" onClose={() => setP(null)}
      footer={<Button variant="pri" onClick={() => setP(null)}>Đóng</Button>}>
      {p && (
        <>
          <div className="muted">
            {date(p.at)}{p.recipient_name ? ` · ${p.recipient_name} (${p.relation || ''})` : ''}{p.reason ? ' · ' + (REASONS[p.reason] || p.reason) : ''}
          </div>
          {p.photo && <img className={s.proofImg} alt="Ảnh xác nhận" src={p.photo} />}
          {p.signature && (
            <>
              <div className="muted" style={{ marginTop: 8 }}>Chữ ký</div>
              <img className={s.sigImg} alt="Chữ ký" src={p.signature} />
            </>
          )}
          {p.lat != null && <div className="muted" style={{ marginTop: 6 }}>Vị trí: {p.lat}, {p.lng}</div>}
          {p.note && <div style={{ marginTop: 6 }}>{p.note}</div>}
          {p.legal_hold ? <div className="muted">Đang giữ do khiếu nại: {p.hold_reason || ''}</div> : null}
          <p className="muted" style={{ fontSize: 12 }}>
            <Icon name="shield" size={12} /> Việc xem ảnh được ghi vào nhật ký. Ảnh tự xóa theo thời hạn lưu.
          </p>
        </>
      )}
    </Modal>
  );
  return [open, node];
}
