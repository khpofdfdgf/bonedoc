// Kịch bản nhóm R2: đặt lịch online (đặt, tra cứu, huỷ), kiosk (nhận diện, lấy số), theo dõi lượt, TV hiện số.
//   node scripts/ui-check.js --build --entries kiosk,track,tv,booking --users none --seed scripts/ui-flows/r2-seed.js --flow scripts/ui-flows/r2.js --out ...
module.exports = async ({ B, base, step, shot }) => {
  const R = global.__r2;
  if (!R) throw new Error('thiếu dữ liệu: chạy kèm --seed scripts/ui-flows/r2-seed.js');
  const setDate = (sel, v) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const day = () => { const d = new Date(Date.now() + 2 * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  let code = '';
  // nhiều chi nhánh: chọn chi nhánh của bác sĩ trước, đợi danh sách bác sĩ đổi theo
  const pickDoctor = async () => {
    if (await B.exists('#br')) await B.select('#br', R.branchId);
    if (!(await B.waitFor(`!!Array.from(document.querySelectorAll('#doc option')).find((o) => o.value === '${R.doctorId}')`))) throw new Error('không thấy bác sĩ ' + R.doctorId);
    await B.select('#doc', R.doctorId);
  };

  await step('đặt lịch: tải form, có phiên bản đồng ý, bác sĩ', async () => {
    await B.reset();
    await B.goto(base + '/modules/reception_booking.html?clinic=PK001');
    const v = await B.waitFor("(() => { const e = document.querySelector('#cver'); return e && e.textContent !== '...' && document.querySelectorAll('#doc option').length ? e.textContent : ''; })()");
    await shot('booking-form');
    return v ? 'consent_version ' + v : false;
  });
  await step('đặt lịch: chọn ngày có giờ trống, gửi, nhận mã hẹn', async () => {
    await B.type('input[name=full_name]', 'Lê Thị Đặt Lịch');
    await B.type('input[name=phone]', '0933111222');
    await B.type('input[name=dob]', '1992');
    await B.type('input[name=reason]', 'Khám tổng quát');
    await pickDoctor();
    await setDate('#date', R.bookDate || day());
    if (!(await B.waitFor("document.querySelectorAll('#slot option').length"))) {
      const dbg = await B.ev(`fetch('/api/public/booking/slots?doctor_id=' + document.querySelector('#doc').value + '&date=' + document.querySelector('#date').value + '&clinic=PK001').then(r => r.text()).then(t => t + ' | doc=' + document.querySelector('#doc').value + ' opts=' + document.querySelectorAll('#doc option').length + ' | ' + document.querySelector('#date').value + ' | ' + document.querySelector('#msg').textContent)`);
      throw new Error('không có giờ trống: ' + dbg + ' seed=' + R.doctorId + '/' + R.bookDate);
    }
    await B.click('input[name=consent]');
    await B.click('button.pri[type=submit]');
    code = await B.waitFor("(document.querySelector('#okcode') || {}).textContent");
    await shot('booking-xong');
    return code ? 'mã hẹn ' + code : false;
  });
  await step('đặt lịch: tra cứu bằng mã + SĐT', async () => {
    await B.type('#lk_phone', '0933111222');
    await B.click('#lk_go');
    const t = await B.waitFor("(document.querySelector('#lk_res') || {}).innerText");
    return t && t.includes(code) ? t.replace(/\s+/g, ' ') : false;
  });
  await step('đặt lịch: huỷ lịch (có hỏi xác nhận)', async () => {
    await B.click('#lk_cancel');
    await B.waitFor("document.querySelector('button[form=ask-form]')");
    await B.click('button[form=ask-form]');
    const ok = await B.waitFor("(document.querySelector('#lk_res') || {}).innerText && document.querySelector('#lk_res').innerText.includes('Đã huỷ') && !document.querySelector('#lk_cancel')");
    await shot('booking-huy');
    return !!ok;
  });
  await step('đặt lịch: tra cứu sai SĐT báo không tìm thấy', async () => {
    await B.type('#lk_phone', '0900000000');
    await B.click('#lk_go');
    return (await B.waitFor("(document.querySelector('#lk_err') || {}).textContent")) || false;
  });
  await step('đặt lịch: thiếu đồng ý bị chặn, báo tại form', async () => {
    await B.goto(base + '/modules/reception_booking.html?clinic=PK001');
    await B.waitFor("document.querySelectorAll('#doc option').length");
    await B.type('input[name=full_name]', 'Không Đồng Ý');
    await B.type('input[name=phone]', '0933111999');
    await B.type('input[name=dob]', '1990');
    await pickDoctor();
    await setDate('#date', R.bookDate || day());
    await B.waitFor("document.querySelectorAll('#slot option').length");
    await B.click('button.pri[type=submit]');
    return (await B.waitFor("(document.querySelector('#msg') || {}).textContent")) || false;
  });

  await step('kiosk: màn hình chờ, nhập CCCD, nhận diện', async () => {
    await B.goto(base + '/modules/queue_kiosk.html?k=' + encodeURIComponent(R.kioskToken) + "&clinic=PK001");
    if (!(await B.waitFor("document.querySelector('#go')"))) throw new Error('không có nút bắt đầu');
    await shot('kiosk-home');
    await B.click('#go');
    for (const ch of R.phone) await B.click(`.pad [data-n="${ch}"]`);
    await shot('kiosk-nhap-so');
    await B.click('#send');
    const t = await B.waitFor("document.querySelector('#y') && document.querySelector('#main h2').textContent");
    await shot('kiosk-xac-nhan');
    return t || false;
  });
  await step('kiosk: xác nhận, chọn phòng, lấy số', async () => {
    await B.click('#y');
    await B.click(`[data-room="${R.room}"]`);
    const no = await B.waitFor("(document.querySelector('#ticketno') || {}).textContent");
    await shot('kiosk-phieu');
    return no ? 'số ' + no : false;
  });
  await step('kiosk: đổi sang English', async () => {
    await B.click('.lang [data-l="en"]');
    const t = await B.waitFor("document.querySelector('#title').textContent === 'Take a queue number'");
    await B.click('.lang [data-l="vi"]');
    return !!t;
  });
  await step('kiosk: không có mã kiosk thì báo chưa cấp phép', async () => {
    await B.goto(base + '/modules/queue_kiosk.html?clinic=PK001');
    return (await B.waitFor("document.querySelector('h2.warn') && document.querySelector('h2.warn').textContent")) || false;
  });

  await step('theo dõi lượt: hiện số, phòng, trạng thái', async () => {
    await B.goto(base + '/modules/queue_track.html?t=' + encodeURIComponent(R.trackToken) + "&clinic=PK001");
    const t = await B.waitFor("(document.querySelector('#tk .big') || {}).textContent");
    await shot('track');
    return t === R.display_no ? 'số ' + t : false;
  });
  await step('theo dõi lượt: mã sai báo lỗi', async () => {
    await B.goto(base + '/modules/queue_track.html?t=khongco&clinic=PK001');
    return (await B.waitFor("(document.querySelector('#tk .msg.err') || {}).textContent")) || false;
  });

  await step('TV: hiện số đang chờ của phòng, đồng hồ', async () => {
    await B.viewport({ w: 1920, h: 1080, mobile: false });
    await B.goto(base + '/modules/queue_tv.html?clinic=PK001');
    const t = await B.waitFor(`(document.querySelector('#grid') || {}).innerText && document.querySelector('#grid').innerText.includes(${JSON.stringify(R.display_no)}) && document.querySelector('#clock').textContent`);
    await shot('tv');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return t ? 'đồng hồ ' + t : false;
  });
};
