// "Đăng nhập bằng mã QR từ điện thoại" ở trang đăng nhập máy tính: xin mã một lần (60 giây, gắn với trình duyệt này), hiện QR,
// hỏi trạng thái mỗi ~2 giây. Điện thoại (app nhân viên /m > Tôi > Quét mã đăng nhập máy tính) quét rồi xác nhận thì máy tính vào luôn.
// Máy chủ: POST /api/auth/qr/start, /api/auth/qr/poll (core/sessions.js). SVG do máy chủ tạo (core/qr.js), không chứa dữ liệu người dùng nhập.
import { useCallback, useEffect, useRef, useState } from 'react';
import { raw, setClinic } from '../../lib/api.js';
import { Button, Icon } from '../../ui/index.js';

const q = (code) => (code ? '?clinic=' + encodeURIComponent(code) : '');

// getClinic(): mã phòng khám đang nhập ở form; onApproved(data): đăng nhập xong (giống đăng nhập bằng mật khẩu).
export function QrLogin({ getClinic, onApproved }) {
  const [st, setSt] = useState({ phase: 'idle' });   // idle | loading | show | done | error
  const timer = useRef(null), clock = useRef(null), live = useRef(true);
  const stop = useCallback(() => { clearTimeout(timer.current); clearInterval(clock.current); }, []);
  useEffect(() => () => { live.current = false; stop(); }, [stop]);

  const poll = useCallback((code, id, ms) => {
    timer.current = setTimeout(async () => {
      if (!live.current) return;
      let r;
      try { r = await raw('/api/auth/qr/poll' + q(code), 'POST', { id }); } catch { poll(code, id, ms); return; }
      if (!live.current) return;
      const d = r.data && typeof r.data === 'object' ? r.data : {};
      if (r.ok && d.status === 'approved') { stop(); setSt({ phase: 'done' }); onApproved(d); return; }
      if (r.ok && d.status === 'denied') { stop(); setSt({ phase: 'error', msg: d.error || 'Điện thoại đã từ chối đăng nhập này.' }); return; }
      if (r.ok && d.status === 'expired') { stop(); setSt({ phase: 'error', msg: 'Mã đã hết hạn.' }); return; }
      if (!r.ok && r.status !== 429) { stop(); setSt({ phase: 'error', msg: d.error || 'Không đăng nhập được bằng mã QR.' }); return; }
      if (r.ok) setSt((s) => (s.phase === 'show' ? { ...s, scanned: d.status === 'scanned' } : s));
      poll(code, id, ms);
    }, ms);
  }, [onApproved, stop]);

  const start = async () => {
    const code = String(getClinic?.() || '').trim().toUpperCase();
    if (!code) { setSt({ phase: 'error', msg: 'Nhập mã phòng khám ở trên trước.' }); return; }
    stop(); setSt({ phase: 'loading' });
    setClinic(code);
    let r;
    try { r = await raw('/api/auth/qr/start' + q(code), 'POST', {}); } catch { setSt({ phase: 'error', msg: 'Không kết nối được máy chủ' }); return; }
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    if (!r.ok) { setSt({ phase: 'error', msg: d.need_clinic ? 'Mã phòng khám không đúng.' : d.error || 'Không tạo được mã QR.' }); return; }
    const until = Date.now() + d.expires_in * 1000;
    setSt({ phase: 'show', svg: d.qr_svg, left: d.expires_in, device: d.device, network: d.network, scanned: false });
    clock.current = setInterval(() => {
      const left = Math.max(0, Math.round((until - Date.now()) / 1000));
      setSt((s) => (s.phase === 'show' ? { ...s, left } : s));
      if (left <= 0) { stop(); setSt({ phase: 'error', msg: 'Mã đã hết hạn.' }); }
    }, 1000);
    poll(code, d.id, d.interval_ms || 2000);
  };

  return (
    <div className="qr-login" id="qrl">
      {st.phase === 'idle' && <Button block icon="qr" id="qrl_start" onClick={start}>Đăng nhập bằng mã QR từ điện thoại</Button>}
      {st.phase === 'loading' && <p className="muted">Đang tạo mã...</p>}
      {st.phase === 'show' && (
        <div className="card" id="qrl_box">
          <h4 className="inline"><Icon name="qr" /> Quét mã bằng điện thoại</h4>
          <ol className="muted steps">
            <li>Mở app nhân viên trên điện thoại (địa chỉ /m/), đã đăng nhập.</li>
            <li>Vào <b>Tôi &gt; Quét mã đăng nhập máy tính</b>.</li>
            <li>Quét mã này rồi bấm <b>Xác nhận</b>.</li>
          </ol>
          <div className="qr" dangerouslySetInnerHTML={{ __html: st.svg }} />
          <p className="muted" id="qrl_status">{st.scanned ? 'Đã quét. Chờ bạn xác nhận trên điện thoại...' : `Đang chờ quét. Mã hết hạn sau ${st.left} giây.`}</p>
          <Button variant="ghost" block icon="x" id="qrl_cancel" onClick={() => { stop(); setSt({ phase: 'idle' }); }}>Hủy</Button>
        </div>
      )}
      {st.phase === 'done' && <p className="muted">Đang đăng nhập...</p>}
      {st.phase === 'error' && (
        <div id="qrl_err">
          <div className="warn pf-err" role="alert">{st.msg}</div>
          <Button block icon="refresh" id="qrl_retry" onClick={start}>Tạo mã mới</Button>
        </div>
      )}
    </div>
  );
}
