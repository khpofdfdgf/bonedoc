// Kịch bản app Giao hàng trên điện thoại (/m, 390 px), nhân viên giaohang_kv1 và đối tác vận chuyển doitac_vanchuyen:
// danh sách đơn -> nhận hàng (mã niêm phong đọc bằng camera giả, giữ lạnh; mất mạng báo "Cần có mạng") -> lấy mã nhận hàng từ hộp thư thử ->
// giao thành công (ảnh lớn bị nén dưới giới hạn, chữ ký, thu hộ) -> nộp tiền -> giao không thành công khi MẤT MẠNG (xếp hàng, gửi lại khi có mạng) -> Đã giao
// -> đối tác chỉ thấy đơn của mình, nhận + giao (người nhận từ chối chụp, có chữ ký) + nộp tiền. Không tên thuốc/chẩn đoán trên màn hình.
//   $env:WEB_STAFF_SCREENS='me,gh_list,gh_order,gh_cod,gh_done'
//   node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mgh-seed.js --flow scripts/ui-flows/mgh.js --out "$env:KIROCREW_SCRATCH\w5-GH\flow"
// Cảnh báo 4xx cố ý: đối tác mở đơn của đối tác khác (403).
const ST = require('./_lib/staff');

const need = (cond, msg) => { if (!cond) throw new Error(msg); };

