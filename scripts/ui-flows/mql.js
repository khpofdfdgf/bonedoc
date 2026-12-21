// Kịch bản app Quản lý trên điện thoại (/m, 390 px): Hôm nay -> Chờ duyệt (nghỉ phép + điều chỉnh kho) -> duyệt một, từ chối một có lý do -> Cảnh báo -> cần có mạng.
//   $env:WEB_STAFF_SCREENS='me,ql_today,ql_approvals,ql_alerts,ql_approval'
//   node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mql-seed.js --flow scripts/ui-flows/mql.js --out "$env:KIROCREW_SCRATCH\w4-QL\flow"
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login }) => {
  await ST.mobile(B);
  const sheet = '.pa-sheet';
  const listHas = async (...texts) => { const t = await B.text('[data-role="ql-approvals"]'); for (const x of texts) if (!t.includes(x)) throw new Error(`thiếu "${x}": ${t.slice(0, 300)}`); return t; };

  await step('quản lý mở app Quản lý: màn hình Hôm nay có số liệu, việc chờ duyệt, cảnh báo', async () => {
    await ST.login(B, base, login, 'quanly_kv1');
    const bar = await B.text('.st-appbar');
    if (!/Quản lý/.test(bar)) throw new Error('thanh app: ' + bar);
    for (const k of ['ql_today', 'ql_approvals', 'ql_alerts']) if (!(await B.exists(`.pa-tabs a[href="#${k}"]`))) throw new Error('thiếu tab ' + k);
    await ST.open(B, base, 'ql_today');
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-today\"] .ql-n')", 10000))) throw new Error('không thấy số liệu');
    const t = await B.text('[data-screen="ql_today"]');
    if (!/Lượt khám/.test(t) || !/Đang chờ khám/.test(t)) throw new Error('nội dung: ' + t.slice(0, 300));
    const waiting = Number((await B.text('[data-role="ql-waiting"]')).replace(/\D/g, ''));
    if (waiting < 2) throw new Error('chờ khám phải ≥ 2: ' + waiting);
    if (!/Việc chờ duyệt/.test(t) || !/Cảnh báo/.test(t)) throw new Error('thiếu mục cần xử lý');
    await B.waitFor("[...document.querySelectorAll('[data-screen=\"ql_today\"] .pa-item-r .pa-badge')].some((b) => Number(b.textContent) >= 3)", 8000);
    await shot('hom-nay');
    return `chờ khám ${waiting}`;
  });

  await step('Chờ duyệt: thấy đơn nghỉ phép, yêu cầu điều chỉnh kho và đề nghị thu chi', async () => {
    await ST.open(B, base, 'ql_approvals');
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-approvals\"]')", 10000))) throw new Error('không thấy danh sách');
    await listHas('Nghỉ phép', 'Điều chỉnh tồn kho thuốc', 'Phê duyệt thu chi');
    const c = await ST.api(B, 'GET', '/api/m/ql/approvals/count');
    if (c.status !== 200 || c.data.count < 3) throw new Error('đếm: ' + JSON.stringify(c));
    await shot('cho-duyet');
    return 'count ' + c.data.count;
  });

  await step('duyệt đơn nghỉ phép: hỏi lại, gọi route gốc, rời danh sách', async () => {
    await B.click('a[href^="#ql_approval?type=hr_leave"]');
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-approval\"]')", 10000))) throw new Error('không mở chi tiết');
    const t = await B.text('[data-role="ql-approval"]');
    if (!/Nghỉ phép/.test(t) || !/Việc gia đình/.test(t)) throw new Error('chi tiết: ' + t.slice(0, 300));
    await shot('chi-tiet-nghi-phep');
    await ST.clickText(B, 'Duyệt', '.ql-foot');
    if (!(await B.exists(sheet))) throw new Error('chưa hỏi lại trước khi duyệt');
    await shot('hoi-lai-duyet');
    await ST.clickText(B, 'Duyệt', sheet);
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-approvals\"]') && !document.querySelector('a[href^=\"#ql_approval?type=hr_leave\"]')", 12000))) throw new Error('đơn vẫn còn trong danh sách');
    const r = await ST.api(B, 'GET', '/api/hr/leaves?status=approved');
    if (r.status !== 200 || !r.data.some((x) => x.reason === 'Việc gia đình')) throw new Error('đơn chưa được duyệt ở máy chủ: ' + JSON.stringify(r).slice(0, 200));
    return 'đã duyệt';
  });

  await step('từ chối điều chỉnh kho: bắt buộc lý do, rồi từ chối', async () => {
    await B.click('a[href^="#ql_approval?type=ph_adjust"]');
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-approval\"]')", 10000))) throw new Error('không mở chi tiết');
    const t = await B.text('[data-role="ql-approval"]');
    if (!/Hỏng vỡ/.test(t)) throw new Error('chi tiết: ' + t.slice(0, 300));
    await shot('chi-tiet-dieu-chinh-kho');
    await ST.clickText(B, 'Từ chối', '.ql-foot');
    if (!(await B.waitFor("document.querySelector('.pa-sheet textarea')", 5000))) throw new Error('không hiện ô lý do');
    await ST.clickText(B, 'Từ chối', sheet);   // để trống: phải báo lỗi, chưa gửi
    const e = await B.text(sheet);
    if (!/Cần nhập lý do/.test(e)) throw new Error('không báo thiếu lý do: ' + e.slice(0, 200));
    await shot('thieu-ly-do');
    await ST.setValue(B, '.pa-sheet textarea', 'Chưa có biên bản kiểm đếm');
    await ST.clickText(B, 'Từ chối', sheet);
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-approvals\"]') && !document.querySelector('a[href^=\"#ql_approval?type=ph_adjust\"]')", 12000))) throw new Error('yêu cầu vẫn còn trong danh sách');
    const r = await ST.api(B, 'GET', '/api/ph/adjustments/requests');
    const x = Array.isArray(r.data) && r.data.find((y) => y.code === 'YC-QL-01');
    if (!x || x.status !== 'rejected' || x.decision_note !== 'Chưa có biên bản kiểm đếm') throw new Error('máy chủ: ' + JSON.stringify(x));
    return 'đã từ chối có lý do';
  });

  await step('mất mạng: duyệt/từ chối cần có mạng, việc vẫn còn chờ', async () => {
    await B.click('a[href^="#ql_approval?type=fin_approval"]');
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-approval\"]')", 10000))) throw new Error('không mở chi tiết');
    await B.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await B.settle(500);
      await ST.clickText(B, 'Duyệt', '.ql-foot');
      if (await B.exists(sheet)) throw new Error('mất mạng mà vẫn hỏi duyệt');
      const toast = await B.waitFor("[...document.querySelectorAll('[role=status], [role=alert], .toast, .pa-toast')].map((x) => x.textContent).find((s) => /Cần có mạng/.test(s))", 4000);
      if (!toast) throw new Error('không báo "Cần có mạng"');
      await shot('mat-mang');
    } finally { await B.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
    const c = await ST.api(B, 'GET', '/api/m/ql/approvals/count');
    if (c.data.count !== 1) throw new Error('việc phải còn chờ: ' + JSON.stringify(c.data));
    return 'còn 1 việc chờ';
  });

  await step('Cảnh báo: nguy kịch chưa xác nhận, chứng chỉ, quản lý không thấy cảnh báo quản trị; không lộ tên bệnh nhân', async () => {
    await ST.open(B, base, 'ql_alerts');
    if (!(await B.waitFor("document.querySelector('[data-role=\"ql-alerts\"]')", 10000))) throw new Error('không thấy danh sách cảnh báo');
    const t = await B.text('[data-role="ql-alerts"]');
    if (!/Kết quả nguy kịch chưa ai xác nhận/.test(t)) throw new Error('thiếu cảnh báo nguy kịch: ' + t.slice(0, 300));
    if (!/chứng chỉ sắp hết hạn/.test(t)) throw new Error('thiếu cảnh báo chứng chỉ: ' + t.slice(0, 300));
    if (/Nguyễn Văn Kịch|Kali|BN-QL/.test(t)) throw new Error('lộ thông tin bệnh nhân');
    if (/RPO/.test(t)) throw new Error('quản lý không có vai trò admin nhưng thấy cảnh báo quản trị');
    await shot('canh-bao');
    return 'ok';
  });

  await step('chủ phòng khám: thấy cảnh báo quản trị, không thấy việc cần vai trò quản lý', async () => {
    await ST.login(B, base, login, 'chu_pk');
    await ST.open(B, base, 'ql_alerts');
    await B.waitFor("document.querySelector('[data-role=\"ql-alerts\"]')", 10000);
    const t = await B.text('[data-screen="ql_alerts"]');
    if (!/RPO/.test(t)) throw new Error('chủ phải thấy cảnh báo quản trị: ' + t.slice(0, 300));
    if (/nguy kịch/.test(t)) throw new Error('chủ không phải quản lý: không thấy cảnh báo lâm sàng');
    await shot('chu-canh-bao');
    await ST.open(B, base, 'ql_approvals');
    const a = await B.text('[data-screen="ql_approvals"]');
    if (!/Không có việc chờ duyệt/.test(a)) throw new Error('chủ không có quyền duyệt như bản máy tính: ' + a.slice(0, 200));
    await ST.open(B, base, 'ql_today');
    await B.waitFor("document.querySelector('[data-role=\"ql-today\"] .ql-n')", 10000);
    const d = await B.text('[data-screen="ql_today"]');
    if (!/Doanh thu hôm nay/.test(d)) throw new Error('chủ phải thấy doanh thu: ' + d.slice(0, 300));
    await shot('chu-hom-nay');
    return 'ok';
  });
};
