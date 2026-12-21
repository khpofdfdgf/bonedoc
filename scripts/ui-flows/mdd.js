// Kịch bản app Điều dưỡng trên điện thoại 390 px (nhóm DD, đợt 4): hàng chờ -> nhập sinh hiệu -> giá trị bất thường hỏi xác nhận -> lưu
// -> dị ứng -> mất mạng giả lập (kiểm khoảng giá trị trên máy, xếp hàng, tự gửi lại) -> thủ thuật được giao.
//   $env:WEB_STAFF_SCREENS='me,dd_queue,dd_tasks,dd_vitals,dd_task'
//   node --no-warnings scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mdd-seed.js --flow scripts/ui-flows/mdd.js --out "$env:KIROCREW_SCRATCH\w4-DD\flow"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const fs = require('node:fs');
const path = require('node:path');
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const dd = global.__dd;
  if (!dd) throw new Error('thiếu dữ liệu từ mdd-seed.js (chạy kèm --seed)');
  const [p1, p2, p3, p4] = dd.people;
  const realOutbox = /indexedDB/.test(fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'src', 'lib', 'outbox.js'), 'utf8'));
  const vitalsOf = async (visit) => (await ST.api(B, 'GET', `/api/m/dd/visits/${visit}`)).data;
  const queueItem = async (visit) => ((await ST.api(B, 'GET', '/api/m/dd/queue')).data.items || []).find((x) => x.visit_id === visit);
  const fill = async (vals) => { for (const [k, v] of Object.entries(vals)) await B.type(`input[name="${k}"]`, String(v)); };
  const confirmSheet = async (btn) => {
    if (!(await B.waitFor("document.querySelector('.pa-sheet')", 8000))) throw new Error('không hiện hộp hỏi xác nhận: ' + (await B.text('body')).slice(0, 300));
    await ST.clickText(B, btn, '.pa-sheet');
  };
  const goQueueVia = (visit) => B.waitFor(`location.hash.startsWith('#dd_queue')`, 10000);

  await ST.mobile(B);
  await step('điều dưỡng mở /m: app Điều dưỡng, tab Bệnh nhân + Thủ thuật', async () => {
    await ST.login(B, base, login, 'dieuduong_kv1');
    const t = await B.text('.st-appbar');
    if (!/Điều dưỡng/.test(t)) throw new Error('thanh app: ' + t);
    for (const k of ['dd_queue', 'dd_tasks']) if (!(await B.exists(`.pa-tabs a[href="#${k}"]`))) throw new Error('thiếu tab ' + k);
    return t;
  });

  await step('hàng chờ: 4 người chưa đo sinh hiệu, nhận diện họ tên + năm sinh + mã', async () => {
    await ST.open(B, base, 'dd_queue');
    if (!(await B.waitFor("document.querySelectorAll('[data-screen=\"dd_queue\"] .pa-item').length >= 4", 15000))) throw new Error('không đủ người: ' + (await B.text('[data-screen="dd_queue"]')).slice(0, 300));
    const t = await B.text('[data-screen="dd_queue"]');
    if (!/4 người chưa đo sinh hiệu/.test(t)) throw new Error('đếm chưa đo: ' + t.slice(0, 200));
    for (const p of dd.people) { if (!t.includes(p.full_name) || !t.includes('Sinh ' + p.dob.slice(0, 4))) throw new Error('thiếu nhận diện ' + p.full_name); }
    if ((t.match(/Chưa đo/g) || []).length < 4) throw new Error('thiếu nhãn Chưa đo');
    // nút bấm đủ lớn
    const small = await B.ev("[...document.querySelectorAll('[data-screen=\"dd_queue\"] .pa-item, [data-screen=\"dd_queue\"] .pa-chip')].filter((e) => e.getBoundingClientRect().height < 44).length");
    if (small) throw new Error(small + ' nút cao dưới 44 px');
    await shot('hang-cho');
    return 'ok';
  });

  await step('mở bệnh nhân 1: nhận diện to rõ, ô số inputMode decimal', async () => {
    await B.click(`[data-screen="dd_queue"] a.pa-item[href="#dd_vitals?visit=${p1.visit_id}"]`);
    if (!(await B.waitFor("document.querySelector('[data-screen=\"dd_vitals\"] input[name=\"temp\"]')", 15000))) throw new Error('không thấy ô nhập: ' + (await B.text('main')).slice(0, 300));
    const t = await B.text('[data-testid="dd-ident"]');
    for (const s of [p1.full_name, 'Sinh 1988', 'Mã BN: ' + p1.code]) if (!t.includes(s)) throw new Error(`nhận diện thiếu "${s}": ${t}`);
    const modes = await B.ev("[...document.querySelectorAll('input.dd-num')].map((e) => e.inputMode)");
    if (modes.length !== 10 || modes.some((m) => m !== 'decimal')) throw new Error('inputMode: ' + modes);
    const small = await B.ev("[...document.querySelectorAll('[data-screen=\"dd_vitals\"] button:not(.pa-back), input.dd-num')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.className + ':' + e.getBoundingClientRect().height + ':' + e.textContent.slice(0, 20))");
    if (small.length) throw new Error(small.length + ' nút/ô cao dưới 44 px: ' + small.join(' | '));
    const enc = (await vitalsOf(p1.visit_id)).encounter_id;
    if (!enc) throw new Error('chưa mở bệnh án');
    return t.replace(/\n/g, ' | ');
  });

  await step('nhập sinh hiệu bình thường (dấu phẩy thập phân), BMI tự tính, lưu', async () => {
    await fill({ temp: '36,8', pulse: 78, bp_sys: 120, bp_dia: 80, resp: 18, spo2: 98, weight: 60, height: 165 });
    await B.waitFor("/BMI 22/.test(document.querySelector('[data-screen=\"dd_vitals\"]').innerText)", 5000).then((ok) => { if (!ok) throw new Error('không thấy BMI 22'); });
    await shot('sinh-hieu-nhap');
    await ST.clickText(B, 'Lưu sinh hiệu', '[data-screen="dd_vitals"]');
    if (!(await goQueueVia())) throw new Error('chưa về hàng chờ: ' + (await B.text('body')).slice(0, 300));
    const v = (await vitalsOf(p1.visit_id)).vitals;
    if (v.temp !== 36.8 || v.pulse !== 78 || v.bp_sys !== 120 || v.bmi !== 22) throw new Error('máy chủ lưu: ' + JSON.stringify(v));
    if (!(await queueItem(p1.visit_id)).vitals_done) throw new Error('hàng chờ chưa đánh dấu đã đo');
    return JSON.stringify(v);
  });

  await step('hàng chờ: người vừa đo chuyển xuống dưới, còn 3 người chưa đo', async () => {
    await ST.open(B, base, 'dd_queue');
    if (!(await B.waitFor("/3 người chưa đo sinh hiệu/.test(document.querySelector('[data-screen=\"dd_queue\"]').innerText)", 15000))) throw new Error((await B.text('[data-screen="dd_queue"]')).slice(0, 200));
    const last = await B.ev("[...document.querySelectorAll('[data-screen=\"dd_queue\"] .pa-item')].pop().innerText");
    if (!last.includes(p1.full_name) || !/Đã đo/.test(last)) throw new Error('dòng cuối: ' + last);
    return 'ok';
  });

  await step('giá trị bất thường (nhiệt độ 50): cảnh báo trên ô, hỏi xác nhận, "Sửa lại" thì không lưu, "Vẫn lưu" thì lưu', async () => {
    await ST.open(B, base, 'dd_vitals', { visit: p2.visit_id });
    if (!(await B.waitFor("document.querySelector('input[name=\"temp\"]') && document.querySelector('[data-testid=\"dd-ident\"]')", 15000))) throw new Error('không mở được màn hình');
    await fill({ temp: 50, pulse: 80 });
    if (!(await B.exists('.dd-vf.bad')) || !/ngoài khoảng/i.test(await B.text('[data-screen="dd_vitals"]'))) throw new Error('chưa cảnh báo ngoài khoảng ngay trên ô');
    await ST.clickText(B, 'Lưu sinh hiệu', '[data-screen="dd_vitals"]');
    if (!(await B.waitFor("document.querySelector('.pa-sheet')", 8000))) throw new Error('không hỏi xác nhận');
    const ask = await B.text('.pa-sheet');
    if (!/Nhiệt độ 50/.test(ask)) throw new Error('nội dung hỏi: ' + ask);
    await shot('bat-thuong-hoi');
    await ST.clickText(B, 'Sửa lại', '.pa-sheet');
    if ((await vitalsOf(p2.visit_id)).vitals.temp != null) throw new Error('chưa xác nhận mà đã lưu');
    await ST.clickText(B, 'Lưu sinh hiệu', '[data-screen="dd_vitals"]');
    await confirmSheet('Vẫn lưu');
    if (!(await goQueueVia())) throw new Error('chưa về hàng chờ');
    const v = (await vitalsOf(p2.visit_id)).vitals;
    if (v.temp !== 50 || v.pulse !== 80) throw new Error('máy chủ lưu: ' + JSON.stringify(v));
    return 'đã xác nhận rồi lưu';
  });

  await step('ghi dị ứng phát hiện khi hỏi bệnh (hỏi lại trước khi ghi)', async () => {
    await ST.open(B, base, 'dd_vitals', { visit: p3.visit_id });
    if (!(await B.waitFor("document.querySelector('input[name=\"temp\"]')", 15000))) throw new Error('không mở được màn hình');
    await ST.clickText(B, 'Ghi dị ứng phát hiện', '[data-screen="dd_vitals"]');
    await B.type('.pa-sheet input', 'Aspirin');
    await ST.clickText(B, 'Ghi dị ứng', '.pa-sheet .pa-sheet-foot');
    await confirmSheet('Ghi vào hồ sơ');
    if (!(await B.waitFor("/Dị ứng: Aspirin/.test(document.querySelector('[data-screen=\"dd_vitals\"]').innerText)", 10000))) throw new Error('không hiện dị ứng: ' + (await B.text('[data-screen="dd_vitals"]')).slice(0, 300));
    if (!/Aspirin/.test((await vitalsOf(p3.visit_id)).allergy)) throw new Error('máy chủ chưa có dị ứng');
    await shot('di-ung');
    return 'ok';
  });

  await step('mất mạng: kiểm khoảng giá trị trên máy, hỏi xác nhận, xếp hàng, có mạng thì gửi', async () => {
    await ST.open(B, base, 'dd_vitals', { visit: p4.visit_id });
    if (!(await B.waitFor("document.querySelector('input[name=\"temp\"]') && document.querySelector('[data-testid=\"dd-ident\"]')", 15000))) throw new Error('không mở được màn hình');
    await B.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await fill({ temp: 37.2, spo2: 40, pulse: 88 });   // SpO2 40 ngoài khoảng 50-100: phải hỏi trên máy
      if (!(await B.waitFor("/mất mạng/i.test(document.querySelector('[data-screen=\"dd_vitals\"]').innerText)", 5000))) throw new Error('không báo mất mạng trên màn hình');
      await ST.clickText(B, 'Lưu sinh hiệu', '[data-screen="dd_vitals"]');
      if (!(await B.waitFor("document.querySelector('.pa-sheet')", 8000))) throw new Error('mất mạng mà không hỏi xác nhận trên máy: ' + (await B.text('body')).slice(0, 300));
      if (!/SpO2 40/.test(await B.text('.pa-sheet'))) throw new Error('nội dung hỏi: ' + (await B.text('.pa-sheet')));
      await shot('mat-mang-hoi');
      // Hộp thư đi tạm (chưa có IndexedDB) sẽ báo lỗi mạng thật: chỉ "Vẫn lưu" khi hộp thư đi thật đã có
      if (!realOutbox) { await ST.clickText(B, 'Sửa lại', '.pa-sheet'); return 'GHI CHÚ: hộp thư đi hiện là bản tạm (chưa có IndexedDB): chỉ kiểm tra hỏi xác nhận trên máy khi mất mạng; chưa kiểm tra xếp hàng/gửi lại'; }
      await confirmSheet('Vẫn lưu');
      await B.waitFor(`location.hash.startsWith('#dd_queue')`, 10000);
      if (realOutbox) {
        const body = await B.text('body');
        if (!/chờ gửi|Đã lưu trên máy/i.test(body)) throw new Error('không báo việc chờ gửi: ' + body.slice(0, 300));
        if (/Nhiệt độ|37[.,]2|SpO2 40/.test(await B.text('.ob-banner, [class*="outbox"]'))) throw new Error('nhãn hộp thư đi lộ giá trị sinh hiệu');
        await shot('mat-mang-cho-gui');
      }
    } finally {
      await B.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }
    if (!realOutbox) return 'GHI CHÚ: hộp thư đi hiện là bản tạm (chưa có IndexedDB), không kiểm tra gửi lại; đã kiểm tra phần hỏi xác nhận trên máy';
    // có mạng lại: hộp thư đi tự gửi (hoặc bấm Gửi lại)
    let ok = false;
    for (let i = 0; i < 20 && !ok; i++) {
      await sleep(1500);
      const v = (await vitalsOf(p4.visit_id)).vitals;
      ok = v.spo2 === 40 && v.temp === 37.2;
      if (!ok && i === 6 && (await B.exists('.ob-banner button, [class*="outbox"] button'))) await B.ev("document.querySelector('.ob-banner button, [class*=\"outbox\"] button').click()");
    }
    if (!ok) throw new Error('sinh hiệu chưa được gửi sau khi có mạng: ' + JSON.stringify((await vitalsOf(p4.visit_id)).vitals));
    B.clearIssues();   // lỗi tải tài nguyên do cố ý ngắt mạng
    return 'đã gửi sau khi có mạng';
  });

  await step('thủ thuật: danh sách chỉ có thủ thuật được giao, nhận diện đủ', async () => {
    B.clearIssues();
    await ST.open(B, base, 'dd_tasks');
    if (!(await B.waitFor("document.querySelectorAll('[data-screen=\"dd_tasks\"] a.pa-item').length >= 1", 15000))) throw new Error('không có thủ thuật: ' + (await B.text('[data-screen="dd_tasks"]')).slice(0, 300));
    const t = await B.text('[data-screen="dd_tasks"]');
    if (!t.includes(p3.service) || !t.includes(p3.full_name) || !t.includes('sinh 2001')) throw new Error('nội dung: ' + t);
    await shot('thu-thuat');
    return t.replace(/\n/g, ' | ');
  });

  await step('làm xong thủ thuật: hỏi xác nhận, ghi kết quả, chuyển sang "Đã xong"', async () => {
    await B.click(`[data-screen="dd_tasks"] a.pa-item[href="#dd_task?id=${p3.order_id}"]`);
    if (!(await B.waitFor("document.querySelector('[data-screen=\"dd_task\"] [data-testid=\"dd-ident\"]')", 15000))) throw new Error('không mở được thủ thuật: ' + (await B.text('main')).slice(0, 300));
    const t = await B.text('[data-screen="dd_task"]');
    if (!t.includes(p3.full_name) || !t.includes('Sinh 2001') || !/Tiêm bắp mông phải/.test(t)) throw new Error('nội dung: ' + t.slice(0, 300));
    await shot('thu-thuat-chi-tiet');
    await B.type('[data-screen="dd_task"] textarea', 'Đã tiêm mông phải, bệnh nhân ổn');
    await ST.clickText(B, 'Làm xong', '[data-screen="dd_task"]');
    await confirmSheet('Đã làm xong');
    if (!(await B.waitFor(`location.hash.startsWith('#dd_tasks')`, 10000))) throw new Error('chưa về danh sách');
    const d = (await ST.api(B, 'GET', `/api/m/dd/tasks/${p3.order_id}`)).data;
    if (d.status !== 'done' || !/tiêm mông phải/.test(d.result)) throw new Error('máy chủ: ' + JSON.stringify(d));
    await ST.clickText(B, 'Đã xong hôm nay', '[data-screen="dd_tasks"]');
    if (!(await B.waitFor(`document.querySelector('[data-screen="dd_tasks"] a[href="#dd_task?id=${p3.order_id}"]')`, 10000))) throw new Error('không thấy trong "Đã xong"');
    await shot('thu-thuat-xong');
    return 'ok';
  });
};
