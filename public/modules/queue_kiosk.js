// Kiosk tự lấy số (TD-13): chữ lớn, Việt/Anh, quét CCCD hoặc nhập SĐT, chọn phòng, in số ngay.
// Khóa kiosk: cần mã kiosk (?k=...) do quản lý cấp; tự về màn hình chờ sau 60 giây không thao tác và xóa mọi dữ liệu trên màn hình;
// không hiện dữ liệu cá nhân đầy đủ (chỉ tên viết tắt). Báo hết giấy/lỗi máy in về trang quản trị qua /api/public/kiosk/report.
(() => {
  const P = new URLSearchParams(location.search), K = P.get('k') || '', clinic = P.get('clinic') || localStorage.getItem('clinic') || '';
  const main = document.getElementById('main'), IDLE_MS = 60000;
  let lang = 'vi', cfg = null, S = {}, idleAt = 0, home = true;
  const T = {
    vi: { title: 'Lấy số khám', start: 'Chạm để lấy số', cccd: 'Nhập số CCCD', phone: 'Nhập số điện thoại', scan: 'Quét mã QR trên CCCD', back: 'Quay lại', ok: 'Tiếp tục', del: 'Xóa', enter: 'Số CCCD (12 số) hoặc số điện thoại', hello: 'Xin chào', confirm: 'Đúng là bạn?', yes: 'Đúng', no: 'Không phải',
      appt: 'Bạn có lịch hẹn lúc', doAppt: 'Check-in lịch hẹn', room: 'Chọn phòng khám', bhyt: 'Khám bằng BHYT', self: 'Khám dịch vụ', notfound: 'Chưa tìm thấy hồ sơ', desk: 'Vui lòng đến quầy tiếp đón để được hỗ trợ.', quick: 'Tự điền thông tin rút gọn',
      name: 'Họ và tên', dob: 'Năm sinh', gender: 'Giới tính', female: 'Nữ', male: 'Nam', phoneL: 'Số điện thoại', consent: 'Tôi đồng ý để phòng khám xử lý thông tin cá nhân để đăng ký khám.', send: 'Đăng ký', yourNo: 'Số thứ tự của bạn', room1: 'Phòng', ahead: 'Người chờ trước bạn', scanTrack: 'Quét mã để theo dõi số trên điện thoại', printing: 'Đang in phiếu…',
      printFail: 'Máy in gặp sự cố / hết giấy', printReport: 'Báo máy in lỗi', reported: 'Đã báo nhân viên. Vui lòng ra quầy.', reset: 'Tự quay về sau', again: 'Xong', err: 'Có lỗi, vui lòng thử lại hoặc ra quầy.', noKiosk: 'Kiosk chưa được cấp phép. Liên hệ quản lý.', dup: 'Bạn đã lấy số hôm nay. Nếu cần hỗ trợ, vui lòng ra quầy.', paperOut: 'Kiosk tạm hết giấy in. Vui lòng ra quầy tiếp đón.' },
    en: { title: 'Take a queue number', start: 'Touch to start', cccd: 'Enter ID number', phone: 'Enter phone number', scan: 'Scan the QR on your ID card', back: 'Back', ok: 'Continue', del: 'Clear', enter: 'ID number (12 digits) or phone number', hello: 'Hello', confirm: 'Is this you?', yes: 'Yes', no: 'Not me',
      appt: 'You have an appointment at', doAppt: 'Check in for appointment', room: 'Choose a clinic room', bhyt: 'Health insurance', self: 'Self-pay', notfound: 'No record found', desk: 'Please go to the reception desk for help.', quick: 'Fill in a short form',
      name: 'Full name', dob: 'Year of birth', gender: 'Gender', female: 'Female', male: 'Male', phoneL: 'Phone number', consent: 'I agree that the clinic processes my personal data to register my visit.', send: 'Register', yourNo: 'Your queue number', room1: 'Room', ahead: 'People ahead of you', scanTrack: 'Scan to follow your number on your phone', printing: 'Printing your ticket…',
      printFail: 'Printer problem / out of paper', printReport: 'Report printer problem', reported: 'Staff notified. Please go to the desk.', reset: 'Returning home in', again: 'Done', err: 'Something went wrong. Please try again or ask at the desk.', noKiosk: 'This kiosk is not authorised. Contact the manager.', dup: 'You already have a number today. Ask at the desk if you need help.', paperOut: 'This kiosk is out of paper. Please go to the reception desk.' },
  };
  const t = (k) => T[lang][k] ?? k;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (path, body) => {
    const h = { 'Content-Type': 'application/json' }; if (clinic) h['X-Clinic'] = clinic;
    const r = await fetch(path + (body ? '' : (path.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(K)), { method: body ? 'POST' : 'GET', headers: h, body: body ? JSON.stringify({ k: K, ...body }) : undefined });
    return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) };
  };
  const touch = () => { idleAt = Date.now() + IDLE_MS; };
  const reset = () => { S = {}; home = true; document.getElementById('ticketprint').innerHTML = ''; touch(); screen('home'); };   // xóa mọi dữ liệu đang hiện
  setInterval(() => { const left = idleAt - Date.now(); document.getElementById('barfill').style.width = home ? '100%' : Math.max(0, left / IDLE_MS * 100) + '%'; if (!home && left <= 0) reset(); }, 1000);
  ['pointerdown', 'keydown'].forEach(e => document.addEventListener(e, touch, true));
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.querySelectorAll('.lang button').forEach(b => b.addEventListener('click', () => { lang = b.dataset.l; document.querySelectorAll('.lang button').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('title').textContent = t('title'); document.documentElement.lang = lang; if (S.screen && S.screen !== 'ticket') screen(S.screen); else if (!S.screen) screen('home'); }));
  const btn = (id, label, cls = '') => `<button class="btn ${cls}" id="${id}">${esc(label)}</button>`;
  const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = fn; };
  const msg = (m, bad = true) => { const e = document.getElementById('msg'); if (e) { e.textContent = m || ''; e.className = bad ? 'warn' : ''; } };

  function screen(name, arg) {
    S.screen = name; home = name === 'home'; document.getElementById('title').textContent = t('title');
    if (name === 'home') {
      main.innerHTML = `<h2>${esc(cfg?.clinic || '')}</h2>${cfg?.paper_status === 'out' ? `<p class="warn">${t('paperOut')}</p>` : btn('go', t('start'))}<p id="msg"></p>`;
      on('go', () => screen('id')); return;
    }
    if (name === 'id') {
      S.val = S.val || '';
      main.innerHTML = `<h2>${t('enter')}</h2><div class="disp" id="disp" aria-live="polite"></div><div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-n="${n}">${n}</button>`).join('')}<button id="clr" style="font-size:22px">${t('del')}</button><button data-n="0">0</button><button id="bk" style="font-size:30px">⌫</button></div>
        <div class="btns">${btn('send', t('ok'))}${window.BarcodeDetector ? btn('cam', t('scan'), 'alt sm') : ''}${btn('back', t('back'), 'alt sm')}</div><div id="camv" hidden><video id="v" playsinline muted width="360"></video></div><p id="msg"></p>`;
      const disp = () => { document.getElementById('disp').textContent = S.val; };
      main.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { if (S.val.length < 12) { S.val += b.dataset.n; disp(); } });
      on('clr', () => { S.val = ''; disp(); }); on('bk', () => { S.val = S.val.slice(0, -1); disp(); }); on('back', () => { S.val = ''; reset(); }); disp();
      on('send', async () => {
        const v = S.val.replace(/\D/g, ''); if (v.length < 9) return msg(t('enter'));
        await identify(v.length === 12 || v.length === 9 && !/^0/.test(v) ? { id_number: v } : { phone: v });
      });
      on('cam', async () => {   // QR CCCD: số CCCD là phần đầu của chuỗi (chỉ dùng số này để tra hồ sơ, không hiển thị)
        try {
          const det = new window.BarcodeDetector({ formats: ['qr_code'] }), st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }), v = document.getElementById('v');
          v.srcObject = st; await v.play(); document.getElementById('camv').hidden = false;
          const stop = () => st.getTracks().forEach(x => x.stop());
          const loop = async () => { if (S.screen !== 'id') return stop(); try { const r = await det.detect(v); const id = r[0]?.rawValue.split('|')[0]; if (/^\d{12}$/.test(id || '')) { stop(); return identify({ id_number: id }); } } catch { /* chờ khung hình */ } requestAnimationFrame(loop); };
          loop();
        } catch { msg(t('err')); }
      });
      return;
    }
    if (name === 'notfound') {
      main.innerHTML = `<h2>${t('notfound')}</h2><p class="sub">${t('desk')}</p><div class="btns">${btn('quick', t('quick'))}${btn('home', t('again'), 'alt')}</div>`;
      on('quick', () => screen('quick')); on('home', reset); return;
    }
    if (name === 'quick') {
      main.innerHTML = `<form class="f" id="qf"><label>${t('name')}<input name="full_name" required autocomplete="off"></label><label>${t('dob')}<input name="dob" inputmode="numeric" maxlength="4" required></label>
        <label>${t('gender')}<select name="gender"><option value="female">${t('female')}</option><option value="male">${t('male')}</option></select></label><label>${t('phoneL')}<input name="phone" inputmode="tel" required></label>
        <label style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" name="consent" style="width:32px;height:32px"> <span style="font-size:22px">${t('consent')}</span></label>
        <div class="btns">${btn('s', t('send'))}${btn('b', t('back'), 'alt sm')}</div><p id="msg"></p></form>`;
      on('b', reset);
      document.getElementById('qf').onsubmit = async (e) => {
        e.preventDefault(); const f = e.target;
        const r = await api('/api/public/kiosk/register', { full_name: f.full_name.value, dob: f.dob.value, gender: f.gender.value, phone: f.phone.value, consent: f.consent.checked });
        if (!r.ok) return msg(r.d.error || t('err'));
        if (r.d.desk) { msg(''); return screen('notfound'); }
        S.session = r.d.session; S.cands = r.d.candidates; S.choice = 0; screen('rooms');
      };
      return;
    }
    if (name === 'confirm') {
      const c = S.cands[S.choice];
      main.innerHTML = `<h2>${t('hello')}, ${esc(c.name_masked)}${c.birth_year ? ' (' + c.birth_year + ')' : ''}</h2><p class="sub">${t('confirm')}</p><div class="btns">${btn('y', t('yes'))}${btn('n', t('no'), 'alt')}</div>`;
      on('y', () => screen('rooms')); on('n', () => { if (S.cands.length > S.choice + 1) { S.choice++; screen('confirm'); } else reset(); }); return;
    }
    if (name === 'rooms') {
      const c = S.cands[S.choice];
      main.innerHTML = `${c.appointment ? `<p class="sub">${t('appt')} <b>${esc(c.appointment.time)}</b>${c.appointment.doctor ? ' · ' + esc(c.appointment.doctor) : ''}</p>${btn('appt', t('doAppt'))}` : ''}
        ${c.bhyt_valid ? `<div class="btns"><button class="btn sm ${S.payer !== 'self' ? '' : 'alt'}" id="pb">${t('bhyt')}</button><button class="btn sm ${S.payer === 'self' ? '' : 'alt'}" id="ps">${t('self')}</button></div>` : ''}
        <h2>${t('room')}</h2><div class="btns">${(cfg.rooms || []).map(r => `<button class="btn alt" data-room="${esc(r.code)}">${esc(r.name || r.code)}</button>`).join('')}</div><p id="msg"></p>${btn('b', t('back'), 'alt sm')}`;
      S.payer = S.payer || (c.bhyt_valid ? 'bhyt' : 'self');
      on('pb', () => { S.payer = 'bhyt'; screen('rooms'); }); on('ps', () => { S.payer = 'self'; screen('rooms'); }); on('b', reset);
      on('appt', () => ticket({ use_appointment: true }));
      main.querySelectorAll('[data-room]').forEach(b => b.onclick = () => ticket({ room: b.dataset.room }));
      return;
    }
    if (name === 'ticket') {
      const d = arg;
      main.innerHTML = `<p class="sub">${t('yourNo')}</p><div class="big">${esc(d.display_no)}</div><h2>${t('room1')} ${esc(d.room)}</h2><p class="sub">${t('ahead')}: <b>${esc(d.patients_ahead)}</b></p>
        ${d.timing_warning ? `<p class="warn">${esc(d.timing_warning)}</p>` : ''}<div style="width:200px;line-height:0">${(d.qr_svg || '').replace(/width="\d+" height="\d+"/, 'width="200" height="200"')}</div><p class="sub">${t('scanTrack')}</p>
        <p id="msg" class="sub">${t('printing')}</p><div class="btns">${btn('again', t('again'))}${btn('rep', t('printReport'), 'alt sm')}</div>`;
      on('again', reset);
      on('rep', async () => { await api('/api/public/kiosk/report', { kind: 'printer_error', note: 'Bệnh nhân báo không nhận được phiếu' }); msg(t('reported'), false); });
      // phiếu in: chỉ số thứ tự, phòng, giờ, QR. Không có tên hay dữ liệu cá nhân
      document.getElementById('ticketprint').innerHTML = `<div>${esc(cfg.clinic)}</div><div class="n">${esc(d.display_no)}</div><div>${t('room1')} ${esc(d.room)} · ${esc((d.issued_at || '').slice(11, 16))}</div><div style="width:150px;margin:6px auto;line-height:0">${(d.qr_svg || '').replace(/width="\d+" height="\d+"/, 'width="150" height="150"')}</div>`;
      window.onafterprint = () => msg('✓', false);
      try { window.print(); } catch { api('/api/public/kiosk/report', { kind: 'printer_error' }); msg(t('printFail')); }
      S.screen = 'ticket'; idleAt = Date.now() + 20000;   // sau khi in: về màn hình chờ sau 20 giây
    }
  }
  async function identify(body) {
    msg('…', false);
    const r = await api('/api/public/kiosk/identify', body);
    if (r.status === 403) return (main.innerHTML = `<h2 class="warn">${t('noKiosk')}</h2>`);
    if (!r.ok) return msg(r.d.error || t('err'));
    if (!r.d.found) return screen('notfound');
    S = { session: r.d.session, cands: r.d.candidates, choice: 0, screen: 'confirm' }; screen('confirm');
  }
  async function ticket(extra) {
    const r = await api('/api/public/kiosk/ticket', { session: S.session, choice: S.choice, payer: S.payer, origin: location.origin, ...extra });
    if (r.status === 401) return reset();
    if (r.d.duplicate) { main.innerHTML = `<h2>${t('dup')}</h2>${btn('h', t('again'))}`; on('h', reset); return; }
    if (!r.ok) return msg(r.d.error || t('err'));
    S = { screen: 'ticket' }; screen('ticket', r.d);
  }
  (async () => {
    if (!K) { main.innerHTML = `<h2 class="warn">${t('noKiosk')}</h2>`; return; }
    const r = await api('/api/public/kiosk/config');
    if (!r.ok) { main.innerHTML = `<h2 class="warn">${t('noKiosk')}</h2>`; return; }
    cfg = r.d; touch(); screen('home');
    document.addEventListener('click', () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); }, { once: true });
    setInterval(async () => { if (home) { const c = await api('/api/public/kiosk/config'); if (c.ok) cfg = c.d; if (S.screen === 'home' || !S.screen) screen('home'); } }, 60000);   // làm tươi danh sách phòng, trạng thái giấy
  })();
})();
