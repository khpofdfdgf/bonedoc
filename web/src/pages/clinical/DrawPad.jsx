// Vùng vẽ minh họa trong bệnh án nha khoa: nét tự do + chú thích chữ trên hình giải phẫu (SVG viewBox 100x140).
// Hình nền (base.svg) do máy chủ dựng sẵn, nên được chèn bằng dangerouslySetInnerHTML; nét vẽ và chú thích do React dựng (tự thoát ký tự).
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { Button, toast } from '../../ui/index.js';
import { A } from './common.js';

const COL = { red: 'var(--bad)', blue: 'var(--info)', green: 'var(--ok)', black: 'var(--text)' };
const COL_NAME = { red: 'Đỏ', blue: 'Xanh dương', green: 'Xanh lá', black: 'Đen' };

export default function DrawPad({ meta, encId, onSaved }) {
  const [base, setBase] = useState(meta.bases[0].key);
  const [color, setColor] = useState('red');
  const [strokes, setStrokes] = useState([]);
  const [labels, setLabels] = useState([]);
  const [title, setTitle] = useState('');
  const [label, setLabel] = useState('');
  const svgRef = useRef(null);
  const cur = useRef(null);       // nét đang vẽ
  const moved = useRef(false);
  const baseDef = meta.bases.find((b) => b.key === base);

  const pt = (ev) => {
    const r = svgRef.current.getBoundingClientRect();
    return [Math.round(((ev.clientX - r.left) / r.width) * 1000) / 10, Math.round(((ev.clientY - r.top) / r.height) * 1400) / 10];
  };
  const down = (ev) => {
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch { /* sự kiện giả lập (kiểm thử) không có con trỏ thật */ }
    const st = { color, w: 1.2, pts: [pt(ev)] };
    cur.current = st;
    moved.current = false;
    setStrokes((s) => [...s, st]);
  };
  const move = (ev) => {
    const c = cur.current;
    if (!c) return;
    const p = pt(ev), l = c.pts[c.pts.length - 1];
    if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) > 0.6 && c.pts.length < 500) {
      c.pts.push(p);
      moved.current = true;
      setStrokes((s) => [...s]);
    }
  };
  const up = (ev) => {
    const c = cur.current;
    if (!c) return;
    cur.current = null;
    if (!moved.current) {   // chạm không kéo: bỏ nét, đặt chú thích nếu có chữ
      setStrokes((s) => s.filter((x) => x !== c));
      const t = label.trim();
      if (t) { const p = pt(ev); setLabels((ls) => [...ls, { x: p[0], y: p[1], text: t }]); setLabel(''); }
    }
  };
  const undo = () => { if (labels.length && !strokes.length) setLabels((l) => l.slice(0, -1)); else setStrokes((s) => s.slice(0, -1)); };
  const changeBase = (k) => { setBase(k); setStrokes([]); setLabels([]); };

  const [save, saving] = useAction(async () => {
    if (!strokes.length && !labels.length) { toast('Hình vẽ trống', true); return undefined; }
    const r = await api(`${A}/encounters/${encId}/drawings`, 'POST', { base, title: title || undefined, strokes: strokes.filter((s) => s.pts.length >= 2), labels });
    setStrokes([]); setLabels([]); setTitle('');
    toast('Đã lưu hình vẽ');
    return r;
  }, { after: (r) => { if (r) onSaved(); } });

  return (
    <>
      <div className="toolbar">
        <select value={base} onChange={(e) => changeBase(e.target.value)} aria-label="Hình nền">
          {meta.bases.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
        </select>
        <select value={color} onChange={(e) => setColor(e.target.value)} aria-label="Màu nét">
          {meta.colors.map((c) => <option key={c} value={c}>{COL_NAME[c] || c}</option>)}
        </select>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tiêu đề hình" maxLength={100} aria-label="Tiêu đề hình" />
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Chú thích (bấm vào hình để đặt)" maxLength={60} aria-label="Chú thích" />
        <Button variant="ghost" icon="arrow-left" iconSize={14} onClick={undo}>Hoàn tác</Button>
        <Button variant="pri" icon="save" busy={saving} onClick={save}>Lưu hình</Button>
      </div>
      <svg
        ref={svgRef}
        viewBox="0 0 100 140"
        style={{ width: '100%', maxWidth: 300, touchAction: 'none', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface)', color: 'var(--muted)', cursor: 'crosshair' }}
        role="img"
        aria-label="Vùng vẽ"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <g key={base} dangerouslySetInnerHTML={{ __html: baseDef.svg }} />
        <g>
          {strokes.map((s, i) => (
            <polyline key={i} fill="none" stroke={COL[s.color]} strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" points={s.pts.map((p) => p.join(',')).join(' ')} />
          ))}
          {labels.map((l, i) => <text key={i} x={l.x} y={l.y} fontSize="4.5" style={{ fill: 'var(--text)' }}>{l.text}</text>)}
        </g>
      </svg>
    </>
  );
}
