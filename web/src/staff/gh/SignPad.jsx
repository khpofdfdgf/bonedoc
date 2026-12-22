// Bảng ký tên bằng ngón tay (canvas). ref.current: empty() / clear() / data() -> Promise<data URL PNG ≤ SIGNATURE_MAX | null>.
// Chữ ký chỉ nằm trong bộ nhớ trang tới khi gửi đi.
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { fitUnder, SIGNATURE_TARGET } from './core.js';

const OUT_WIDTHS = [600, 480, 360, 240];

export default function SignPad({ ref, label = 'Ô ký tên', onChange }) {
  const cv = useRef(null);
  const st = useRef({ drawing: false, dirty: false });
  const [inked, setInked] = useState(false);
  useEffect(() => {
    const c = cv.current;
    const r = c.getBoundingClientRect();
    c.width = Math.max(200, Math.round(r.width));
    c.height = Math.max(100, Math.round(r.height) || 160);
    const x = c.getContext('2d');
    x.lineWidth = 3; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#111';
    return () => { c.width = 0; c.height = 0; };   // dọn canvas khi rời màn hình
  }, []);
  const pos = (e) => {
    const c = cv.current, r = c.getBoundingClientRect();
    return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height];
  };
  const mark = () => { if (!st.current.dirty) { st.current.dirty = true; setInked(true); onChange?.(true); } };
  const down = (e) => {
    const c = cv.current, x = c.getContext('2d');
    st.current.drawing = true;
    try { c.setPointerCapture(e.pointerId); } catch { /* không bắt buộc */ }
    const [px, py] = pos(e);
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + 0.1, py + 0.1); x.stroke();
    mark();
  };
  const move = (e) => {
    if (!st.current.drawing) return;
    const x = cv.current.getContext('2d'), [px, py] = pos(e);
    x.lineTo(px, py); x.stroke();
  };
  const up = () => { st.current.drawing = false; };
  useImperativeHandle(ref, () => ({
    empty: () => !st.current.dirty,
    clear: () => { const c = cv.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); st.current.dirty = false; setInked(false); onChange?.(false); },
    data: async () => {
      if (!st.current.dirty) return null;
      const src = cv.current, o = document.createElement('canvas');
      try {
        return await fitUnder((w) => {
          const width = Math.min(w, src.width), height = Math.max(1, Math.round((src.height * width) / src.width));
          o.width = width; o.height = height;
          const x = o.getContext('2d');
          x.fillStyle = '#fff'; x.fillRect(0, 0, width, height); x.drawImage(src, 0, 0, width, height);
          return o.toDataURL('image/png');
        }, OUT_WIDTHS, SIGNATURE_TARGET);
      } finally { o.width = o.height = 0; }
    },
  }), [onChange]);
  return <canvas ref={cv} className={'gh-pad' + (inked ? ' on' : '')} data-gh-pad aria-label={label} role="img" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}
