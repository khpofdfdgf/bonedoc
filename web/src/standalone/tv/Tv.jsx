import { useEffect, useRef, useState } from 'react';
import { pubCall, query, clinicCode } from '../common/pub.js';

const layout = query.get('layout') || '', room = query.get('room') || '', clinic = clinicCode();
const KEY = 'tv.last.' + layout + room + clinic;
const call = pubCall(clinic, { 'Cache-Control': 'no-cache' });
const url = '/api/public/reception/display?' + new URLSearchParams({ ...(layout && { layout }), ...(room && { room }), ...(clinic && { clinic }) });

// Âm báo khi có số mới được gọi (trình duyệt có thể chặn tới khi người dùng chạm vào màn hình).
let audio = null;
function beep() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.connect(g); g.connect(audio.destination); o.frequency.value = 880; g.gain.value = 0.15; o.start(); o.stop(audio.currentTime + 0.25);
  } catch { /* chưa được phép phát âm thanh */ }
}
const clockText = () => new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

// Công khai, không hiện tên đầy đủ (bố cục "initials" mới hiện tên viết tắt). Hỏi máy chủ mỗi giây; mất mạng thì giữ dữ liệu gần nhất.
export default function Tv() {
  const [d, setD] = useState(null);
  const [stale, setStale] = useState(false);
  const [hot, setHot] = useState(null);
  const [clock, setClock] = useState(clockText);
  const vid = useRef(null);
  const lastId = useRef(0), first = useRef(true);

  useEffect(() => {
    const id = setInterval(() => setClock(clockText()), 1000);
    const fs = () => document.documentElement.requestFullscreen?.().catch(() => {});
    document.addEventListener('click', fs, { once: true });
    return () => { clearInterval(id); document.removeEventListener('click', fs); };
  }, []);

  useEffect(() => {
    let stop = false, timer = 0, failures = 0, hotTimer = 0;
    const show = (x, isStale) => {
      const lc = x.latest_call;
      if (lc && !first.current && lc.id !== lastId.current) { beep(); setHot(lc.room); clearTimeout(hotTimer); hotTimer = setTimeout(() => setHot(null), 3200); }
      if (lc) lastId.current = lc.id;
      first.current = false;
      setStale(isStale); setD(x);
    };
    const tick = async () => {
      try {
        const r = await call(url);
        if (!r.ok) throw new Error(r.status);
        failures = 0;
        try { localStorage.setItem(KEY, JSON.stringify(r.data)); } catch { /* đầy bộ nhớ */ }
        show(r.data, false);
      } catch {
        failures++;
        try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c) show(c, true); else setStale(true); } catch { setStale(true); }
      }
      if (!stop) timer = setTimeout(tick, failures ? Math.min(10000, 1000 * (failures + 1)) : 1000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); clearTimeout(hotTimer); };
  }, []);

  const videoUrl = d?.layout?.video_url;
  const showVideo = !!(d?.idle && videoUrl);
  useEffect(() => {
    const v = vid.current; if (!v) return;
    if (showVideo) { if (!v.src.endsWith(videoUrl)) v.src = videoUrl; v.play().catch(() => {}); } else v.pause();
  }, [showVideo, videoUrl]);

  const who = (x) => <span key={x.display_no + x.room}>{x.display_no}{x.name && <div className="nm">{x.name}</div>}</span>;
  const marquee = d?.layout?.marquee;
  return (
    <div className="tv">
      <header><div className="logo" aria-hidden="true">+</div><h1 id="clinic">{d?.clinic || 'Phòng khám'}</h1><div className="clock" id="clock">{clock}</div></header>
      {stale && <div className="off" id="off" role="status">Mất kết nối: đang hiện dữ liệu gần nhất, tự thử lại…</div>}
      <div className="grid" id="grid" aria-live="polite" style={{ display: showVideo ? 'none' : undefined }}>
        {(d?.rooms || []).map((r) => (
          <section key={r.room} className={'room' + (hot === r.room ? ' hot' : '')}>
            <h2><span>Phòng {r.room}</span><small>{r.doctor || ''}</small></h2>
            {r.calling.length
              ? <div className="now">{r.calling.map((x, i) => <span key={x.display_no + x.room}>{i > 0 && ' · '}{who(x)}</span>)}</div>
              : <div className="now none">{r.examining.length ? 'Đang khám: ' + r.examining.map((x) => x.display_no).join(', ') : '—'}</div>}
            <div className="nx"><b>Tiếp theo</b>{r.next.length ? r.next.map((x) => x.display_no + (x.name ? ' (' + x.name + ')' : '')).join(' · ') : '—'}</div>
          </section>
        ))}
      </div>
      <div className="idle" id="idle" style={{ display: showVideo ? 'flex' : 'none' }}><video ref={vid} id="vid" muted loop playsInline /></div>
      {marquee && <footer id="foot"><span id="mq">{marquee}</span></footer>}
    </div>
  );
}