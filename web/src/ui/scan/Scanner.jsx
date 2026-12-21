// Máy quét mã dùng chung bằng camera điện thoại (app nhân viên, app bệnh nhân).
// Hợp đồng:
//   <Scanner onResult={(text, format) => ...}   // format: 'qr_code' | 'ean_13' | 'ean_8' | 'upc_a' | 'code_128' | 'data_matrix' ... | 'manual' (gõ tay)
//            formats={['qr_code']}              // loại mã cần đọc. Bộ giải mã JS (không cần BarcodeDetector): qr_code, ean_13, ean_8, upc_a, code_128
//            label="Quét mã lịch hẹn"            // chữ trên nút bật camera
//            placeholder="Hoặc gõ mã"            // ô gõ tay (luôn có: camera có thể bị chặn hoặc máy không có camera)
//            autoStart={false}                   // mở camera ngay khi hiện
//            once={true} />                      // dừng camera sau khi đọc được một mã (false: đọc liên tục, cùng mã không báo lại trong 2 giây)
// Cách đọc: có BarcodeDetector và hỗ trợ đủ `formats` thì dùng nó; không (iPhone, Chrome Windows) thì giải mã bằng JS trong Web Worker
// (qr/decode.js, barcode1d.js). Khung hình chỉ xử lý trên máy: không gửi đi đâu, không lưu. Camera tắt khi rời màn hình, khi ẩn tab, khi đã đọc xong.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Btn, Field, Input } from '../../patient/ui.jsx';
import './scanner.css';

const JS_FORMATS = ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'code_128'];
const ONE_D = ['ean_13', 'ean_8', 'upc_a', 'code_128'];
const MAX_SIDE = 640;

const ERR_TEXT = {
  denied: 'Camera đang bị chặn. Cho phép camera cho trang này trong cài đặt trình duyệt rồi bấm lại, hoặc gõ mã bên dưới.',
  none: 'Máy này không có camera. Gõ mã bên dưới.',
  busy: 'Không mở được camera (có thể app khác đang dùng). Đóng app đó rồi thử lại, hoặc gõ mã bên dưới.',
  https: 'Camera chỉ dùng được khi mở trang bằng HTTPS. Gõ mã bên dưới.',
  unsupported: 'Trình duyệt này không hỗ trợ camera. Gõ mã bên dưới.',
  other: 'Không mở được camera. Gõ mã bên dưới.',
};
const errKind = (e) => {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'denied';
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return 'none';
  if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'busy';
  return 'other';
};

function feedback() {
  try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(60); } catch { /* không có rung */ }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.09);
    o.onended = () => ctx.close().catch(() => {});
  } catch { /* trình duyệt chặn âm thanh */ }
}

async function openStream(deviceId) {
  const base = { width: { ideal: 1280 }, height: { ideal: 720 } };
  const video = deviceId ? { ...base, deviceId: { exact: deviceId } } : { ...base, facingMode: { ideal: 'environment' } };
  try { return await navigator.mediaDevices.getUserMedia({ video, audio: false }); } catch (e) {
    if (e && e.name === 'OverconstrainedError') return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    throw e;
  }
}

