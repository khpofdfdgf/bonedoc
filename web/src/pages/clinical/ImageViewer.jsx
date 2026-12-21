// Trình xem ảnh chẩn đoán trên canvas: ảnh PNG/JPEG/WebP/GIF hoặc DICOM không nén (chỉnh WC/WW),
// kèm vẽ chú thích (nét tự do, chữ) lên ảnh. Chú thích chỉ nằm trên máy này: có thể lưu thành PNG, không ghi vào bệnh án.
// Tệp ảnh tải bằng fetch có header X-Requested-With và cookie phiên (không đặt thẳng vào src).
import { useEffect, useRef, useState } from 'react';
import { saveFile } from '../../lib/download.js';
import { Button, Muted } from '../../ui/index.js';
import { A } from './common.js';
import { parseDicom } from './dicom.js';

const COLORS = { '#ff3b30': 'Đỏ', '#007aff': 'Xanh dương', '#34c759': 'Xanh lá', '#ffcc00': 'Vàng' };

export default function ImageViewer({ attId }) {
  const [m, setM] = useState({ state: 'loading' });   // { state: 'loading'|'error'|'ok', msg, kind: 'raster'|'dicom', w, h, dicom }
  const [wc, setWc] = useState(0);
  const [ww, setWw] = useState(1);
  const [ann, setAnn] = useState({ strokes: [], labels: [] });
  const [color, setColor] = useState('#ff3b30');
  const [label, setLabel] = useState('');
  const cv = useRef(null);
  const base = useRef(null);      // canvas ngoài màn hình chứa ảnh gốc (đã áp WC/WW)
  const bitmap = useRef(null);
  const annRef = useRef(ann);
  annRef.current = ann;
  const cur = useRef(null);
  const moved = useRef(false);

  const paint = () => {
    const c = cv.current, b = base.current;
    if (!c || !b) return;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(b, 0, 0);
    const k = Math.max(1, c.width / 300);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of annRef.current.strokes) {
      ctx.strokeStyle = s.color; ctx.lineWidth = 2 * k;
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    ctx.font = `${Math.round(14 * k)}px sans-serif`; ctx.textBaseline = 'middle';
    for (const l of annRef.current.labels) {
      ctx.lineWidth = 3 * k; ctx.strokeStyle = '#000'; ctx.strokeText(l.text, l.x, l.y);
      ctx.fillStyle = l.color; ctx.fillText(l.text, l.x, l.y);
    }
  };

  // Tải tệp
  useEffect(() => {
    let live = true;
    setM({ state: 'loading' }); setAnn({ strokes: [], labels: [] });
    (async () => {
      try {
        const res = await fetch(`${A}/attachments/${attId}/download`, { headers: { 'X-Requested-With': 'clinic' }, credentials: 'same-origin' });
        if (!res.ok) { if (live) setM({ state: 'error', msg: 'Không tải được tệp.' }); return; }
        const buf = await res.arrayBuffer(), type = res.headers.get('content-type') || '';
        if (!live) return;
        if (/^image\/(png|jpeg|webp|gif)/.test(type)) {
          const bmp = await createImageBitmap(new Blob([buf], { type }));
          if (!live) { bmp.close(); return; }
          bitmap.current = bmp;
          const b = document.createElement('canvas'); b.width = bmp.width; b.height = bmp.height;
          b.getContext('2d').drawImage(bmp, 0, 0);
          base.current = b;
          setM({ state: 'ok', kind: 'raster', w: bmp.width, h: bmp.height });
          return;
        }
        const img = parseDicom(buf);
        if (img.error) { setM({ state: 'error', msg: img.error }); return; }
        const b = document.createElement('canvas'); b.width = img.cols; b.height = img.rows;
        base.current = b;
        setWc(img.wc); setWw(img.ww);
        setM({ state: 'ok', kind: 'dicom', w: img.cols, h: img.rows, dicom: img });
      } catch (e) { if (live) setM({ state: 'error', msg: e?.message || 'Không hiển thị được ảnh.' }); }
    })();
    return () => { live = false; base.current = null; if (bitmap.current) { bitmap.current.close(); bitmap.current = null; } };
  }, [attId]);

  // DICOM: tính lại ảnh gốc khi đổi cửa sổ
  useEffect(() => {
    if (m.state !== 'ok' || m.kind !== 'dicom' || !base.current) return;
    const img = m.dicom, b = base.current, ctx = b.getContext('2d'), out = ctx.createImageData(img.cols, img.rows), lo = wc - ww / 2;
    for (let i = 0; i < img.px.length; i++) {
      let v = (img.px[i] * img.slope + img.icpt - lo) / ww;
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      if (img.inv) v = 1 - v;
      const g = v * 255;
      out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = g;
      out.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    paint();
  }, [m, wc, ww]);

  useEffect(() => { paint(); }, [m, ann]);

  const pt = (ev) => {
    const r = cv.current.getBoundingClientRect();
    return [((ev.clientX - r.left) / r.width) * m.w, ((ev.clientY - r.top) / r.height) * m.h];
  };
  const down = (ev) => {
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch { /* sự kiện giả lập (kiểm thử) không có con trỏ thật */ }
    cur.current = { color, pts: [pt(ev)] };
    moved.current = false;
  };
  const move = (ev) => {
    const c = cur.current;
    if (!c) return;
    const p = pt(ev), l = c.pts[c.pts.length - 1];
    if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) > 2 && c.pts.length < 2000) {
      c.pts.push(p);
      if (!moved.current) { moved.current = true; setAnn((a) => ({ ...a, strokes: [...a.strokes, c] })); } else setAnn((a) => ({ ...a }));
    }
  };
  const up = (ev) => {
    const c = cur.current;
    if (!c) return;
    cur.current = null;
    const t = label.trim();
    if (!moved.current && t) { const p = pt(ev); setAnn((a) => ({ ...a, labels: [...a.labels, { x: p[0], y: p[1], text: t, color }] })); setLabel(''); }
  };
  const undo = () => setAnn((a) => (a.labels.length && !a.strokes.length ? { ...a, labels: a.labels.slice(0, -1) } : { ...a, strokes: a.strokes.slice(0, -1) }));
  const download = () => cv.current.toBlob((b) => { if (b) saveFile('anh-chu-thich.png', b); }, 'image/png');

  if (m.state === 'loading') return <p className="muted" role="status">Đang tải ảnh…</p>;
  if (m.state === 'error') return <p className="muted">{m.msg}</p>;
  const d = m.dicom;
  return (
    <div style={{ marginTop: 8 }}>
      {m.kind === 'dicom' && (
        <div className="toolbar">
          <label>Độ sáng (WC)<input type="range" min={d.min} max={d.max} value={wc} onChange={(e) => setWc(Number(e.target.value))} /></label>
          <label>Tương phản (WW)<input type="range" min={1} max={Math.max(2, d.max - d.min)} value={ww} onChange={(e) => setWw(Number(e.target.value))} /></label>
          <span className="muted">{d.rows} x {d.cols}</span>
        </div>
      )}
      <div className="toolbar">
        <select value={color} onChange={(e) => setColor(e.target.value)} aria-label="Màu chú thích">
          {Object.entries(COLORS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Chú thích (bấm vào ảnh để đặt)" maxLength={60} aria-label="Chú thích" />
        <Button variant="ghost" icon="arrow-left" iconSize={14} onClick={undo}>Hoàn tác</Button>
        <Button variant="ghost" icon="download" iconSize={14} onClick={download}>Lưu ảnh có chú thích</Button>
      </div>
      <canvas
        ref={cv}
        width={m.w}
        height={m.h}
        aria-label={m.kind === 'dicom' ? 'Ảnh DICOM' : 'Ảnh chẩn đoán'}
        style={{ maxWidth: '100%', maxHeight: 560, background: '#000', touchAction: 'none', cursor: 'crosshair' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      <Muted>Chú thích chỉ lưu trên máy này (không ghi vào bệnh án); dùng "Lưu ảnh có chú thích" để giữ lại.</Muted>
    </div>
  );
}
