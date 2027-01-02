import { useCallback, useEffect, useRef, useState } from 'react';
import { pubCall, query, clinicCode, sizeSvg } from '../common/pub.js';
import { T } from './texts.js';

// Khóa kiosk: cần mã kiosk (?k=...) do quản lý cấp; tự về màn hình chờ sau 60 giây không thao tác và xóa mọi dữ liệu trên màn hình;
// chỉ hiện tên viết tắt. Báo hết giấy/lỗi máy in về trang quản trị qua /api/public/kiosk/report.
const K = query.get('k') || '';
const call = pubCall(clinicCode());
const IDLE_MS = 60000;
const EMPTY = { session: '', cands: [], choice: 0, payer: '' };
const kget = (path) => call(path + (path.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(K));
const kpost = (path, body) => call(path, 'POST', { k: K, ...body });

// Nút và dòng thông báo khai báo ngoài thành phần để không bị dựng lại mỗi lần vẽ.
const Btn = ({ id, label, cls = '', ...p }) => <button type="button" className={'btn ' + cls} id={id} {...p}>{label}</button>;
const Msg = ({ msg }) => <p id="msg" className={'msg' + (msg.bad ? ' warn' : '')} role="status">{msg.text}</p>;

export default function Kiosk() {
  const [lang, setLang] = useState('vi');
  const [cfg, setCfg] = useState(null);
  const [fatal, setFatal] = useState(!K);
  const [screen, setScreen] = useState('home');
  const [val, setVal] = useState('');
  const [sess, setSess] = useState(EMPTY);
  const [tk, setTk] = useState(null);
  const [msg, setMsgState] = useState({ text: '', bad: true });
  const [bar, setBar] = useState(100);
  const idleAt = useRef(0);
  const screenRef = useRef('home');
  const camRef = useRef(null);
  const t = (k) => T[lang][k] ?? k;
  const setMsg = (text, bad = true) => setMsgState({ text: text || '', bad });
  const touch = useCallback((ms = IDLE_MS) => { idleAt.current = Date.now() + ms; }, []);
  const go = (name) => { screenRef.current = name; setScreen(name); setMsg(''); };
  const reset = useCallback(() => {   // xóa mọi dữ liệu đang hiện
    setVal(''); setSess(EMPTY); setTk(null);
    touch(); screenRef.current = 'home'; setScreen('home'); setMsgState({ text: '', bad: true });
  }, [touch]);

  useEffect(() => { document.documentElement.lang = lang; document.title = T[lang].title; }, [lang]);

  // Cấu hình + làm tươi mỗi 60 giây khi đang ở màn hình chờ (danh sách phòng, trạng thái giấy)
  useEffect(() => {
    if (!K) return undefined;
    let dead = false;
    kget('/api/public/kiosk/config').then((r) => { if (dead) return; if (!r.ok) setFatal(true); else { setCfg(r.data); touch(); } });
    const id = setInterval(async () => {
      if (screenRef.current !== 'home') return;
      const r = await kget('/api/public/kiosk/config'); if (!dead && r.ok) setCfg(r.data);
    }, 60000);
    const fs = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); };
    document.addEventListener('click', fs, { once: true });
    return () => { dead = true; clearInterval(id); document.removeEventListener('click', fs); };
  }, [touch]);

  // Thanh đếm ngược + tự về màn hình chờ khi không thao tác
  useEffect(() => {
    const act = () => touch();
    const noMenu = (e) => e.preventDefault();
    ['pointerdown', 'keydown'].forEach((e) => document.addEventListener(e, act, true));
    document.addEventListener('contextmenu', noMenu);
    const id = setInterval(() => {
      const left = idleAt.current - Date.now(), home = screenRef.current === 'home';
      setBar(home ? 100 : Math.max(0, (left / IDLE_MS) * 100));
      if (!home && left <= 0) reset();
    }, 1000);
    return () => { clearInterval(id); ['pointerdown', 'keydown'].forEach((e) => document.removeEventListener(e, act, true)); document.removeEventListener('contextmenu', noMenu); };
  }, [touch, reset]);

  // Camera chỉ chạy ở màn hình nhập số; rời màn hình là tắt
  const stopCam = useCallback(() => { camRef.current?.stop?.(); camRef.current = null; }, []);
  useEffect(() => { if (screen !== 'id') stopCam(); }, [screen, stopCam]);
  useEffect(() => stopCam, [stopCam]);

  const identify = async (body) => {
    setMsg('…', false);
    const r = await kpost('/api/public/kiosk/identify', body);
    if (r.status === 403) { setFatal(true); return; }
    if (!r.ok) return setMsg(r.data.error || t('err'));
    if (!r.data.found) return go('notfound');
    setSess({ session: r.data.session, cands: r.data.candidates, choice: 0, payer: '' }); go('confirm');
  };

  const sendId = () => {
    const v = val.trim(); if (v.replace(/\D/g, '').length < 6 && !/^BN\d{4,}$/i.test(v)) return setMsg(t('enter'));
    identify({ code: v });
  };

  // QR CCCD / mã hẹn / mã bệnh nhân
  const startCam = async () => {
    try {
      const det = new window.BarcodeDetector({ formats: ['qr_code'] });
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      const v = document.getElementById('v'); if (!v) { st.getTracks().forEach((x) => x.stop()); return; }
      let live = true;
      camRef.current = { stop: () => { live = false; st.getTracks().forEach((x) => x.stop()); } };
      v.srcObject = st; await v.play(); document.getElementById('camv').hidden = false;
      const loop = async () => {
        if (!live || screenRef.current !== 'id') return;
        try {
          const r = await det.detect(v); const raw = String(r[0]?.rawValue || '').trim();
          const id = raw.split('|')[0];
          if (/^\d{12}$/.test(id || '')) { stopCam(); identify({ id_number: id }); return; }
          if (/^APPT:(\d{9}|[A-Z2-9]{8})$/i.test(raw) || /^BN:BN\d{4,}$/i.test(raw)) { stopCam(); identify({ code: raw }); return; }
        } catch { /* chờ khung hình */ }
        requestAnimationFrame(loop);
      };
      loop();
    } catch { setMsg(t('err')); }
  };

  const quickSubmit = async (e) => {
    e.preventDefault(); const f = e.currentTarget;
    const phone = f.phone.value.trim(), idNumber = f.id_number.value.trim();
    if (!phone && !idNumber) return setMsg(t('phoneOrIdErr'));
    const r = await kpost('/api/public/kiosk/register', { full_name: f.full_name.value, dob: f.dob.value, gender: f.gender.value, phone: phone || undefined, id_number: idNumber || undefined, consent: f.consent.checked });
    if (!r.ok) return setMsg(r.data.error || t('err'));
    if (r.data.desk) return go('notfound');
    setSess({ session: r.data.session, cands: r.data.candidates, choice: 0, payer: '' }); go('rooms');
  };

  const getTicket = async (extra) => {
    const r = await kpost('/api/public/kiosk/ticket', { session: sess.session, choice: sess.choice, payer: sess.payer || (sess.cands[sess.choice]?.bhyt_valid ? 'bhyt' : 'self'), origin: location.origin, ...extra });
    if (r.status === 401) return reset();
    if (r.data.duplicate) return go('dup');
    if (!r.ok) return setMsg(r.data.error || t('err'));
    setTk(r.data); go('ticket'); touch(20000);   // sau khi in: về màn hình chờ sau 20 giây
  };

  // In phiếu ngay khi có số (phiếu chỉ có số thứ tự, phòng, giờ, QR; không có tên hay dữ liệu cá nhân)
  useEffect(() => {
    if (!tk) return undefined;
    const after = () => setMsg('✓', false);
    window.addEventListener('afterprint', after);
    try { window.print(); } catch { kpost('/api/public/kiosk/report', { kind: 'printer_error' }); setMsg(T[lang].printFail); }
    return () => window.removeEventListener('afterprint', after);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tk]);

  let body = null;
  if (fatal) body = <h2 className="warn">{t('noKiosk')}</h2>;
  else if (!cfg) body = <p className="sub">…</p>;
  else if (screen === 'home') {
    body = <><h2>{cfg.clinic || ''}</h2>{cfg.paper_status === 'out' ? <p className="warn">{t('paperOut')}</p> : <Btn id="go" label={t('start')} onClick={() => go('id')} />}<Msg msg={msg} /></>;
  } else if (screen === 'id') {
    body = (
      <>
        <h2>{t('enter')}</h2>
        <div className="disp" id="disp" aria-live="polite">{val}</div>
        <div className="pad">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <button type="button" key={n} data-n={n} onClick={() => val.length < 12 && setVal(val + n)}>{n}</button>)}
          <button type="button" id="clr" style={{ fontSize: 22 }} onClick={() => setVal('')}>{t('del')}</button>
          <button type="button" data-n="0" onClick={() => val.length < 12 && setVal(val + '0')}>0</button>
          <button type="button" id="bk" style={{ fontSize: 30 }} aria-label="⌫" onClick={() => setVal(val.slice(0, -1))}>⌫</button>
        </div>
        <div className="btns">
          <Btn id="send" label={t('ok')} onClick={sendId} />
          {window.BarcodeDetector && <Btn id="cam" label={t('scan')} cls="alt sm" onClick={startCam} />}
          <Btn id="back" label={t('back')} cls="alt sm" onClick={reset} />
        </div>
        <div id="camv" hidden><video id="v" playsInline muted width="360" /></div>
        <Msg msg={msg} />
      </>
    );
  } else if (screen === 'notfound') {
    body = <><h2>{t('notfound')}</h2><p className="sub">{t('desk')}</p><div className="btns"><Btn id="quick" label={t('quick')} onClick={() => go('quick')} /><Btn id="home" label={t('again')} cls="alt" onClick={reset} /></div></>;
  } else if (screen === 'quick') {
    body = (
      <form className="f" id="qf" onSubmit={quickSubmit}>
        <label>{t('name')}<input name="full_name" required autoComplete="off" /></label>
        <label>{t('dob')}<input name="dob" inputMode="numeric" maxLength={4} required /></label>
        <label>{t('gender')}<select name="gender"><option value="female">{t('female')}</option><option value="male">{t('male')}</option></select></label>
        <label>{t('phoneL')}<input name="phone" inputMode="tel" /></label>
        <label>{t('idL')}<input name="id_number" inputMode="numeric" maxLength={20} /></label>
        <p className="sub">{t('phoneOrIdHint')}</p>
        <label className="chk"><input type="checkbox" name="consent" /> <span>{t('consent')}</span></label>
        <div className="btns"><button className="btn" id="s" type="submit">{t('send')}</button><Btn id="b" label={t('back')} cls="alt sm" onClick={reset} /></div>
        <Msg msg={msg} />
      </form>
    );
  } else if (screen === 'confirm') {
    const c = sess.cands[sess.choice];
    if (c.has_patient === false && c.appointment) {
      body = (
        <>
          <h2>{t('hello')}, {c.name_masked}{c.birth_year ? ' (' + c.birth_year + ')' : ''}</h2>
          <p className="sub">{t('apptCode')} <b>{c.appointment.code}</b> · {c.appointment.date} {c.appointment.time}</p>
          <p className="warn">{t('unlinkedAppt')}</p>
          <div className="btns"><Btn id="home" label={t('again')} onClick={reset} /></div>
        </>
      );
    } else {
      body = (
        <>
          <h2>{t('hello')}, {c.name_masked}{c.birth_year ? ' (' + c.birth_year + ')' : ''}</h2>
          {c.appointment ? <p className="sub">{t('apptCode')} <b>{c.appointment.code}</b> · {c.appointment.date} {c.appointment.time}</p> : null}
          <p className="sub">{t('confirm')}</p>
          <div className="btns">
            <Btn id="y" label={t('yes')} onClick={() => go('rooms')} />
            <Btn id="n" label={t('no')} cls="alt" onClick={() => { if (sess.cands.length > sess.choice + 1) setSess({ ...sess, choice: sess.choice + 1 }); else reset(); }} />
          </div>
        </>
      );
    }
  } else if (screen === 'rooms') {
    const c = sess.cands[sess.choice], payer = sess.payer || (c.bhyt_valid ? 'bhyt' : 'self');
    const apptCanCheckin = c.appointment && c.appointment.today !== false;
    body = (
      <>
        {c.appointment && (
          <>
            <p className="sub">{t('appt')} <b>{c.appointment.date && c.appointment.today === false ? c.appointment.date + ' ' : ''}{c.appointment.time}</b>{c.appointment.doctor ? ' · ' + c.appointment.doctor : ''}</p>
            {apptCanCheckin
              ? <Btn id="appt" label={t('doAppt')} onClick={() => getTicket({ use_appointment: true })} />
              : <p className="warn">{t('apptNotToday')}</p>}
          </>
        )}
        {c.bhyt_valid && <div className="btns"><Btn id="pb" cls={'sm' + (payer === 'bhyt' ? '' : ' alt')} label={t('bhyt')} onClick={() => setSess({ ...sess, payer: 'bhyt' })} /><Btn id="ps" cls={'sm' + (payer === 'self' ? '' : ' alt')} label={t('self')} onClick={() => setSess({ ...sess, payer: 'self' })} /></div>}
        <h2>{t('room')}</h2>
        <div className="btns">{(cfg.rooms || []).map((r) => <button type="button" key={r.code} className="btn alt" data-room={r.code} onClick={() => getTicket({ room: r.code })}>{r.name || r.code}</button>)}</div>
        <Msg msg={msg} /><Btn id="b" label={t('back')} cls="alt sm" onClick={reset} />
      </>
    );
  } else if (screen === 'dup') {
    body = <><h2>{t('dup')}</h2><Btn id="h" label={t('again')} onClick={reset} /></>;
  } else if (screen === 'ticket' && tk) {
    body = (
      <>
        <p className="sub">{t('yourNo')}</p><div className="big" id="ticketno">{tk.display_no}</div><h2>{t('room1')} {tk.room}</h2><p className="sub">{t('ahead')}: <b>{tk.patients_ahead}</b></p>
        {tk.timing_warning && <p className="warn">{tk.timing_warning}</p>}
        {/* SVG mã QR do máy chủ tạo sẵn, không chứa dữ liệu người dùng nhập */}
        <div className="qr" dangerouslySetInnerHTML={{ __html: sizeSvg(tk.qr_svg, 200) }} /><p className="sub">{t('scanTrack')}</p>
        <p id="msg" className={'msg sub' + (msg.bad && msg.text ? ' warn' : '')}>{msg.text || t('printing')}</p>
        <div className="btns"><Btn id="again" label={t('again')} onClick={reset} /><Btn id="rep" label={t('printReport')} cls="alt sm" onClick={async () => { await kpost('/api/public/kiosk/report', { kind: 'printer_error', note: 'Bệnh nhân báo không nhận được phiếu' }); setMsg(t('reported'), false); }} /></div>
      </>
    );
  }

  return (
    <div className="kx">
      <header>
        <h1 id="title">{t('title')}</h1>
        <div className="lang">
          <button type="button" data-l="vi" className={lang === 'vi' ? 'on' : ''} onClick={() => setLang('vi')}>Tiếng Việt</button>
          <button type="button" data-l="en" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
        </div>
      </header>
      <div className="bar"><i id="barfill" style={{ width: bar + '%' }} /></div>
      <main id="main">{body}</main>
      <div className="ticketprint" id="ticketprint">
        {tk && cfg && (
          <>
            <div>{cfg.clinic}</div><div className="n">{tk.display_no}</div>
            <div>{t('room1')} {tk.room} · {(tk.issued_at || '').slice(11, 16)}</div>
            <div style={{ width: 150, margin: '6px auto', lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: sizeSvg(tk.qr_svg, 150) }} />
          </>
        )}
      </div>
    </div>
  );
}
