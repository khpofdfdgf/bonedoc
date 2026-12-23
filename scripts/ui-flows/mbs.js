// Kịch bản app Bác sĩ trên điện thoại (/m, 390 px): hàng chờ -> chi tiết -> mời vào khám; hồ sơ; kết quả nguy kịch -> xác nhận đã biết;
// chi tiết kết quả; xem ảnh CĐHA; tái khám; vai trò khác bị chặn.
//   $env:WEB_STAFF_SCREENS='me,bs_queue,bs_results,bs_followups,bs_visit,bs_result,bs_patient,bs_image'
//   node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mbs-seed.js --flow scripts/ui-flows/mbs.js --out "$env:KIROCREW_SCRATCH\w4-BS\flow"
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login }) => {
  const wait = async (expr, what, ms = 15000) => { const r = await B.waitFor(expr, ms); if (!r) throw new Error('Không thấy: ' + what + ' | ' + (await B.text('body')).slice(0, 240)); return r; };
  const noOverflow = async (what) => {
    const w = await B.ev('document.documentElement.scrollWidth');
    if (w > 392) throw new Error(`${what}: tràn ngang ${w}px`);
  };
  const smallButtons = async (what) => {
    const bad = await B.ev(`[...document.querySelectorAll('.st-app button:not(.st-appbar), .st-app a.pa-btn')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 40 && !b.classList.contains('pa-x')).map((b) => b.textContent.trim().slice(0, 20))`);
    if (bad.length) throw new Error(`${what}: nút thấp hơn 44px: ${bad.join(', ')}`);
  };
  const clickIn = (root, text) => ST.clickText(B, text, root);
  let ids = {};

  await ST.mobile(B);
  await step('bác sĩ: hàng chờ của tôi (có lượt chờ, đang khám, dị ứng)', async () => {
    await ST.login(B, base, login, 'bacsi_kv1');
    await ST.open(B, base, 'bs_queue');
    await wait("document.querySelector('[data-role=bs-queue] .pa-item')", 'danh sách hàng chờ');
    const t = await B.text('[data-screen="bs_queue"]');
    for (const s of ['Trần Thị Bình', 'Lê Văn Chính', 'Phạm Minh Đức', 'Đang khám', 'Dị ứng']) if (!t.includes(s)) throw new Error('thiếu "' + s + '": ' + t.slice(0, 300));
    await noOverflow('hàng chờ'); await smallButtons('hàng chờ');
    await shot('01-hang-cho');
    return t.slice(0, 80);
  });
  await step('hàng chờ: chọn "Tất cả", tab dưới đúng app Bác sĩ', async () => {
    await clickIn('[data-screen="bs_queue"]', 'Tất cả');
    await B.settle(2000);
    if (!(await B.exists('.pa-tabs a[href="#bs_results"]')) || !(await B.exists('.pa-tabs a[href="#bs_followups"]'))) throw new Error('thiếu tab Kết quả/Tái khám');
    await clickIn('[data-screen="bs_queue"]', 'Của tôi');
    return 'ok';
  });
  await step('chi tiết lượt chờ: nhận diện 2 yếu tố, dị ứng nổi bật, sinh hiệu, mở bản đầy đủ', async () => {
    await clickIn('[data-screen="bs_queue"]', 'Trần Thị Bình');
    await wait("document.querySelector('[data-screen=\"bs_visit\"] [data-role=bs-visit]')", 'chi tiết lượt khám');
    await wait("document.querySelector('[data-role=bs-vitals]')", 'sinh hiệu');
    const head = await B.text('[data-role=bs-patient]');
    if (!/Trần Thị Bình/.test(head) || !/Sinh 1985/.test(head) || !/Mã /.test(head) || /Mã —/.test(head)) throw new Error('nhận diện: ' + head);
    const al = await B.text('[data-role=bs-allergy]');
    if (!/Penicillin/.test(al)) throw new Error('dị ứng: ' + al);
    const v = await B.text('[data-role=bs-vitals]');
    if (!/150\/95/.test(v)) throw new Error('sinh hiệu: ' + v);
    if (!(await B.exists('[data-role=bs-full][href="/quan-ly#clin_exam"]'))) throw new Error('thiếu nút khám trên máy tính');
    const body = await B.text('[data-screen="bs_visit"]');
    if (/Kê đơn|Kết thúc khám/.test(body.replace(/Kê đơn, chẩn đoán và kết thúc khám làm trên bản đầy đủ/, ''))) throw new Error('có nút kê đơn/kết thúc khám trên điện thoại');
    await noOverflow('chi tiết'); await smallButtons('chi tiết');
    await shot('02-chi-tiet-luot-cho');
    return head.replace(/\s+/g, ' ');
  });
  await step('mời vào khám (hỏi lại) -> trạng thái Đang khám', async () => {
    await clickIn('[data-screen="bs_visit"]', 'Mời vào khám');
    await wait("document.querySelector('.pa-sheet')", 'hộp hỏi lại');
    await shot('03-hoi-lai-moi-vao-kham');
    await clickIn('.pa-sheet-foot', 'Mời vào khám');
    await wait("document.querySelector('[data-screen=\"bs_visit\"]')?.textContent.includes('Đang khám')", 'trạng thái Đang khám', 10000);
    const q = await ST.api(B, 'GET', '/api/clinical/queue?all=1');
    const row = q.data.find((x) => x.full_name === 'Trần Thị Bình');
    if (!row || row.status !== 'examining') throw new Error('máy chủ chưa chuyển sang đang khám: ' + JSON.stringify(row));
    await shot('04-dang-kham');
    return 'ok';
  });
  await step('hồ sơ bệnh nhân (chỉ đọc), không có phá kính', async () => {
    await clickIn('[data-screen="bs_visit"]', 'Hồ sơ bệnh nhân');
    await wait("document.querySelector('[data-role=bs-patient-record]')", 'hồ sơ');
    const t = await B.text('[data-screen="bs_patient"]');
    if (!/Trần Thị Bình/.test(t) || !/Penicillin/.test(t) || !/Chỉ xem/.test(t)) throw new Error(t.slice(0, 300));
    if (/phá kính|khẩn cấp/i.test(t.replace(/Truy cập khẩn cấp chỉ làm được trên bản đầy đủ/, ''))) throw new Error('có phá kính trên điện thoại');
    await noOverflow('hồ sơ');
    await shot('05-ho-so');
    return 'ok';
  });
  await step('kết quả: cảnh báo nguy kịch chờ xác nhận + kết quả mới', async () => {
    await ST.open(B, base, 'bs_results');
    await wait("document.querySelector('[data-role=bs-alert]')", 'thẻ cảnh báo nguy kịch');
    await wait("document.querySelector('[data-role=bs-new-results] .pa-item')", 'kết quả mới');
    const t = await B.text('[data-screen="bs_results"]');
    if (!/Phạm Minh Đức/.test(t) || !/Đã biết/.test(t)) throw new Error(t.slice(0, 300));
    await noOverflow('kết quả'); await smallButtons('kết quả');
    await shot('06-ket-qua-nguy-kich');
    return t.slice(0, 100).replace(/\s+/g, ' ');
  });
  await step('xác nhận đã biết kèm ghi chú -> máy chủ ghi nhận', async () => {
    await clickIn('[data-role=bs-alert]', 'Đã biết');
    await wait("document.querySelector('.pa-sheet textarea')", 'hộp ghi chú');
    await ST.setValue(B, '.pa-sheet textarea', 'Đã gọi bệnh nhân, hẹn tái khám ngay');
    await shot('07-xac-nhan-da-biet');
    await clickIn('.pa-sheet-foot', 'Đã biết');
    await wait("!document.querySelector('[data-role=bs-alert]')", 'thẻ cảnh báo biến mất', 10000);
    const a = await ST.api(B, 'GET', '/api/clinical/lab/alerts');
    const x = a.data.find((r) => /Phạm Minh Đức/.test(r.message));
    if (!x || !x.ack_at || !/Đã gọi bệnh nhân/.test(x.ack_note || '')) throw new Error('chưa ghi nhận: ' + JSON.stringify(x));
    await shot('08-sau-xac-nhan');
    return 'ack_at ' + x.ack_at;
  });
  await step('chi tiết kết quả xét nghiệm: giá trị, khoảng tham chiếu, cờ nguy kịch', async () => {
    const a = await ST.api(B, 'GET', '/api/clinical/lab/alerts');
    const al = a.data.find((r) => /Phạm Minh Đức/.test(r.message));
    if (!al) throw new Error('không thấy cảnh báo của Đức');
    await ST.open(B, base, 'bs_result', { id: al.visit_service_id });
    await wait("document.querySelector('[data-role=bs-values]')", 'bảng chỉ số');
    const head = await B.text('[data-role=bs-patient]');
    if (!/Phạm Minh Đức/.test(head) || !/Sinh 1990/.test(head) || !/Mã /.test(head)) throw new Error('nhận diện: ' + head);
    const v = await B.text('[data-role=bs-values]');
    if (!/Glucose/.test(v) || !/Rất thấp/.test(v) || !/3.9–6.4/.test(v)) throw new Error('bảng chỉ số: ' + v);
    await noOverflow('chi tiết kết quả'); await smallButtons('chi tiết kết quả');
    await shot('09-chi-tiet-ket-qua');
    return v.replace(/\s+/g, ' ').slice(0, 120);
  });
  await step('CĐHA: xem ảnh bằng DicomViewer, cử chỉ chạm', async () => {
    const list = await ST.api(B, 'GET', '/api/clinical/orders?status=ordered');
    const img = list.data.find((o) => o.category === 'imaging' && o.full_name === 'Phạm Minh Đức');
    if (!img) throw new Error('không thấy chỉ định CĐHA của Đức: ' + JSON.stringify(list.data.map((o) => o.category)));
    await ST.open(B, base, 'bs_result', { id: img.id });
    await wait("document.querySelector('[data-screen=\"bs_result\"]')?.textContent.includes('Xem ảnh')", 'mục Xem ảnh');
    await shot('10-cdha-chi-tiet');
    await clickIn('[data-screen="bs_result"]', 'Xem ảnh');
    await wait("document.querySelector('[data-role=bs-image] canvas')", 'canvas ảnh', 20000);
    await B.settle(3000);
    const painted = await B.ev(`(() => { const c = document.querySelector('[data-role=bs-image] canvas'); if (!c || !c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 40) if (d[i] > 20 || d[i + 1] > 20 || d[i + 2] > 20) n++; return n; })()`);
    if (!painted) throw new Error('canvas trống (ảnh chưa vẽ)');
    const head = await B.text('[data-screen="bs_image"]');
    if (!/Phạm Minh Đức/.test(head) || !/Sinh 1990/.test(head)) throw new Error('thiếu nhận diện ở màn xem ảnh');
    await noOverflow('xem ảnh');
    await shot('11-xem-anh');
    return 'điểm ảnh ' + painted;
  });
  await step('tái khám của tôi: quá hạn + sắp tới, gọi điện, mở hồ sơ', async () => {
    await ST.open(B, base, 'bs_followups');
    await wait("document.querySelector('[data-role=bs-followup]')", 'thẻ tái khám');
    const t = await B.text('[data-screen="bs_followups"]');
    if (!/quá hạn/i.test(t) || !/sắp tới/i.test(t) || !/Nguyễn Thị Hoa/.test(t)) throw new Error(t.slice(0, 300));
    if (!(await B.exists('a[href^="tel:0912345678"]'))) throw new Error('thiếu liên kết gọi điện');
    await noOverflow('tái khám'); await smallButtons('tái khám');
    await shot('12-tai-kham');
    return t.slice(0, 80).replace(/\s+/g, ' ');
  });
  await step('kỹ thuật viên mở màn hình bác sĩ: không có quyền', async () => {
    await ST.login(B, base, login, 'ktv_kv1');
    await B.goto(base + '/m/#bs_results');
    await ST.reload(B);
    await wait("document.querySelector('[data-screen=\"bs_results\"] .pa-empty')", 'màn hình chặn quyền');
    const t = await B.text('[data-screen="bs_results"]');
    if (!/Không có quyền/.test(t)) throw new Error(t.slice(0, 200));
    return 'ok';
  });
  void ids;
};
