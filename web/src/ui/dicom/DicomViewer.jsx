// Trình xem ảnh DICOM / ảnh thường trên trình duyệt (không thư viện). Hợp đồng (docs/WAVE3_BRIEF.md mục 6.4):
//   <DicomViewer series={[{ key, label, modality, files: [{ url, name, instance_no, kind: 'dicom' | 'image' }] }]}
//                load={(url) => Promise<ArrayBuffer>}   // tùy chọn: mặc định fetch có cookie + X-Requested-With (+ X-Clinic)
//                height={480} />
// Không hiển thị tên/mã bệnh nhân: chỉ nhãn loạt do nơi gọi đặt, số ảnh, WL/WW, độ phóng.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loader, defaultLoad } from './loader.js';
import { CT_PRESETS, renderFrame } from './render.js';
import './dicom.css';

const OFFSETS = [0, 1, -1, 2, -2, 3, -3, 4, 5, 6, 7, 8, 9, 10];
const TOOLS = [['wl', 'Cửa sổ'], ['pan', 'Kéo'], ['zoom', 'Phóng'], ['scroll', 'Cuộn'], ['measure', 'Đo']];
const TOOL_HINT = {
  wl: 'Kéo chuột để chỉnh độ sáng (dọc) và độ tương phản (ngang)', pan: 'Kéo để di chuyển ảnh', zoom: 'Kéo dọc để phóng to/thu nhỏ',
  scroll: 'Vuốt dọc để chuyển ảnh', measure: 'Kéo trên ảnh để đo khoảng cách',
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);

// Hình học xoay: tọa độ màn hình y hướng xuống; góc dương = theo chiều kim đồng hồ.
// Mọi điểm đo lưu theo tọa độ ảnh gốc nên xoay không làm sai khoảng cách.
export const normRot = (rot) => ((Number(rot) || 0) % 360 + 360) % 360;
export const nextRot = (rot) => (normRot(rot) + 90) % 360;
export const rotateView = (view) => ({ ...view, rot: nextRot(view.rot) });
export const resetRotation = (view) => ({ ...view, rot: 0 });
export function rotatePoint(x, y, rot) {
  switch (normRot(rot)) {
    case 90: return [-y, x];
    case 180: return [-x, -y];
    case 270: return [y, -x];
    default: return [x, y];
  }
}
// Điểm ảnh -> điểm CSS trong khung nhìn (tâm ảnh + pan, phóng rồi xoay).
export function imageToStage(x, y, frame, scale, view, size) {
  const [rx, ry] = rotatePoint((x - frame.cols / 2) * scale, (y - frame.rows / 2) * scale, view.rot);
  return [size.w / 2 + view.x + rx, size.h / 2 + view.y + ry];
}
// Điểm CSS trong khung nhìn -> điểm ảnh (nghịch đảo của imageToStage).
export function stageToImage(px, py, frame, scale, view, size) {
  const [ux, uy] = rotatePoint(px - size.w / 2 - view.x, py - size.h / 2 - view.y, (360 - normRot(view.rot)) % 360);
  return [ux / scale + frame.cols / 2, uy / scale + frame.rows / 2];
}
// Hit-test: điểm ảnh dưới con trỏ và có nằm trong ảnh hay không.
export function hitTestImage(px, py, frame, scale, view, size) {
  const [x, y] = stageToImage(px, py, frame, scale, view, size);
  return { x, y, inside: x >= 0 && x <= frame.cols && y >= 0 && y <= frame.rows };
}

function sortedFiles(files = []) {
  const f = files.map((x, i) => ({ ...x, _i: i }));
  if (f.length > 1 && f.every((x) => Number.isFinite(Number(x.instance_no)))) f.sort((a, b) => Number(a.instance_no) - Number(b.instance_no) || a._i - b._i);
  return f;
}