export default function Scanner({ onResult, formats = ['qr_code'], label = 'Quét mã', placeholder = 'Gõ hoặc dán mã', autoStart = false, once = true }) {
  const fkey = formats.join(',');
  const fmts = useMemo(() => fkey.split(',').filter(Boolean), [fkey]);
  const [state, setState] = useState('idle');          // idle | starting | scanning | error
  const [err, setErr] = useState('');
  const [engine, setEngine] = useState('');            // 'native' | 'js'
  const [torch, setTorch] = useState({ can: false, on: false });
  const [multi, setMulti] = useState(false);
  const [text, setText] = useState('');
  const videoRef = useRef(null), canvasRef = useRef(null);
  const R = useRef({ token: 0, stream: null, timer: 0, worker: null, det: null, busy: false, last: { t: '', at: 0 }, pending: null, deviceId: '', devices: [], main: null, wasOn: false, alive: true, seq: 0 });
  const cbRef = useRef(onResult); cbRef.current = onResult;
  const onceRef = useRef(once); onceRef.current = once;
  const fmtRef = useRef(fmts); fmtRef.current = fmts;

  const stop = useCallback((keepWanted) => {
    const r = R.current;
    r.token++; r.busy = false; r.pending = null; r.starting = false;
    if (r.timer) { clearInterval(r.timer); r.timer = 0; }
    if (r.stream) { r.stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* đã dừng */ } }); r.stream = null; }
    if (r.worker) { r.worker.terminate(); r.worker = null; }
    const v = videoRef.current;
    if (v) { try { v.pause(); } catch { /* chưa phát */ } v.srcObject = null; }
    if (!keepWanted) r.wasOn = false;
    if (r.alive) { setState((s) => (s === 'error' ? s : 'idle')); setTorch({ can: false, on: false }); }
  }, []);

  const accept = useCallback((txt, format) => {
    const r = R.current;
    if (!txt) return;
    const now = Date.now();
    // mã vạch một chiều chưa có sửa lỗi như QR: cần đọc trùng 2 lần trong 1,5 giây mới nhận (nhận ngay nếu bộ đọc gốc của trình duyệt)
    if (ONE_D.includes(format) && r.engineKind === 'js') {
      if (!(r.cand && r.cand.t === txt && now - r.cand.at < 1500)) { r.cand = { t: txt, at: now }; return; }
    }
    if (!onceRef.current && r.last.t === txt && now - r.last.at < 2000) { r.last.at = now; return; }
    r.last = { t: txt, at: now };
    feedback();
    if (onceRef.current) stop(false);
    cbRef.current?.(txt, format);
  }, [stop]);

  const grab = () => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const k = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight)), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    let c = canvasRef.current;
    if (!c) c = canvasRef.current = document.createElement('canvas');
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  };

  const tick = useCallback(async () => {
    const r = R.current;
    if (r.busy || !r.stream) return;
    const token = r.token;
    r.busy = true;
    try {
      if (r.engineKind === 'native') {
        const v = videoRef.current;
        if (!v || v.readyState < 2) return;
        const found = await r.det.detect(v);
        if (token === r.token && found && found[0]) accept(found[0].rawValue, found[0].format);
      } else if (r.worker) {
        const img = grab();
        if (!img) return;
        const id = ++r.seq;
        await new Promise((resolve) => {
          const done = () => { clearTimeout(to); r.pending = null; resolve(); };
          const to = setTimeout(done, 3000);
          r.pending = (m) => { if (m.id === id) { if (token === r.token && m.result) accept(m.result.text, m.result.format); done(); } };
          r.worker.postMessage({ id, width: img.width, height: img.height, buffer: img.data.buffer, formats: fmtRef.current.filter((f) => JS_FORMATS.includes(f)) }, [img.data.buffer]);
        });
      } else if (r.main) {
        const img = grab();
        if (!img) return;
        const f = fmtRef.current;
        let res = null;
        if (f.includes('qr_code')) { const q = r.main.decodeQR(img); if (q) res = { text: q.text, format: 'qr_code' }; }
        const od = f.filter((x) => ONE_D.includes(x));
        if (!res && od.length) res = r.main.decode1D(img, od);
        if (token === r.token && res) accept(res.text, res.format);
      }
    } catch { /* khung hình lỗi: bỏ qua, thử khung sau */ } finally { r.busy = false; }
  }, [accept]);

  const start = useCallback(async () => {
    const r = R.current;
    if (r.stream || r.starting) return;
    const token = ++r.token;
    r.starting = true; r.wasOn = true;
    setErr(''); setState('starting');
    const fail = (kind) => { if (token !== r.token) return; r.starting = false; if (r.alive) { setErr(ERR_TEXT[kind]); setState('error'); } };
    if (!navigator.mediaDevices?.getUserMedia) { fail(window.isSecureContext === false ? 'https' : 'unsupported'); return; }
    let stream;
    try { stream = await openStream(r.deviceId); } catch (e) { fail(errKind(e)); return; }
    if (token !== r.token || !r.alive) { stream.getTracks().forEach((t) => t.stop()); return; }
    r.stream = stream; r.starting = false;
    const v = videoRef.current;
    if (v) { v.srcObject = stream; try { await v.play(); } catch { /* sẽ tự phát khi có khung hình */ } }
    // Chọn bộ đọc: BarcodeDetector nếu hỗ trợ đủ loại mã; không thì giải mã JS
    r.engineKind = 'js'; r.det = null;
    const want = fmtRef.current;
    if (typeof window.BarcodeDetector === 'function') {
      try {
        const sup = await window.BarcodeDetector.getSupportedFormats();
        if (want.length && want.every((f) => sup.includes(f))) { r.det = new window.BarcodeDetector({ formats: want }); r.engineKind = 'native'; }
      } catch { /* dùng bộ giải mã JS */ }
    }
    if (token !== r.token) return;
    if (r.engineKind === 'js') {
      try {
        const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => r.pending?.(e.data);
        w.onerror = () => { w.terminate(); if (r.worker === w) { r.worker = null; r.busy = false; loadMain(r); } };
        r.worker = w;
      } catch { loadMain(r); }
    }
    setEngine(r.engineKind === 'native' ? 'native' : 'js');
    // đèn flash, đổi camera
    const track = stream.getVideoTracks()[0];
    try { setTorch({ can: !!track?.getCapabilities?.().torch, on: false }); } catch { setTorch({ can: false, on: false }); }
    try {
      const ds = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      r.devices = ds; setMulti(ds.length > 1);
      r.deviceId = track?.getSettings?.().deviceId || r.deviceId;
    } catch { /* không liệt kê được */ }
    if (token !== r.token) return;
    setState('scanning');
    r.timer = setInterval(tick, 160);
  }, [tick]);

  const toggleTorch = async () => {
    const track = R.current.stream?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch.on;
    try { await track.applyConstraints({ advanced: [{ torch: next }] }); setTorch({ can: true, on: next }); } catch { setTorch({ can: false, on: false }); }
  };
  const switchCamera = () => {
    const r = R.current, ds = r.devices;
    if (ds.length < 2) return;
    const i = ds.findIndex((d) => d.deviceId === r.deviceId);
    r.deviceId = ds[(i + 1) % ds.length].deviceId;
    stop(true);
    start();
  };

  // tắt camera khi ẩn tab (bật lại khi hiện lại nếu đang quét), khi rời màn hình
  useEffect(() => {
    const r = R.current; r.alive = true;
    const onVis = () => {
      if (document.visibilityState === 'hidden') { if (r.stream || r.starting) stop(true); } else if (r.wasOn && !r.stream) start();
    };
    document.addEventListener('visibilitychange', onVis);
    if (autoStart) start();
    return () => { r.alive = false; document.removeEventListener('visibilitychange', onVis); stop(false); };
  }, [autoStart, start, stop]);

  const submit = (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    cbRef.current?.(t, 'manual');
    setText('');
  };
  const active = state === 'scanning' || state === 'starting';
  const jsOnly = fmts.filter((f) => JS_FORMATS.includes(f));
  return (
    <div className="qr-scanner" data-scanner="live" data-state={state} data-engine={engine || undefined}>
      <div className={'qr-view' + (state === 'scanning' ? ' on' : '')}>
        <video ref={videoRef} playsInline muted autoPlay aria-label="Hình từ camera" />
        <div className="qr-frame" aria-hidden="true"><i /><i /><i /><i /></div>
        {state === 'scanning' ? <div className="qr-hint">Đưa mã vào khung hình</div> : null}
      </div>
      {err ? <p className="qr-err" role="alert">{err}</p> : null}
      {state === 'scanning' && engine === 'js' && !jsOnly.length ? <p className="qr-note">Camera chưa đọc được loại mã này trên máy này. Hãy gõ mã bên dưới.</p> : null}
      <div className="qr-actions">
        {active ? <Btn kind="secondary" icon="x" onClick={() => stop(false)} data-qr-stop>Tắt camera</Btn>
          : <Btn icon="camera" onClick={start} data-qr-start>{state === 'error' ? 'Thử lại camera' : label}</Btn>}
        {state === 'scanning' && torch.can ? <Btn kind="secondary" onClick={toggleTorch} aria-pressed={torch.on} data-qr-torch>{torch.on ? 'Tắt đèn' : 'Bật đèn'}</Btn> : null}
        {state === 'scanning' && multi ? <Btn kind="secondary" icon="refresh" onClick={switchCamera} data-qr-switch>Đổi camera</Btn> : null}
      </div>
      <form className="qr-manual" onSubmit={submit}>
        <Field label={placeholder}>
          <Input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} data-qr-manual />
        </Field>
        <Btn type="submit" icon="check" disabled={!text.trim()}>Dùng mã</Btn>
      </form>
    </div>
  );
}

// Dự phòng khi không tạo được Worker: giải mã ngay trên luồng chính (nặng hơn nhưng vẫn chạy)
function loadMain(r) {
  Promise.all([import('./qr/decode.js'), import('./barcode1d.js')]).then(([a, b]) => { r.main = { decodeQR: a.decodeQR, decode1D: b.decode1D }; });
}
