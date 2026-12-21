// Mã dùng chung của nhóm tiếp đón: mã vạch Code128, SVG do máy chủ tạo, chụp ảnh webcam.
import { useEffect, useRef } from 'react';
import { esc } from '../../lib/format.js';
import { Button, toast } from '../../ui/index.js';

// Code128 (bộ B) dạng SVG để máy đọc mã vạch quét được trên phiếu. Chỉ nhận ký tự ASCII in được.
const C128 = '212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132,221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313,231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111,314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111,111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141,114131,311141,411131,211412,211214,211232,2331112'.split(',');

export function code128Svg(text) {
  const vals = [104, ...[...String(text)].map((c) => Math.max(0, Math.min(94, c.charCodeAt(0) - 32)))];
  vals.push(vals.reduce((s, v, i) => s + (i ? v * i : v), 0) % 103, 106);
  let x = 10;
  let bars = '';
  for (const v of vals) {
    for (let i = 0; i < C128[v].length; i++) {
      const w = +C128[v][i];
      if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="50"/>`;
      x += w;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 10} 50" width="${Math.min(260, x + 10)}" height="50" fill="currentColor" role="img" aria-label="Mã vạch ${esc(text)}">${bars}</svg>`;
}

// Mã vạch của một chuỗi do chính trang tạo (svg chỉ chứa số/hình chữ nhật, aria-label đã esc).
export const Barcode = ({ text }) => <div dangerouslySetInnerHTML={{ __html: code128Svg(text) }} />;

// Đổi kích thước SVG QR do máy chủ tạo (mã QR chỉ chứa hình, không chứa dữ liệu người dùng nhập).
export const sizeSvg = (svg, n) => String(svg || '').replace(/width="\d+" height="\d+"/, `width="${n}" height="${n}"`);

// Hiển thị SVG QR do máy chủ tạo (dangerouslySetInnerHTML: chỉ cho SVG máy chủ sinh ra).
export const ServerSvg = ({ svg, size, className, style, title }) => (
  <span className={className} style={{ display: 'inline-block', width: size, height: size, lineHeight: 0, ...style }} title={title}
    dangerouslySetInnerHTML={{ __html: sizeSvg(svg, size) }} />
);

// Chụp ảnh chân dung bằng webcam. onDone(dataUrl | null): JPEG tối đa 320 px rộng. Tắt camera khi xong / đóng / rời trang.
export function Capture({ onDone }) {
  const video = useRef(null);
  const stream = useRef(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    let live = true;
    navigator.mediaDevices?.getUserMedia({ video: true }).then((s) => {
      if (!live) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current = s;
      if (video.current) video.current.srcObject = s;
    }).catch(() => { if (live) { toast('Không mở được webcam (cần cấp quyền camera)', true); done.current(null); } });
    return () => { live = false; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  }, []);
  const snap = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = Math.round(320 * v.videoHeight / v.videoWidth);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    done.current(c.toDataURL('image/jpeg', 0.7));
  };
  return (
    <div>
      <video ref={video} autoPlay playsInline muted width={240} />
      <div className="toolbar">
        <Button variant="pri" icon="check" onClick={snap}>Chụp</Button>
        <Button variant="ghost" icon="x" onClick={() => done.current(null)}>Đóng</Button>
      </div>
    </div>
  );
}

export const canWriteReception = (hasRole) => ['receptionist', 'nurse', 'manager'].some(hasRole);
