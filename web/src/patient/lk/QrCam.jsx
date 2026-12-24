// Quét mã QR bằng camera điện thoại (BarcodeDetector, nếu trình duyệt hỗ trợ). Không hỗ trợ thì không hiện gì (màn hình luôn có ô gõ tay).
// <QrCam onText={(text) => ...} label="Quét mã QR" />. Camera tự dừng khi quét được, khi đóng, khi rời màn hình.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Btn } from '../ui.jsx';
import './lk.css';

export const camSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

export default function QrCam({ onText, label = 'Quét mã QR bằng camera', formats = ['qr_code'] }) {
  const video = useRef(null);
  const stream = useRef(null);
  const raf = useRef(0);
  const alive = useRef(true);
  const cb = useRef(onText);
  cb.current = onText;
  const [on, setOn] = useState(false);
  const [err, setErr] = useState('');

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    if (alive.current) setOn(false);
  }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stop(); }; }, [stop]);

  const start = async () => {
    setErr('');
    try {
      const det = new window.BarcodeDetector({ formats });
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!alive.current) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current = s;
      setOn(true);
      await new Promise((ok) => setTimeout(ok, 0));   // chờ <video> dựng xong
      const v = video.current;
      if (!v) { stop(); return; }
      v.srcObject = s;
      await v.play();
      const loop = async () => {
        if (!alive.current || !stream.current) return;
        try {
          const r = await det.detect(v);
          if (r.length) { const t = r[0].rawValue; stop(); cb.current?.(String(t)); return; }
        } catch { /* khung hình chưa sẵn sàng */ }
        raf.current = requestAnimationFrame(loop);
      };
      loop();
    } catch { stop(); setErr('Không mở được camera. Hãy cho phép dùng camera hoặc gõ mã bằng tay.'); }
  };

  if (!camSupported()) return null;
  return (
    <div className="pa-stack">
      {on ? (
        <div className="lk-cam">
          <video ref={video} muted playsInline aria-label="Camera quét mã QR" />
          <Btn kind="secondary" icon="x" className="lk-cam-x" onClick={stop}>Đóng</Btn>
        </div>
      ) : <Btn kind="secondary" icon="camera" block onClick={start}>{label}</Btn>}
      {err ? <p className="lk-hint warn" role="alert">{err}</p> : null}
    </div>
  );
}
