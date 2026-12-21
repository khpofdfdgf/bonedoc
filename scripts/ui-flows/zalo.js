// Kịch bản nhóm ZL (Zalo OA chatbot, mô phỏng): tiếp tân thử đặt lịch bằng khung chat -> lịch hẹn nguồn Zalo xuất hiện ở trang Lịch hẹn;
// chuyển nhân viên + trả lời ở tab Hội thoại; quản lý xem Cấu hình và Mẫu tin.
//   node scripts/ui-check.js --build --pages zalo_bot,appointments --users none --flow scripts/ui-flows/zalo.js --out "$env:KIROCREW_SCRATCH\w3-ZL\flow"
module.exports = async ({ B, step, shot, login }) => {
  const stamp = String(Date.now()).slice(-6);
  const w = stamp.replace(/\d/g, (d) => 'abcdefghij'[d]), NAME = 'Zalo Kiểm ' + w[0].toUpperCase() + w.slice(1);   // họ tên không được có chữ số
  const PHONE = '09' + stamp + '88';
  const ctx = {};
  const goPage = async (k) => { await B.click(`#nav button[data-k="${k}"]`); return B.waitFor(`document.querySelector('[data-page="${k}"]')`); };
  const outs = () => B.ev("document.querySelectorAll('[data-testid=zb-chat] [data-dir=out]').length");
  const lastOut = () => B.ev("(() => { const a = document.querySelectorAll('[data-testid=zb-chat] [data-dir=out]'); return a.length ? a[a.length - 1].firstChild.textContent : ''; })()");
  const say = async (t) => {
    const n = await outs();
    await B.type('[data-testid=zb-tester] input[name=text]', t);
    await B.click('[data-testid=zb-tester] form button[type=submit]');
    if (!(await B.waitFor(`document.querySelectorAll('[data-testid=zb-chat] [data-dir=out]').length > ${n}`))) throw new Error('Bot không trả lời tin: ' + t);
    return lastOut();
  };
  const clickText = async (root, text, tag = 'button') => {
    const ok = await B.ev(`(() => { const r = document.querySelector(${JSON.stringify(root)}); if (!r) return false;
      const el = [...r.querySelectorAll(${JSON.stringify(tag)})].find(x => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy "${text}" trong ${root}`);
    await B.settle(8000);
  };
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };

  await step('tiếp tân mở trang Zalo OA & chatbot, tab Thử chatbot', async () => {
    await login('tieptan_kv1');
    need(await goPage('zalo_bot'), 'không mở được trang zalo_bot');
    const ok = await B.waitFor("document.querySelector('[data-testid=zb-tester]')");
    await shot('zalo-thu-chatbot');
    return !!ok;
  });

  await step('đặt lịch trọn vòng bằng khung chat (chọn chi nhánh/bác sĩ/ngày/giờ, họ tên, năm sinh, SĐT, đồng ý, xác nhận)', async () => {
    await say('xin chào');
    let t = await say('1');
    for (let i = 0; i < 4 && !/họ và tên/.test(t); i++) t = await say('1');   // chi nhánh -> bác sĩ -> ngày -> giờ: chọn mục đầu
    need(/họ và tên/.test(t), 'chưa tới bước nhập họ tên: ' + t);
    t = await say(NAME); need(/năm sinh/.test(t), t);
    t = await say('1990'); need(/điện thoại/.test(t), t);
    t = await say(PHONE); need(/đồng ý/.test(t), t);
    t = await say('1'); need(/kiểm tra lại/.test(t), t);
    await shot('zalo-xac-nhan');
    t = await say('1');
    const m = /lịch hẹn (\S+) lúc (\d{2}:\d{2}) \S+ \S+ (\d{2})\/(\d{2})/.exec(t);
    need(/Đã ghi nhận lịch hẹn/.test(t) && /chờ phòng khám xác nhận/.test(t) && m, 'không đặt được lịch: ' + t);
    ctx.code = m[1];
    await shot('zalo-da-dat');
    return 'mã lịch ' + ctx.code;
  });

  await step('chưa xác minh: xem lịch phải hỏi xác minh SĐT, hiện mã mô phỏng, nhập mã thì thấy lịch', async () => {
    let t = await say('2'); need(/xác minh/.test(t) && !t.includes(ctx.code), t);
    t = await say(PHONE); need(/mã xác minh/.test(t), t);
    need(await B.waitFor("document.querySelector('[data-testid=zb-devcode] b')"), 'không hiện mã xác minh mô phỏng');
    const code = await B.ev("document.querySelector('[data-testid=zb-devcode] b').textContent");
    t = await say(code); need(t.includes(ctx.code), 'sau xác minh phải thấy lịch vừa đặt: ' + t);
    await say('0');
    return 'đã xác minh và thấy lịch';
  });

  await step('chuyển nhân viên: bot báo đã chuyển', async () => {
    const t = await say('5'); need(/chuyển.*nhân viên/s.test(t), t);
    // đang chờ nhân viên: bot im lặng, chỉ có tin vào tăng lên
    const nIn = await B.ev("document.querySelectorAll('[data-testid=zb-chat] [data-dir=in]').length");
    await B.type('[data-testid=zb-tester] input[name=text]', 'Cho mình hỏi giờ khám buổi sáng nhé');
    await B.click('[data-testid=zb-tester] form button[type=submit]');
    need(await B.waitFor(`document.querySelectorAll('[data-testid=zb-chat] [data-dir=in]').length > ${nIn}`), 'tin gửi khi chờ nhân viên không hiện');
    return !!(await B.waitFor("document.querySelector('[data-testid=zb-tester]').textContent.includes('Đã chuyển nhân viên')"));
  });

  await step('tab Hội thoại: thấy yêu cầu chờ nhân viên, trả lời; tin có thông tin sức khỏe bị chặn', async () => {
    await clickText('[data-page="zalo_bot"] .tabs', 'Hội thoại');
    need(await B.waitFor("document.querySelector('[data-testid=zb-conversations] button[data-uid^=sim-]')"), 'không thấy hội thoại thử');
    await clickText('[data-testid=zb-conversations]', 'Cần trả lời');
    need(await B.waitFor("document.querySelector('[data-testid=zb-thread]')"), 'không mở được khung tin');
    await B.type('[data-testid=zb-conversations] input[name=text]', 'Kết quả xét nghiệm của bạn đã có');
    await B.click('[data-testid=zb-conversations] form button[type=submit]');
    const blocked = await B.waitFor("(document.querySelector('#toast')||{}).textContent && document.querySelector('#toast').textContent.includes('sức khỏe')");
    need(blocked, 'tin chứa thông tin sức khỏe phải bị chặn');
    await B.type('[data-testid=zb-conversations] input[name=text]', 'Phòng khám làm việc từ 7h30 mỗi sáng, mời bạn ghé.');
    await B.click('[data-testid=zb-conversations] form button[type=submit]');
    need(await B.waitFor("document.querySelector('[data-testid=zb-thread]').textContent.includes('mời bạn ghé')"), 'tin trả lời không hiện');
    await shot('zalo-hoi-thoai');
    await clickText('[data-testid=zb-conversations]', 'Đóng yêu cầu');
    await B.click('button[form="ask-form"]');
    need(await B.waitFor("!document.querySelector('[data-testid=zb-conversations]').textContent.includes('Chờ nhân viên từ')"), 'không đóng được yêu cầu');
    return 'đã trả lời và đóng';
  });

  await step('tab Cấu hình (không lộ bí mật) và Mẫu tin, gửi thử mô phỏng', async () => {
    await clickText('[data-page="zalo_bot"] .tabs', 'Cấu hình');
    need(await B.waitFor("document.querySelector('[data-page=zalo_bot]').textContent.includes('Bí mật webhook')"), 'không thấy cấu hình');
    await shot('zalo-cau-hinh');
    await clickText('[data-page="zalo_bot"] .tabs', 'Mẫu tin');
    need(await B.waitFor("document.querySelector('[data-testid=zb-templates] table')"), 'không thấy bảng mẫu tin');
    const txt = await B.ev("document.querySelector('[data-testid=zb-templates]').textContent");
    need(txt.includes('Có kết quả mới') && txt.includes('Quảng cáo') && txt.includes('Chăm sóc'), 'thiếu mẫu tin mặc định');
    await clickText('[data-testid=zb-templates] tbody tr', 'Gửi thử');
    need(await B.waitFor("document.querySelector('[data-testid=zb-preview]')"), 'không hiện bản gửi thử');
    await shot('zalo-mau-tin');
    return 'ok';
  });

  await step('trang Lịch hẹn: lịch đặt qua Zalo xuất hiện (nguồn zalo, chờ xác nhận)', async () => {
    need(await goPage('appointments'), 'không mở được Lịch hẹn');
    const res = await B.ev(`fetch('/api/reception/appointments?date=' + new Date().toISOString().slice(0,10), { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.status)`);
    // ngày của lịch: lấy từ API theo mã (tránh phụ thuộc giờ máy), rồi đặt ô ngày và lọc
    const day = await B.ev(`(async () => { const r = await fetch('/api/reception/appointments?from=' + new Date(Date.now() - 864e5).toISOString().slice(0,10) + '&to=9999', { headers: { 'X-Requested-With': 'clinic' } }); const l = await r.json(); const a = l.find(x => x.code === ${JSON.stringify(ctx.code)}); return a ? a.start_at.slice(0, 10) + '|' + a.source + '|' + a.status : null; })()`);
    need(day, `API Lịch hẹn không có ${ctx.code} (HTTP ${res})`);
    const [d, source, status] = day.split('|');
    need(source === 'zalo' && status === 'pending', `nguồn/trạng thái sai: ${source}/${status}`);
    await B.ev(`(() => { const i = document.querySelector('[data-page="appointments"] input[name=date]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(d)}); i.dispatchEvent(new Event('input', { bubbles: true })); i.closest('form').requestSubmit(); })()`);
    const ok = await B.waitFor(`document.querySelector('[data-page="appointments"]').textContent.includes(${JSON.stringify(NAME)})`);
    await shot('zalo-lich-hen');
    need(ok, `trang Lịch hẹn ngày ${d} không có ${NAME}`);
    return `lịch ${ctx.code} (${source}, ${status}) hiện ở trang Lịch hẹn ngày ${d}`;
  });
};
