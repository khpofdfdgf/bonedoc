// Trình xem ảnh chẩn đoán trên canvas: ảnh PNG/JPEG/WebP/GIF hoặc DICOM (không nén, RLE, JPEG baseline; nhiều khung; chỉnh WC/WW, đảo màu),
// kèm vẽ chú thích (nét tự do, chữ) lên ảnh. Chú thích chỉ nằm trên máy này: có thể lưu thành PNG, không ghi vào bệnh án.
// Tệp ảnh tải bằng fetch có header X-Requested-With và cookie phiên (không đặt thẳng vào src).
import { useEffect, useRef, useState } from 'react';
import { saveFile } from '../../lib/download.js';
import { Button, Muted } from '../../ui/index.js';
import { A } from './common.js';
import { renderFrame } from '../../ui/dicom/render.js';
import { readImage } from './dicom.js';

const EMPTY = { strokes: [], labels: [] };
const COLORS = { '#ff3b30': 'Đỏ', '#007aff': 'Xanh dương', '#34c759': 'Xanh lá', '#ffcc00': 'Vàng' };

export default function ImageViewer({ attId }) {
  const [m, setM] = useState({ state: 'loading' });   // { state: 'loading'|'error'|'ok', msg, n (số khung), mono }
  const [fi, setFi] = useState(0);                     // khung đang xem
  const [invert, setInvert] = useState(false);
  const [wc, setWc] = useState(0);
  const [ww, setWw] = useState(1);
  const [anns, setAnns] = useState({});             // chú thích theo khung
  const ann = anns[fi] || EMPTY;
  const setAnn = (fn) => setAnns((a) => ({ ...a, [fi]: fn(a[fi] || EMPTY) }));
  const [color, setColor] = useState('#ff3b30');
  const [label, setLabel] = useState('');
  const cv = useRef(null);
  const base = useRef(null);      // canvas ngoài màn hình chứa ảnh gốc (đã áp WC/WW)
  const frames = useRef([]);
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
    setM({ state: 'loading' }); setAnns({}); setFi(0); setInvert(false);
    (async () => {
      try {
        const res = await fetch(`${A}/attachments/${attId}/download`, { headers: { 'X-Requested-With': 'clinic' }, credentials: 'same-origin' });
        if (!res.ok) { if (live) setM({ state: 'error', msg: 'Không tải được tệp.' }); return; }
        const buf = await res.arrayBuffer(), type = res.headers.get('content-type') || '';
        if (!live) return;
        const img = await readImage(buf, type);
        if (!live) return;
        if (img.error) { setM({ state: 'error', msg: img.error }); return; }
        frames.current = img.frames;
        base.current = document.createElement('canvas');
        const f = img.frames[0];
        if (f.kind === 'mono') { setWc(f.wc); setWw(f.ww); }
        setM({ state: 'ok', n: img.frames.length, mono: f.kind === 'mono' });
      } catch (e) { if (live) setM({ state: 'error', msg: e?.message || 'Không hiển thị được ảnh.' }); }
    })();
    return () => { live = false; base.current = null; frames.current = []; };
  }, [attId]);

  // Áp cửa sổ WC/WW lên ảnh gốc khi đổi khung, cửa sổ hoặc đảo màu
  useEffect(() => {
    const f = frames.current[fi];
    if (m.state !== 'ok' || !f || !base.current) return;
    const b = base.current;
    if (b.width !== f.cols || b.height !== f.rows) { b.width = f.cols; b.height = f.rows; }
    const ctx = b.getContext('2d'), out = ctx.createImageData(f.cols, f.rows);
    renderFrame(f, wc, ww, invert, out.data);
    ctx.putImageData(out, 0, 0);
    if (cv.current) { cv.current.width = f.cols; cv.current.height = f.rows; }
    paint();
  }, [m, fi, wc, ww, invert]);
  useEffect(() => { paint(); }, [m, ann]);

  const pt = (ev) => {
    const r = cv.current.getBoundingClientRect();
    const f = frames.current[fi];
    return [((ev.clientX - r.left) / r.width) * f.cols, ((ev.clientY - r.top) / r.height) * f.rows];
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
  const f = frames.current[fi], lo = f?.min ?? 0, hi = f?.max ?? 1;
  return (
    <div style={{ marginTop: 8 }}>
      {(m.mono || m.n > 1) && (
        <div className="toolbar">
          {m.mono && <label>Độ sáng (WC)<input type="range" min={Math.floor(lo)} max={Math.ceil(hi)} step="any" value={wc} onChange={(e) => setWc(Number(e.target.value))} /></label>}
          {m.mono && <label>Tương phản (WW)<input type="range" min={1} max={Math.max(2, hi - lo)} step="any" value={ww} onChange={(e) => setWw(Number(e.target.value))} /></label>}
          {m.n > 1 && <label>Khung {fi + 1}/{m.n}<input type="range" min={0} max={m.n - 1} value={fi} onChange={(e) => setFi(Number(e.target.value))} aria-label="Chọn khung ảnh" /></label>}
          <Button variant="ghost" onClick={() => setInvert((v) => !v)} aria-pressed={invert}>Đảo màu</Button>
          {f && <span className="muted">{f.rows} x {f.cols}</span>}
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
        width={f?.cols}
        height={f?.rows}
        aria-label="Ảnh chẩn đoán"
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
