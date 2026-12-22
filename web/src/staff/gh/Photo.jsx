// Chụp ảnh bằng camera điện thoại rồi nén dưới giới hạn của máy chủ (PHOTO_MAX = 1 MB). Ảnh chỉ nằm trong bộ nhớ trang
// cho tới khi gửi đi: không lưu localStorage, không lưu Cache Storage.
import { useRef, useState } from 'react';
import { Btn } from '../ui.js';
import { toast } from '../lib.js';
import { fitSide, fitUnder, compressSteps, dataUrlBytes, PHOTO_TARGET } from './core.js';

// Đọc tệp ảnh -> data URL JPEG ≤ maxBytes. Thu nhỏ bằng canvas (nền trắng cho ảnh PNG có nền trong).
export async function shrinkPhoto(file, maxBytes = PHOTO_TARGET) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Không đọc được ảnh')); i.src = url; });
    const c = document.createElement('canvas');
    try {
      return await fitUnder(({ side, quality }) => {
        const { w, h } = fitSide(img.naturalWidth, img.naturalHeight, side);
        c.width = w; c.height = h;
        const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
        return c.toDataURL('image/jpeg', quality);
      }, compressSteps(), maxBytes);
    } finally { c.width = c.height = 0; }   // trả bộ nhớ canvas
  } finally { URL.revokeObjectURL(url); }
}

// value = data URL hoặc null. onChange(dataUrl | null).
export default function Photo({ label, value, onChange, name = 'photo' }) {
  const inp = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true);
    try { onChange(await shrinkPhoto(f)); } catch (err) { onChange(null); toast(err.message, true); } finally { setBusy(false); if (inp.current) inp.current.value = ''; }
  };
  return (
    <div className="pa-stack" data-gh-photo={name}>
      <span className="pa-label">{label}</span>
      <input ref={inp} className="gh-file" type="file" accept="image/*" capture="environment" name={name} onChange={pick} aria-label={label} tabIndex={-1} />
      {value ? (
        <>
          <img className="gh-photo" alt="Ảnh đã chụp" src={value} />
          <div className="pa-muted">{Math.round(dataUrlBytes(value) / 1024)} KB</div>
        </>
      ) : null}
      <Btn kind={value ? 'secondary' : 'primary'} icon="camera" busy={busy} onClick={() => inp.current?.click()}>{value ? 'Chụp lại' : 'Chụp ảnh'}</Btn>
      {value ? <Btn kind="ghost" icon="x" onClick={() => onChange(null)}>Bỏ ảnh</Btn> : null}
    </div>
  );
}
