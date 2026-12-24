// Quét mã QR bằng camera (BarcodeDetector, nếu trình duyệt hỗ trợ). Luôn có ô nhập tay/dán mã thay thế
// (đầu đọc mã vạch USB gõ như bàn phím nên cũng nhập được vào ô này).
// Dùng: <QrScan label=".." placeholder=".." onText={(text) => ...} formats={['qr_code', 'code_128']} />   (formats: loại mã camera đọc, mặc định chỉ QR)
// Camera tự dừng khi quét được mã, khi bấm "Đóng camera" và khi rời trang / gỡ thành phần.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, toast } from '../../ui/index.js';

export const qrSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

export default function QrScan({ label = 'Mã quét', placeholder = 'Quét hoặc dán mã rồi nhấn Enter', onText, camera = true, formats = ['qr_code'] }) {
  const input = useRef(null);
  const video = useRef(null);
  const stream = useRef(null);
  const raf = useRef(0);
  const alive = useRef(true);
  const cb = useRef(onText);
  cb.current = onText;
  const [on, setOn] = useState(false);

  const fire = useCallback((t) => {
    const v = String(t ?? '').trim();
    if (!v) return;
    if (input.current) input.current.value = '';
    cb.current?.(v);
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    if (alive.current) setOn(false);
  }, []);

  useEffect(() => { alive.current = true; return () => { alive.current = false; stop(); }; }, [stop]);

  const start = async () => {
    try {
      const det = new window.BarcodeDetector({ formats });
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!alive.current) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current = s;
      setOn(true);
      // <video> chỉ có sau khi setOn dựng xong
      await new Promise((ok) => setTimeout(ok, 0));
      const v = video.current;
      if (!v) { stop(); return; }
      v.srcObject = s;
      await v.play();
      const loop = async () => {
        if (!alive.current || !stream.current) return;
        try {
          const r = await det.detect(v);
          if (r.length) { const t = r[0].rawValue; stop(); fire(t); return; }
        } catch { /* khung hình chưa sẵn sàng */ }
        raf.current = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      stop();
      toast('Không mở được camera (cần cấp quyền). Hãy nhập mã bằng tay.', true);
    }
  };

  return (
    <div className="qs toolbar">
      <label>{label}
        <input
          ref={input}
          className="qs-in"
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          size={36}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fire(e.currentTarget.value); } }}
          onPaste={(e) => { const el = e.currentTarget; setTimeout(() => { if (/[\r\n]/.test(el.value) || el.value.length > 30) fire(el.value); }, 0); }}
        />
      </label>
      {camera && (qrSupported()
        ? !on && <Button variant="ghost" icon="qr" onClick={start}>Mở camera quét QR</Button>
        : <span className="muted qs-note">Trình duyệt chưa hỗ trợ quét bằng camera: nhập hoặc dán mã vào ô bên.</span>)}
      {on && (
        <div className="qs-view">
          <video ref={video} playsInline muted width={280} />
          <Button variant="ghost" icon="x" onClick={stop}>Đóng camera</Button>
        </div>
      )}
    </div>
  );
}