export default function DicomViewer({ series = [], load, height = 480 }) {
  const loadRef = useRef(load);
  loadRef.current = load;
  const [, setTick] = useState(0);
  const loader = useMemo(() => new Loader({ load: (u) => (loadRef.current || defaultLoad)(u), onChange: () => setTick((t) => t + 1) }), []);
  useEffect(() => () => loader.dispose(), [loader]);

  const list = useMemo(() => series.map((s) => ({ ...s, files: sortedFiles(s.files) })), [series]);
  const [sIdx, setSIdx] = useState(0);
  const si = Math.min(sIdx, Math.max(0, list.length - 1));
  const cur = list[si];
  const files = cur?.files || [];
  const [pos, setPos] = useState({ f: 0, fr: 0 });
  const [wl, setWl] = useState(null);          // { c, w } hoặc null = theo ảnh
  const [invert, setInvert] = useState(false);
  const [view, setView] = useState({ z: 1, x: 0, y: 0, rot: 0 });
  const [tool, setTool] = useState(() => (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'scroll' : 'wl'));
  const [playing, setPlaying] = useState(false);
  const [fps, setFps] = useState(10);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [meas, setMeas] = useState({});        // `${url}#${khung}` -> [{ a:[x,y], b:[x,y] }]
  const [draft, setDraftState] = useState(null);
  const draftRef = useRef(null);
  const setDraft = (d) => { draftRef.current = d; setDraftState(d); };
  const stage = useRef(null), canvas = useRef(null), off = useRef(null), win = useRef({ key: '', img: null });
  const ptr = useRef(new Map());
  const wheelAcc = useRef(0), scrollAcc = useRef(0);

  // Vị trí tuyến tính trong cả loạt (tệp nhiều khung chiếm nhiều vị trí)
  const counts = files.map((f) => loader.peek(f.url)?.entry?.frames.length || 1);
  const total = counts.reduce((a, b) => a + b, 0);
  const pf = Math.min(pos.f, Math.max(0, files.length - 1));
  const g = counts.slice(0, pf).reduce((a, b) => a + b, 0) + Math.min(pos.fr, counts[pf] - 1 || 0);
  const locate = (idx) => {
    let k = clamp(idx, 0, Math.max(0, total - 1));
    for (let f = 0; f < counts.length; f++) { if (k < counts[f]) return { f, fr: k }; k -= counts[f]; }
    return { f: 0, fr: 0 };
  };
  const file = files[pf];
  const slot = file ? loader.get(file.url) : null;
  const entry = slot?.state === 'ok' ? slot.entry : null;
  const frame = entry ? entry.frames[Math.min(pos.fr, entry.frames.length - 1)] : null;
  const isMono = frame?.kind === 'mono';
  const effC = wl ? wl.c : frame?.wc, effW = wl ? wl.w : frame?.ww;
  const R = useRef({});

  // Đổi loạt: đặt lại trạng thái
  const curKey = cur?.key;
  useEffect(() => { setPos({ f: 0, fr: 0 }); setWl(null); setInvert(false); setView({ z: 1, x: 0, y: 0, rot: 0 }); setPlaying(false); setDraft(null); }, [curKey, si]);

  // Tải lười: ảnh đang xem trước, rồi các ảnh lân cận; tối đa 4 song song
  const curUrl = file?.url;
  useEffect(() => {
    if (!files.length) return;
    const items = [];
    for (const o of OFFSETS) { const f = files[pf + o]; if (f) items.push({ url: f.url, file: f }); }
    loader.request(items, curUrl);
  }, [curKey, si, pf, files.length, loader, slot?.state]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Kích thước vùng ảnh
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const upd = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    upd();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!cur]);

  // Xoay 90°/270° đổi chỗ hai cạnh của khung bao nên fit phải tính theo cạnh đã xoay.
  const rot = normRot(view.rot), swap = rot === 90 || rot === 270;
  const fit = frame && size.w ? Math.min(size.w / (swap ? frame.rows : frame.cols), size.h / (swap ? frame.cols : frame.rows)) : 1;
  const scale = fit * view.z;
  R.current = { g, total, locate, frame, effC, effW, view, tool, fit, scale, size };
  const toImg = (clientX, clientY) => {
    const r = stage.current.getBoundingClientRect(), q = R.current;
    return stageToImage(clientX - r.left, clientY - r.top, q.frame, q.scale, q.view, q.size);
  };
  const hitTest = (clientX, clientY) => {
    const r = stage.current.getBoundingClientRect(), q = R.current;
    return hitTestImage(clientX - r.left, clientY - r.top, q.frame, q.scale, q.view, q.size);
  };
  const mkey = file ? `${file.url}#${Math.min(pos.fr, (entry?.frames.length || 1) - 1)}` : '';
  const dist = (m) => {
    const sp = frame?.spacing;
    const dx = m.b[0] - m.a[0], dy = m.b[1] - m.a[1];
    return sp ? { v: Math.hypot(dx * sp[1], dy * sp[0]), unit: 'mm' } : { v: Math.hypot(dx, dy), unit: 'px' };
  };

  // Vẽ
  useLayoutEffect(() => {
    const cv = canvas.current;
    if (!cv || !size.w || !size.h) return;
    const dpr = window.devicePixelRatio || 1, W = Math.round(size.w * dpr), H = Math.round(size.h * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (!frame) return;
    // 1) áp cửa sổ lên canvas ảnh gốc (chỉ khi đổi ảnh/WL/đảo màu)
    const key = `${file.url}#${pos.fr}:${effC}:${effW}:${invert}`;
    if (!off.current) off.current = document.createElement('canvas');
    const oc = off.current;
    if (win.current.key !== key || oc.width !== frame.cols || oc.height !== frame.rows) {
      if (oc.width !== frame.cols || oc.height !== frame.rows) { oc.width = frame.cols; oc.height = frame.rows; win.current.img = null; }
      const octx = oc.getContext('2d');
      if (!win.current.img) win.current.img = octx.createImageData(frame.cols, frame.rows);
      renderFrame(frame, effC, effW, invert, win.current.img.data);
      octx.putImageData(win.current.img, 0, 0);
      win.current.key = key;
    }
    // 2) vẽ ảnh với phóng/kéo/xoay quanh tâm ảnh
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = scale < 3;
    ctx.save();
    ctx.translate(size.w / 2 + view.x, size.h / 2 + view.y);
    ctx.rotate(rot * Math.PI / 180);
    ctx.drawImage(oc, -(frame.cols * scale) / 2, -(frame.rows * scale) / 2, frame.cols * scale, frame.rows * scale);
    ctx.restore();
    // 3) số đo: điểm lưu theo tọa độ ảnh nên đi cùng phép xoay
    const P = ([x, y]) => imageToStage(x, y, frame, scale, view, size);
    const all = [...(meas[mkey] || []), ...(draft ? [draft] : [])];
    ctx.lineWidth = 2; ctx.font = '13px sans-serif'; ctx.textBaseline = 'middle';
    for (const m of all) {
      const a = P(m.a), b = P(m.b);
      ctx.strokeStyle = '#ffd60a'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      for (const q of [a, b]) { ctx.beginPath(); ctx.arc(q[0], q[1], 3, 0, 7); ctx.fillStyle = '#ffd60a'; ctx.fill(); }
      const d = dist(m), t = `${r1(d.v)} ${d.unit}`, w = ctx.measureText(t).width + 8, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - 12;
      ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(mx - w / 2, my - 10, w, 20);
      ctx.fillStyle = '#ffd60a'; ctx.textAlign = 'center'; ctx.fillText(t, mx, my);
    }
  }, [frame, effC, effW, invert, view, size, meas, draft, mkey, scale]);   // eslint-disable-line react-hooks/exhaustive-deps

  const go = (idx) => setPos(R.current.locate(idx));
  const step = (d) => go(R.current.g + d);
  const zoomAt = (factor, cx = 0, cy = 0) => setView((v) => {
    const z = clamp(v.z * factor, 0.2, 40), r = z / v.z;
    return { ...v, z, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r };
  });
  const resetAll = () => { setWl(null); setInvert(false); setView({ z: 1, x: 0, y: 0, rot: 0 }); };
  const setWin = (c, w) => setWl({ c, w: Math.max(1, w) });

  // Con lăn: cuộn lát cắt, Ctrl+con lăn: phóng (cần listener không thụ động để chặn cuộn trang)
  useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      if (e.ctrlKey) {
        const r = el.getBoundingClientRect();
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
        return;
      }
      wheelAcc.current += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      const n = Math.trunc(wheelAcc.current / 100);
      if (n) { wheelAcc.current -= n * 100; step(n); }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [!!cur]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Cine
  useEffect(() => {
    if (!playing || total < 2) return undefined;
    const id = setInterval(() => {
      const r = R.current, next = (r.g + 1) % r.total, m = r.locate(next);
      const f = files[m.f];
      if (f && loader.state(f.url) === 'ok') setPos(m);
    }, 1000 / fps);
    return () => clearInterval(id);
  }, [playing, fps, total < 2, loader, curKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Con trỏ (chuột, bút, cảm ứng; hai ngón = phóng/kéo)
  const onDown = (e) => {
    if (!frame) return;
    e.currentTarget.focus({ preventScroll: true });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* giả lập */ }
    ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    scrollAcc.current = 0;
    if (ptr.current.size === 1 && R.current.tool === 'measure' && e.button === 0) {
      const hit = hitTest(e.clientX, e.clientY);
      if (hit.inside) setDraft({ a: [hit.x, hit.y], b: [hit.x, hit.y] });
    }
    if (ptr.current.size === 2) setDraft(null);
  };
  const onMove = (e) => {
    const p = ptr.current.get(e.pointerId);
    if (!p || !R.current.frame) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (ptr.current.size >= 2) {
      const other = [...ptr.current.entries()].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(p.x - other.x, p.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      const r = stage.current.getBoundingClientRect(), mx = (e.clientX + other.x) / 2 - r.left - r.width / 2, my = (e.clientY + other.y) / 2 - r.top - r.height / 2;
      if (before > 0 && after > 0) zoomAt(after / before, mx, my);
      setView((v) => ({ ...v, x: v.x + dx / 2, y: v.y + dy / 2 }));
    } else {
      const t = R.current.tool, f = R.current.frame;
      if (t === 'wl' && f.kind === 'mono') {
        const range = Math.max(f.max - f.min, 1), k = Math.max(range / 600, 0.05);
        setWin(R.current.effC + dy * k, R.current.effW + dx * k * 2);
      } else if (t === 'pan') setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      else if (t === 'zoom') zoomAt(Math.exp(-dy * 0.01));
      else if (t === 'scroll') {
        scrollAcc.current += dy;
        const n = Math.trunc(scrollAcc.current / 14);
        if (n) { scrollAcc.current -= n * 14; step(-n); }
      } else if (t === 'measure' && draftRef.current) setDraft({ ...draftRef.current, b: toImg(e.clientX, e.clientY) });
    }
    ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onUp = (e) => {
    ptr.current.delete(e.pointerId);
    const d = draftRef.current;
    if (d) {
      const f = R.current.frame, len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * (fit * view.z);
      if (len > 4 && f) setMeas((m) => ({ ...m, [mkey]: [...(m[mkey] || []), d] }));
      setDraft(null);
    }
  };
  const onKey = (e) => {
    const k = e.key;
    const nav = { ArrowUp: -1, ArrowLeft: -1, PageUp: -1, ArrowDown: 1, ArrowRight: 1, PageDown: 1 }[k];
    if (e.shiftKey && isMono && (k.startsWith('Arrow'))) {
      e.preventDefault();
      const d = Math.max(effW / 20, 1);
      if (k === 'ArrowUp') setWin(effC - d, effW); else if (k === 'ArrowDown') setWin(effC + d, effW);
      else if (k === 'ArrowLeft') setWin(effC, effW - d); else setWin(effC, effW + d);
    } else if (nav) { e.preventDefault(); step(nav * (k.startsWith('Page') ? 10 : 1)); }
    else if (k === 'Home') { e.preventDefault(); go(0); }
    else if (k === 'End') { e.preventDefault(); go(total - 1); }
    else if (k === '+' || k === '=') zoomAt(1.25);
    else if (k === '-' || k === '_') zoomAt(0.8);
    else if (k === 'i' || k === 'I') setInvert((v) => !v);
    else if (k === 'r' || k === 'R') resetAll();
    else if (k === ' ' && total > 1) { e.preventDefault(); setPlaying((v) => !v); }
  };

  if (!list.length || !files.length) return <div className="dcm" style={{ height }}><p className="dcm-msg">Không có ảnh để hiển thị.</p></div>;

  const modality = cur.modality || '';
  const ct = modality === 'CT' && isMono;
  const presetVal = ct ? (CT_PRESETS.find((p) => p.wc === effC && p.ww === effW)?.key || '') : '';
  const range = frame && isMono ? [frame.min, frame.max] : [0, 1];
  const pos1 = `Ảnh ${g + 1}/${total}`;
  const err = slot?.state === 'error';
  const mList = meas[mkey] || [];

  return (
    <div className="dcm" style={{ height }} data-testid="dicom-viewer">
      <div className="dcm-bar">
        <div className="dcm-group" role="group" aria-label="Công cụ chuột">
          {TOOLS.map(([k, label]) => (
            <button key={k} type="button" className="dcm-btn" aria-pressed={tool === k} title={TOOL_HINT[k]} onClick={() => setTool(k)}>{label}</button>
          ))}
        </div>
        <div className="dcm-group">
          {ct && (
            <select className="dcm-sel" aria-label="Mẫu cửa sổ CT" value={presetVal} onChange={(e) => { const p = CT_PRESETS.find((x) => x.key === e.target.value); if (p) setWin(p.wc, p.ww); }}>
              <option value="">Mẫu cửa sổ…</option>
              {CT_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label} ({p.wc}/{p.ww})</option>)}
            </select>
          )}
          <button type="button" className="dcm-btn" aria-pressed={invert} onClick={() => setInvert((v) => !v)} title="Đảo màu (phím I)">Đảo màu</button>
          <button type="button" className="dcm-btn" onClick={() => setView(rotateView)} aria-label="Xoay 90 độ" title="Xoay 90° theo chiều kim đồng hồ">Xoay 90°</button>
          <button type="button" className="dcm-btn" onClick={() => setView(resetRotation)} aria-label="Đặt lại xoay" title="Góc xoay về 0°">Đặt lại xoay</button>
          <button type="button" className="dcm-btn" onClick={() => zoomAt(1.25)} aria-label="Phóng to" title="Phóng to (phím +)">＋</button>
          <button type="button" className="dcm-btn" onClick={() => zoomAt(0.8)} aria-label="Thu nhỏ" title="Thu nhỏ (phím -)">－</button>
          <button type="button" className="dcm-btn" onClick={resetAll} title="Đặt lại cửa sổ, phóng, xoay, đảo màu (phím R)">Đặt lại</button>
          {mList.length > 0 && <button type="button" className="dcm-btn" onClick={() => setMeas((m) => ({ ...m, [mkey]: [] }))}>Xóa số đo</button>}
        </div>
        {total > 1 && (
          <div className="dcm-group">
            <button type="button" className="dcm-btn" aria-pressed={playing} onClick={() => setPlaying((v) => !v)} title="Phát lần lượt các ảnh (phím cách)">{playing ? 'Dừng' : 'Phát'}</button>
            <select className="dcm-sel" aria-label="Tốc độ phát (ảnh/giây)" value={fps} onChange={(e) => setFps(Number(e.target.value))}>
              {[2, 5, 10, 15, 25].map((v) => <option key={v} value={v}>{v} ảnh/giây</option>)}
            </select>
          </div>
        )}
      </div>
      {isMono && (
        <div className="dcm-bar dcm-win">
          <label>Độ sáng (WL)
            <input type="range" min={Math.floor(range[0])} max={Math.ceil(range[1])} step="any" value={clamp(effC, range[0], range[1])} onChange={(e) => setWin(Number(e.target.value), effW)} aria-label="Độ sáng (WL)" />
          </label>
          <label>Tương phản (WW)
            <input type="range" min={1} max={Math.max(2, Math.ceil((range[1] - range[0]) * 1.5))} step="any" value={clamp(effW, 1, Math.max(2, (range[1] - range[0]) * 1.5))} onChange={(e) => setWin(effC, Number(e.target.value))} aria-label="Độ rộng cửa sổ (WW)" />
          </label>
        </div>
      )}
      <div className="dcm-main">
        {list.length > 1 && (
          <ul className="dcm-list" aria-label="Danh sách loạt ảnh">
            {list.map((s, i) => (
              <li key={s.key ?? i}>
                <button type="button" className="dcm-series" aria-current={i === si} onClick={() => setSIdx(i)}>
                  <b>{s.label || `Loạt ${i + 1}`}</b>
                  <span>{s.modality ? `${s.modality} · ` : ''}{s.files.length} ảnh</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="dcm-view">
          <div
            ref={stage}
            className={`dcm-stage dcm-tool-${tool}`}
            tabIndex={0}
            role="application"
            aria-label={`Trình xem ảnh. ${TOOL_HINT[tool]}. Phím mũi tên: đổi ảnh, Shift cộng mũi tên: chỉnh cửa sổ, cộng/trừ: phóng, I: đảo màu, R: đặt lại.`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onKeyDown={onKey}
            onDoubleClick={() => setView((v) => ({ ...v, z: 1, x: 0, y: 0 }))}
          >
            <canvas ref={canvas} aria-label="Ảnh chẩn đoán" />
            {!frame && (
              <div className="dcm-msg" role={err ? 'alert' : 'status'}>
                {err ? <><p>{slot.error}</p><button type="button" className="dcm-btn" onClick={() => { loader.retry(file.url); setTick((t) => t + 1); loader.request(files.map((f) => ({ url: f.url, file: f })).slice(pf, pf + 1), file.url); }}>Thử lại</button></> : <p>Đang tải ảnh…</p>}
              </div>
            )}
            {frame && (
              <>
                <div className="dcm-ov dcm-tl">{cur.label || cur.key}</div>
                <div className="dcm-ov dcm-tr">{modality && <span>{modality}</span>}<span>{pos1}</span></div>
                <div className="dcm-ov dcm-bl">{isMono ? `WL ${r1(effC)} · WW ${r1(effW)}` : 'Ảnh màu'}</div>
                <div className="dcm-ov dcm-br">{Math.round(view.z * 100)}%{rot ? ` · xoay ${rot}°` : ''}</div>
              </>
            )}
          </div>
          {total > 1 && (
            <div className="dcm-foot">
              <input type="range" min={0} max={total - 1} value={g} onChange={(e) => go(Number(e.target.value))} aria-label="Cuộn ảnh trong loạt" aria-valuetext={pos1} />
              <span className="dcm-count" aria-live="polite">{pos1}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