module.exports = async ({ B, base, step, shot, login }) => {
  const G = global.__gh;
  need(G, 'thiếu dữ liệu seed (mgh-seed.js)');
  const toast = (ms = 6000) => B.waitFor("(document.querySelector('#toast')||{}).textContent", ms);
  const waitText = async (sel, re, ms = 10000) => {
    const ok = await B.waitFor(`new RegExp(${JSON.stringify(re.source)}, ${JSON.stringify(re.flags)}).test((document.querySelector(${JSON.stringify(sel)}) || {}).innerText || '')`, ms);
    need(ok, `không thấy ${re} trong ${sel}: ` + (await B.text(sel)).slice(0, 300));
  };
  // Bấm không chờ mạng lặng (thông báo lỗi chỉ hiện 6 giây; B.click/clickText chờ tới 8 giây).
  const tap = async (sel, text) => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => !x.disabled && (${JSON.stringify(text || '')} === '' || x.textContent.includes(${JSON.stringify(text || '')})));
      if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    need(ok, `không thấy nút ${sel} ${text || ''}`);
  };
  const tapToast = async (sel, text, re) => {
    await tap(sel, text);
    const t = (await B.waitFor(`(() => { const x = (document.querySelector('#toast')||{}).textContent || ''; return ${re}.test(x) ? x : ''; })()`, 6000)) || ((await toast(500)) || '');
    need(re.test(t), `cần thông báo ${re}, được: ${t}`);
    return t;
  };  const screen = (k) => `[data-screen="${k}"]`;
  const offline = (on) => B.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const sheetOk = async (label) => { await B.waitFor("document.querySelector('.pa-sheet')", 5000); await ST.clickText(B, label, '.pa-sheet'); };
  const check = async (root, text) => {
    const ok = await B.ev(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(root + ' label.pa-check')})].find((x) => x.textContent.includes(${JSON.stringify(text)}));
      if (!l) return false; l.scrollIntoView({ block: 'center' }); const i = l.querySelector('input'); if (!i.checked) i.click(); return true; })()`);
    need(ok, `không thấy ô tích "${text}" trong ${root}`);
    await B.settle(4000);
  };
  // Ảnh lớn (nhiễu, vài MB) như ảnh camera điện thoại, đưa vào ô chọn tệp: app phải nén dưới giới hạn máy chủ (1 MB).
  const putPhoto = async (name) => {
    const size = await B.ev(`(async () => {
      const c = document.createElement('canvas'); c.width = 2400; c.height = 1800; const x = c.getContext('2d');
      const d = x.createImageData(c.width, c.height);
      for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 256) | 0;
      x.putImageData(d, 0, 0);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95));
      const inp = document.querySelector('input[name="${name}"]'); if (!inp) return -1;
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'camera.jpg', { type: 'image/jpeg' })); inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true })); return blob.size;
    })()`);
    need(size > 1 << 20, `ảnh thử phải lớn hơn 1 MB, được ${size}`);
    const ok = await B.waitFor(`document.querySelector('[data-gh-photo="${name}"] img')`, 20000);
    need(ok, 'ảnh không hiện xem trước');
    const kb = Number(/(\d+) KB/.exec(await B.text(`[data-gh-photo="${name}"]`))?.[1]);
    need(kb > 0 && kb <= 900, `ảnh sau khi nén phải ≤ 900 KB, được ${kb}`);
    return `${Math.round(size / 1024)} KB -> ${kb} KB`;
  };
  const sign = async () => {
    const box = await B.ev(`(() => { const c = document.querySelector('[data-gh-pad]'); c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    const mv = (type, x, y) => B.cdp('Input.dispatchMouseEvent', { type, x: box.x + x, y: box.y + y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mv('mousePressed', 20, 40); await mv('mouseMoved', 90, 100); await mv('mouseMoved', 160, 50); await mv('mouseMoved', 240, 110); await mv('mouseReleased', 240, 110);
    need(await B.exists('[data-gh-pad].on'), 'chữ ký chưa vẽ được');
  };
  const otpOf = async (id) => {
    await ST.login(B, base, login, 'admin_kv1');
    const out = await ST.api(B, 'GET', '/api/delivery/mock-outbox');
    need(out.status === 200, 'mock-outbox: ' + out.status);
    const m = out.data.filter((x) => x.delivery_id === id).map((x) => /(\d{6})/.exec(x.text || '')).find(Boolean);
    need(m, 'chưa có mã nhận hàng của đơn ' + id);
    return m[1];
  };
  const status = async (id) => (await ST.api(B, 'GET', `/api/delivery/${id}`)).data.delivery?.status;
  const pollStatus = async (id, want, ms = 25000) => {
    const t0 = Date.now(); let s;
    while (Date.now() - t0 < ms) { s = await status(id); if (s === want) return s; await B.settle(1500); }
    throw new Error(`đơn ${id}: trạng thái ${s}, cần ${want}`);
  };
  const photoNames = async (id) => (await ST.api(B, 'GET', `/api/delivery/${id}`)).data;

  await ST.mobile(B);

  // ---------------------------------------------------------------- người giao hàng (nhân viên)
  await step('người giao hàng vào app Giao hàng, có 3 tab + Tôi', async () => {
    await ST.login(B, base, login, 'giaohang_kv1');
    const t = await B.text('.st-appbar');
    need(/Giao hàng/.test(t), 'thanh app: ' + t);
    for (const k of ['gh_list', 'gh_cod', 'gh_done', 'me']) need(await B.exists(`.pa-tabs a[href="#${k}"]`), 'thiếu tab ' + k);
  });

  await step('Cần giao: thấy đúng 2 đơn của mình (A hẹn giờ lên trước), nhãn giữ lạnh, tiền thu hộ; không thấy đơn người khác, không tên thuốc', async () => {
    await ST.open(B, base, 'gh_list');
    await waitText(screen('gh_list'), new RegExp(G.A.name));
    const t = await B.text(screen('gh_list'));
    for (const n of [G.A.name, G.B.name]) need(t.includes(n), 'thiếu đơn ' + n);
    for (const n of [G.C.name, G.D.name]) need(!t.includes(n), 'thấy đơn của người khác: ' + n);
    need(!t.includes(G.drug), 'lộ tên thuốc');
    need(/Giữ lạnh/.test(t) && /250\.000/.test(t), 'thiếu nhãn giữ lạnh/tiền thu hộ');
    need(t.indexOf(G.A.name) < t.indexOf(G.B.name), 'đơn có giờ hẹn phải lên trước');
    need((await B.ev("document.querySelectorAll('[data-gh-order]').length")) === 2, 'số đơn');
    await shot('1-can-giao');
  });

  await step('đơn A: nhận diện người nhận + mã đơn, địa chỉ, gọi điện, bản đồ; không tên thuốc', async () => {
    await ST.open(B, base, 'gh_order', { id: G.A.id });
    await waitText(screen('gh_order'), /nhận hàng từ quầy dược/i);
    const t = await B.text(screen('gh_order'));
    need(t.includes(G.A.name) && t.includes(G.A.code), 'thiếu 2 yếu tố nhận diện');
    need(/12 Lê Lợi/.test(t), 'thiếu địa chỉ');
    need(await B.exists('[data-gh="call"][href="tel:0912345678"]'), 'thiếu nút gọi');
    need(await B.exists('[data-gh="map"][href*="google.com/maps"]'), 'thiếu nút chỉ đường');
    await shot('2-don-a-nhan-hang');
  });

  await step('nhận hàng: quét mã niêm phong bằng camera giả (QR), giữ lạnh bắt buộc, mất mạng báo "Cần có mạng"', async () => {
    await B.click('[data-qr-start]');
    const ok = await B.waitFor(`(document.querySelector('[data-gh="seal"]') || {}).textContent === ${JSON.stringify(G.A.seal)}`, 20000);
    need(ok, 'camera không đọc được mã niêm phong: ' + (await B.text('[data-gh="pickup"]')).slice(0, 200));
    await tapToast(screen('gh_order') + ' button', 'Đã nhận hàng, bắt đầu giao', /giữ lạnh/);

    await check('[data-gh="pickup"]', 'thùng giữ lạnh');
    // GT-25: nhiệt độ lúc nhận bắt buộc với đơn lạnh; ngoài 2-8 °C thì hiện cảnh báo và bắt ghi lý do
    await tapToast(screen('gh_order') + ' button', 'Đã nhận hàng, bắt đầu giao', /nhiệt độ/i);
    await B.type('[data-gh="pickup"] input[name="temp_c"]', '12');
    need(await B.waitFor("document.querySelector('[data-gh=\"cold-out\"]')", 5000), 'ngoài 2-8 °C phải hiện cảnh báo');
    await tapToast(screen('gh_order') + ' button', 'Đã nhận hàng, bắt đầu giao', /lý do/i);
    await B.type('[data-gh="pickup"] input[name="temp_reason"]', 'Mở thùng lâu ở cửa hàng');
    await shot('3a-nhiet-do-ngoai-khoang');
    await offline(true);
    try {
      await tapToast(screen('gh_order') + ' button', 'Đã nhận hàng, bắt đầu giao', /Cần có mạng/);
      await B.settle(2000);

      need(!(await B.exists('.pa-sheet')), 'không được hỏi xác nhận khi mất mạng');
    } finally { await offline(false); }
    await shot('3-nhan-hang-mat-mang');
  });

  await step('nhận hàng khi có mạng: hỏi lại, đơn chuyển sang Đang giao, mã nhận hàng đã gửi', async () => {
    await B.settle(3000);
    await ST.clickText(B, 'Đã nhận hàng, bắt đầu giao', screen('gh_order'));
    await sheetOk('Đã nhận hàng');
    await B.waitFor("document.querySelector('[data-gh=\"deliver\"]')", 15000);
    need(await B.exists('[data-gh="deliver"]'), 'không thấy biểu mẫu giao');
    need((await status(G.A.id)) === 'in_transit', 'đơn chưa in_transit');
    await shot('4-dang-giao');
  });

  await step('giao thành công đơn A: mã nhận hàng, ảnh lớn nén ≤ 900 KB, ghi nhận chụp ảnh, chữ ký, thu hộ', async () => {
    const otp = await otpOf(G.A.id);
    await ST.login(B, base, login, 'giaohang_kv1');
    await ST.open(B, base, 'gh_order', { id: G.A.id });
    await B.waitFor("document.querySelector('[data-gh=\"deliver\"]')", 15000);
    await B.type('[data-gh="deliver"] .pa-otp', otp);
    await tapToast('[data-gh-submit="deliver"]', '', /nhiệt độ/i);   // đơn lạnh: nhiệt độ lúc giao bắt buộc (GT-25)
    await B.type('[data-gh="deliver"] input[name="temp_c"]', '5.5');
    await tapToast('[data-gh-submit="deliver"]', '', /ảnh/i);

    const info = await putPhoto('photo');
    await tapToast('[data-gh-submit="deliver"]', '', /báo cho người nhận/);

    await check('[data-gh="deliver"]', 'Tôi đã báo cho người nhận');
    await sign();
    await tapToast('[data-gh-submit="deliver"]', '', /thu đủ/);

    await check('[data-gh="deliver"]', 'Tôi đã thu đủ');
    await shot('5-form-giao');
    await B.click('[data-gh-submit="deliver"]');
    await sheetOk('Đã giao');
    await waitText(screen('gh_order'), /Đã giao/, 15000);
    need(await B.exists('[data-gh="delivered"]'), 'thiếu thông báo đã giao');
    need((await status(G.A.id)) === 'delivered', 'máy chủ chưa ghi đã giao');
    await shot('6-da-giao');
    return info;
  });

  await step('máy chủ lưu ảnh ≤ 1 MB + chữ ký, điều phối xem được (không có tên thuốc trong dữ liệu người giao)', async () => {
    await ST.login(B, base, login, 'duocsi_kv1');
    const d = (await ST.api(B, 'GET', `/api/delivery/${G.A.id}`)).data;
    const proof = d.proofs.find((p) => p.kind === 'delivered');
    need(proof && proof.has_photo && proof.has_signature && proof.otp_ok === 1, 'thiếu bằng chứng giao: ' + JSON.stringify(d.proofs));
    const p = (await ST.api(B, 'GET', `/api/delivery/${G.A.id}/proofs/${proof.id}`)).data;
    const bytes = Buffer.from(String(p.photo).split(',')[1], 'base64').length;
    need(bytes <= 1 << 20, 'ảnh lưu quá 1 MB: ' + bytes);
    return `ảnh ${Math.round(bytes / 1024)} KB`;
  });

  await step('điều phối thấy nhiệt độ lúc nhận 12 °C (kèm lý do) + lúc giao 5.5 °C và cảnh báo hàng lạnh', async () => {
    await ST.login(B, base, login, 'duocsi_kv1');
    const d = (await ST.api(B, 'GET', `/api/delivery/${G.A.id}`)).data;
    need(d.delivery.cold.temp_pickup === 12 && d.delivery.cold.temp_deliver === 5.5, 'nhiệt độ: ' + JSON.stringify(d.delivery.cold));
    need(d.delivery.cold.temp_pickup_reason === 'Mở thùng lâu ở cửa hàng', 'thiếu lý do: ' + JSON.stringify(d.delivery.cold));
    need(d.cold_alerts.some((a) => a.code === 'cold_temp_out' && a.when === 'pickup'), 'thiếu cảnh báo điều phối: ' + JSON.stringify(d.cold_alerts));
    need(d.events.some((e) => e.event === 'cold_alert'), 'thiếu sự kiện cold_alert');
    need((await ST.api(B, 'GET', '/api/delivery/stats')).data.cold_alerts >= 1, 'thống kê cảnh báo lạnh');
  });

  await step('Thu hộ: tiền chưa nộp 250.000, nộp tiền (hỏi lại), còn 0, có phiếu nộp', async () => {
    await ST.login(B, base, login, 'giaohang_kv1');
    await ST.open(B, base, 'gh_cod');
    await waitText(screen('gh_cod'), /Chưa nộp/);
    need(/250\.000/.test(await B.text('[data-gh="cod-pending"]')), 'tiền chưa nộp: ' + (await B.text('[data-gh="cod-sum"]')));
    await shot('7-thu-ho');
    await B.click('[data-gh-submit="handover"]');
    await sheetOk('Nộp tiền');
    await B.waitFor("document.querySelector('[data-gh=\"handovers\"]')", 15000);
    need(/^0/.test(await B.text('[data-gh="cod-pending"]')), 'sau khi nộp phải còn 0: ' + (await B.text('[data-gh="cod-sum"]')));
    need(/NT\d+/.test(await B.text('[data-gh="handovers"]')), 'thiếu phiếu nộp');
    need(!(await B.exists('[data-gh-submit="handover"]')), 'nút nộp phải biến mất');
    await shot('8-da-nop');
  });

  await step('đơn B (đơn thuốc, ghi chú có tên thuốc): không lộ tên thuốc; giao không thành công khi MẤT MẠNG -> lưu trên máy', async () => {
    need((await ST.api(B, 'POST', `/api/delivery/${G.B.id}/pickup`, {})).status === 200, 'nhận hàng đơn B');
    await ST.open(B, base, 'gh_order', { id: G.B.id });
    await B.waitFor("document.querySelector('[data-gh-tab=\"fail\"]')", 15000);
    const t = await B.text(screen('gh_order'));
    need(t.includes(G.B.name) && t.includes(G.B.code), 'thiếu nhận diện');
    need(!t.includes(G.drug) && !/viêm phổi/i.test(t), 'lộ tên thuốc/chẩn đoán');
    await B.click('[data-gh-tab="fail"]');
    await B.select('select[name="reason"]', 'absent');
    await putPhoto('fail_photo');
    await shot('9-khong-thanh-cong');
    await offline(true);
    try {
      await B.click('[data-gh-submit="fail"]');
      await sheetOk('Báo không thành công');
      const ok = await B.waitFor("document.querySelector('[data-gh=\"queued\"]')", 10000);
      need(ok, 'mất mạng phải lưu trên máy: ' + ((await toast()) || '') + ' | ' + (await B.text('[data-gh="fail"]')).slice(0, 200));
      need(await B.waitFor("/việc chờ gửi/.test((document.querySelector('.wp-ob')||{}).textContent || '')", 8000), 'thiếu dải "việc chờ gửi"');
      await shot('10-cho-gui');
    } finally { await offline(false); }
  });

  await step('có mạng lại: việc chờ tự gửi (hoặc bấm Gửi lại), đơn B thành "giao không thành công", dải chờ biến mất', async () => {
    await B.waitFor("document.querySelector('.pa-tabs')", 5000);
    let s = null;
    try { s = await pollStatus(G.B.id, 'failed', 12000); } catch { /* chưa tự gửi: bấm Gửi lại */ }
    if (!s) {
      await B.waitFor("[...document.querySelectorAll('.wp-ob button')].some((b) => /Gửi lại/.test(b.textContent))", 5000);
      await ST.clickText(B, 'Gửi lại', '.wp-ob');
      await pollStatus(G.B.id, 'failed', 25000);
    }
    need(await B.waitFor("!document.querySelector('.wp-ob')", 15000), 'dải chờ gửi chưa biến mất: ' + (await B.text('.wp-ob')));
    const d = (await ST.api(B, 'GET', `/api/delivery/${G.B.id}`)).data;
    need(d.proofs.filter((p) => p.kind === 'failed').length === 1 && d.delivery.attempts === 1, 'ghi nhận trùng/thiếu: ' + JSON.stringify(d.proofs));
  });

  await step('Đã giao: thấy A (đã giao) và B (không thành công), tổng thu hộ trong ngày', async () => {
    await ST.open(B, base, 'gh_done');
    await waitText(screen('gh_done'), new RegExp(G.A.name));
    const t = await B.text(screen('gh_done'));
    need(t.includes(G.B.name) && /Đã giao/.test(t) && /Giao không thành công/.test(t), 'nội dung: ' + t.slice(0, 300));
    need(/250\.000/.test(await B.text('[data-gh="done-sum"]')), 'tổng thu hộ');
    need(!t.includes(G.drug), 'lộ tên thuốc');
    await shot('11-da-giao');
  });

  // ---------------------------------------------------------------- đối tác vận chuyển
  await step('đối tác vận chuyển vào app Giao hàng, chỉ thấy đơn của đối tác mình', async () => {
    await ST.login(B, base, login, 'doitac_vanchuyen');
    need(/Giao hàng/.test(await B.text('.st-appbar')), 'thanh app');
    await ST.open(B, base, 'gh_list');
    await waitText(screen('gh_list'), new RegExp(G.C.name));
    const t = await B.text(screen('gh_list'));
    for (const n of [G.A.name, G.B.name, G.D.name]) need(!t.includes(n), 'thấy đơn không phải của mình: ' + n);
    need((await B.ev("document.querySelectorAll('[data-gh-order]').length")) === 1, 'số đơn');
    await shot('12-doi-tac-can-giao');
    // đơn của đối tác khác: máy chủ trả 404 như đơn không tồn tại (không dò được id)
    const r = await ST.api(B, 'GET', `/api/delivery/${G.D.id}`);
    need(r.status === 404, 'đơn của đối tác khác phải bị chặn, được ' + r.status);
  });

  await step('đối tác nhận hàng (không niêm phong, không giữ lạnh) rồi giao: người nhận từ chối chụp, mã nhận hàng + chữ ký + thu hộ', async () => {
    await ST.open(B, base, 'gh_order', { id: G.C.id });
    await waitText(screen('gh_order'), /nhận hàng từ quầy dược/i);
    await ST.clickText(B, 'Đã nhận hàng, bắt đầu giao', screen('gh_order'));
    await sheetOk('Đã nhận hàng');
    await B.waitFor("document.querySelector('[data-gh=\"deliver\"]')", 15000);
    const otp = await otpOf(G.C.id);
    await ST.login(B, base, login, 'doitac_vanchuyen');
    await ST.open(B, base, 'gh_order', { id: G.C.id });
    await B.waitFor("document.querySelector('[data-gh=\"deliver\"]')", 15000);
    await B.type('[data-gh="deliver"] .pa-otp', otp);
    await check('[data-gh="deliver"]', 'Người nhận từ chối chụp ảnh');
    need(!(await B.exists('[data-gh-photo="photo"]')), 'từ chối chụp: không còn ô chụp ảnh');
    await check('[data-gh="deliver"]', 'Tôi đã thu đủ');
    await tapToast('[data-gh-submit="deliver"]', '', /chữ ký/i);
    await sign();
    await shot('13-doi-tac-giao');
    await B.click('[data-gh-submit="deliver"]');
    await sheetOk('Đã giao');
    await waitText(screen('gh_order'), /Đã giao/, 15000);
    need((await status(G.C.id)) === 'delivered', 'đơn C chưa giao');
    const d = (await ST.api(B, 'GET', `/api/delivery/${G.C.id}`)).data;
    need(d.proofs[0].reason === 'photo_refused' && d.proofs[0].has_signature && !d.proofs[0].has_photo, 'bằng chứng từ chối chụp: ' + JSON.stringify(d.proofs));
  });

  await step('đối tác nộp tiền thu hộ 100.000', async () => {
    await ST.open(B, base, 'gh_cod');
    await waitText(screen('gh_cod'), /Chưa nộp/);
    need(/100\.000/.test(await B.text('[data-gh="cod-pending"]')), 'tiền chưa nộp: ' + (await B.text('[data-gh="cod-sum"]')));
    await B.click('[data-gh-submit="handover"]');
    await sheetOk('Nộp tiền');
    await B.waitFor("document.querySelector('[data-gh=\"handovers\"]')", 15000);
    need(/^0/.test(await B.text('[data-gh="cod-pending"]')), 'còn tiền chưa nộp');
    await shot('14-doi-tac-thu-ho');
    await ST.open(B, base, 'gh_done');
    await waitText(screen('gh_done'), new RegExp(G.C.name));
    need(!(await B.text(screen('gh_done'))).includes(G.A.name), 'đối tác thấy đơn của người khác');
  });
};
