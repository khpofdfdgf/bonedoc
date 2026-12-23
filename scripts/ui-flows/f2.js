// Kịch bản nhóm F2: sổ cái & thuế, BHYT & bảo hiểm, hóa đơn điện tử, báo cáo tài chính (kế toán khu vực 1).
//   node scripts/ui-check.js --build --pages fin_ledger,fin_claims,fin_invoices,fin_reports --users none --flow scripts/ui-flows/f2.js --out "$env:KIROCREW_SCRATCH\react-f2\flow"
// Dữ liệu tạo bằng API (scripts/ui-flows/f2-data.js): 2 bệnh nhân BHYT khám xong, thu tiền; kế toán dùng giao diện để ghi sổ, lập lô, hóa đơn...
const { makeVisit, payVisit, clients, NOTE } = require('./f2-data');

module.exports = async ({ B, base, step, login, shot, sleep }) => {
  const api = clients(base);
  const js = JSON.stringify;
  const text = (s) => B.text(s);
  // bấm nút/liên kết hiển thị có chứa chữ (trong hộp thoại đang mở thì ưu tiên hộp thoại)
  const clickText = async (t, { last = false } = {}) => {
    const ok = await B.ev(`(() => { const root = document.querySelector('dialog[open]') || document;
      const all = [...root.querySelectorAll('button,a')].filter((x) => x.offsetParent !== null && !x.disabled && x.textContent.replace(/\\s+/g, ' ').trim().includes(${js(t)}));
      const b = ${last} ? all[all.length - 1] : all[0]; if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + t);
    await B.settle(8000);
  };
  const pageText = () => B.ev("document.querySelector('[data-page]')?.innerText || ''");
  const has = (t) => B.waitFor(`(document.querySelector('[data-page]')?.innerText || '').includes(${js(t)})`);
  const toastHas = (re) => B.waitFor(`/${re}/.test((document.querySelector('#toast') || {}).textContent || '')`);
  const openPage = async (key) => { await B.goto(`${base}/quan-ly#${key}`); return B.waitFor(`document.querySelector('[data-page="${key}"]')`); };
  const dlgSubmit = async () => { await B.click('dialog[open] button[type=submit]'); };

  // ---- 0. Dữ liệu: hai lượt khám BHYT đã thu tiền (một chưa xuất hóa đơn)
  let a, b, rcA, rcB;
  await step('tạo dữ liệu bằng API: 2 lượt khám BHYT, thu tiền', async () => {
    a = await makeVisit({ login: api, tag: 'a' }); b = await makeVisit({ login: api, tag: 'b' });
    rcA = await payVisit(a); rcB = await payVisit(b);
    return `phiếu ${rcA.code}, ${rcB.code}`;
  });
  await step('kế toán đăng nhập', async () => { await login('ketoan_kv1'); return !!(await B.waitFor("document.querySelectorAll('#nav button[data-k]').length")); });

  // ---- 1. Sổ cái & thuế
  await step('sổ cái: mở trang, chưa có bút toán, ghi sổ tự động', async () => {
    if (!(await openPage('fin_ledger'))) return false;
    await has('Sổ nhật ký chung');
    await clickText('Ghi sổ tự động');
    return (await toastHas('Đã ghi sổ \\d+ bút toán tự động')) || false;
  });
  await step('bút toán: danh sách có số BT, mở chứng từ gốc', async () => {
    await clickText('Xem');
    if (!(await B.waitFor("[...document.querySelectorAll('[data-page] tbody td b')].some((x) => /^BT/.test(x.textContent))"))) return 'không thấy số bút toán (BT...)';
    await shot('so-cai-but-toan');
    await clickText('Chứng từ');
    const ok = await B.waitFor("document.querySelector('dialog[open] .modal-body')?.innerText.includes('·')");
    await shot('chung-tu-goc');
    await clickText('Đóng');
    return !!ok;
  });
  await step('lập bút toán thủ công (Nợ 111 / Có 112)', async () => {
    await clickText('Lập bút toán thủ công');
    await B.type('form.card input[name=memo]', 'Rút tiền gửi về quỹ (kiểm tra F2)');
    const f = 'form.card tbody tr';
    await B.type(`${f}:nth-child(1) input[aria-label="Tài khoản"]`, '111');
    await B.type(`${f}:nth-child(1) input[aria-label="Nợ"]`, '500000');
    await B.type(`${f}:nth-child(2) input[aria-label="Tài khoản"]`, '112');
    await B.type(`${f}:nth-child(2) input[aria-label="Có"]`, '500000');
    const bal = await B.waitFor("[...document.querySelectorAll('form.card .tag')].some((x) => x.textContent.includes('· cân'))");
    await shot('but-toan-thu-cong');
    await B.click('form.card button[type=submit]');
    return bal && (await toastHas('Đã ghi bút toán')) ? 'cân Nợ = Có, đã ghi' : false;
  });
  await step('đảo bút toán thủ công (cần lý do)', async () => {
    await B.type('input[aria-label="Tìm"]', 'kiểm tra F2');
    await B.press('Enter');
    await B.waitFor("[...document.querySelectorAll('[data-page] tbody td b')].some((x) => x.textContent.includes('kiểm tra F2'))");
    await clickText('Đảo');
    await B.type('#ask-form input', 'Đảo để kiểm tra giao diện');
    await B.click('dialog[open] button[type=submit]');
    return (await toastHas('bút toán đảo')) || false;
  });
  await step('sổ cái tài khoản 111: có số dư, xuất CSV', async () => {
    await clickText('Sổ cái', { last: true });
    await B.type('input[aria-label="Tài khoản"]', '111');
    await clickText('Xem sổ cái');
    const ok = await B.waitFor("document.querySelector('[data-page]')?.innerText.includes('Dư cuối kỳ')");
    await clickText('Xuất CSV');
    await shot('so-cai-111');
    return !!ok;
  });
  await step('công nợ chi tiết (131), bảng cân đối phát sinh', async () => {
    await clickText('Công nợ chi tiết');
    if (!(await has('Số đối tượng'))) return false;
    await clickText('Bảng cân đối');
    const ok = await has('Bảng cân đối số phát sinh');
    await shot('bang-can-doi');
    return !!(ok && (await pageText()).includes('Cân'));
  });
  await step('kỳ kế toán, lãi lỗ & ngân sách', async () => {
    await clickText('Kỳ kế toán');
    if (!(await has('Khóa kỳ: ghi nốt'))) return false;
    await clickText('Lãi lỗ & ngân sách');
    if (!(await has('Kết quả kinh doanh'))) return false;
    await B.select('select[aria-label="So sánh"]', 'yoy');
    await shot('lai-lo');
    return true;
  });
  await step('thuế: thêm hóa đơn đầu vào, thêm thuế suất', async () => {
    await clickText('Thuế', { last: true });
    if (!(await has('Tờ khai GTGT tạm tính'))) return false;
    await B.type('input[name=supplier_name]', 'Công ty Vật tư Y tế Test');
    await B.type('input[name=supplier_tax_code]', '0301234567');
    await B.type('input[name=invoice_no]', '000123');
    await B.type('input[name=net]', '1000000');
    await clickText('Thêm hóa đơn đầu vào');
    const ok1 = await toastHas('Đã thêm hóa đơn đầu vào');
    await B.click('form:has(select[name=service_id]) button[type=submit]');
    const ok2 = await toastHas('Đã thêm thuế suất');
    await shot('thue');
    return ok1 && ok2 ? 'đầu vào + thuế suất' : false;
  });

  // ---- 2. BHYT & bảo hiểm
  let batchCode = '';
  await step('BHYT: lập lô hồ sơ trong tháng', async () => {
    if (!(await openPage('fin_claims'))) return false;
    await has('Lập lô hồ sơ đề nghị thanh toán BHYT');
    await B.click('form:has(input[name=facility_code]) button[type=submit]');
    const ok = await B.waitFor("document.querySelector('[data-page]')?.innerText.includes('Hồ sơ trong lô')");
    batchCode = (await pageText()).match(/LH-BHYT-\d{4}-\d+/)?.[0] || '';
    await shot('bhyt-lo');
    return ok ? 'lô ' + batchCode : false;
  });
  await step('BHYT: kiểm tra cấu trúc XML rồi tải XML1/2/3', async () => {
    await clickText('Kiểm tra cấu trúc XML');
    const ok = await B.waitFor("document.querySelector('[data-page]')?.innerText.includes('Gửi (mô phỏng)')");
    if (!ok) return 'chưa chuyển sang "Đã kiểm tra": ' + (await pageText()).slice(0, 300);
    const id = (await B.ev("fetch('/api/finance/claims/batches', { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.json())"))[0].id;
    const sizes = [];
    for (const f of ['xml1', 'xml2', 'xml3']) {
      const r = await B.ev(`fetch('/api/finance/claims/batches/${id}/xml?file=${f}', { headers: { 'X-Requested-With': 'clinic' } }).then(async (r) => ({ s: r.status, t: await r.text() }))`);
      if (r.s !== 200 || !r.t.includes('<')) return `${f}: ${r.s}`;
      sizes.push(`${f} ${r.t.length}B`);
    }
    await clickText('XML1.xml');
    await clickText('Đối chiếu CSV');
    await shot('bhyt-da-kiem-tra');
    return sizes.join(', ');
  });
  await step('BHYT: gửi (mô phỏng), ghi kết quả giám định có xuất toán', async () => {
    await clickText('Gửi (mô phỏng)');
    if (!(await toastHas('Đã gửi \\(mô phỏng\\)'))) return false;
    await B.waitFor("document.querySelector('[data-page] input[placeholder=\"Lý do xuất toán\"]')");
    await B.type('input[aria-label^="Số tiền duyệt"]', '20000');
    await B.type('input[placeholder="Lý do xuất toán"]', 'Sai mức hưởng');
    await shot('bhyt-giam-dinh');
    await clickText('Ghi kết quả giám định');
    return (await toastHas('Đã ghi kết quả giám định')) || false;
  });
  await step('BHYT: xử lý khoản xuất toán (giữ phải thu BHXH)', async () => {
    await B.select('select[aria-label="Cách xử lý"]', 'receivable');
    await B.type('#ask-form input', 'Chờ BHXH quyết toán');
    await B.click('dialog[open] button[type=submit]');
    return (await toastHas('Đã xử lý khoản xuất toán')) || false;
  });
  await step('khoản phải thu: có khoản BHXH, thu tiền qua tiền gửi', async () => {
    await clickText('Danh sách lô');
    await clickText('Khoản phải thu');
    if (!(await B.waitFor("[...document.querySelectorAll('[data-page] tbody td')].some((x) => x.textContent.includes('BHXH'))"))) return 'không có khoản phải thu BHXH';
    await clickText('Thu tiền');
    await B.type('#ask-form input', '5000');
    await B.click('dialog[open] button[type=submit]');
    const ok = await toastHas('Đã ghi sổ quỹ tiền gửi');
    await shot('phai-thu');
    return ok || false;
  });
  await step('bảo hiểm tư nhân: mở thẻ (tuổi nợ, thanh toán lô)', async () => {
    await clickText('Bảo hiểm tư nhân');
    return (await has('Tuổi nợ theo hãng')) && (await has('Ghi nhận thanh toán theo lô')) || false;
  });

  // ---- 3. Hóa đơn điện tử
  await step('hóa đơn: phiếu chờ xuất, phát hành cho công ty', async () => {
    if (!(await openPage('fin_invoices'))) return false;
    await has('Phiếu thu chờ xuất hóa đơn');
    await clickText('Xuất hóa đơn');
    await B.type('input[name=buyer_org]', 'Công ty TNHH Kiểm Tra F2');
    await B.type('input[name=buyer_tax_code]', '0101234567');
    await shot('hoa-don-moi');
    await B.click('form.card button[type=submit]');
    return (await toastHas('Đã phát hành số')) || false;
  });
  await step('hóa đơn: xem chi tiết, tải XML, điều chỉnh (hộp thoại)', async () => {
    await B.click('button[title="Xem"]');
    if (!(await has('Người bán'))) return false;
    await clickText('Tải XML');
    await shot('hoa-don-chi-tiet');
    await clickText('Điều chỉnh');
    await B.type('dialog[open] input[name=reason]', 'Điều chỉnh giảm theo thỏa thuận');
    await B.type('dialog[open] input[name=minutes]', 'Biên bản thỏa thuận ngày hôm nay');
    await B.type('dialog[open] input[name=amount]', '-1000');
    await shot('hoa-don-dieu-chinh');
    await dlgSubmit();
    return (await toastHas('Xong')) || false;
  });
  await step('hóa đơn: hợp đồng công ty (tạo mới) và bảo hiểm tư nhân', async () => {
    await clickText('Hợp đồng công ty');
    await B.type('input[name=code]', 'HD-F2-' + String(Date.now()).slice(-5));
    await B.type('input[name=company_name]', 'Công ty Khám Sức Khỏe F2');
    await clickText('Tạo hợp đồng');
    if (!(await toastHas('Đã tạo hợp đồng'))) return false;
    await clickText('Chi tiết');
    const ok = await has('Thêm vào danh sách');
    await shot('hop-dong');
    await clickText('Bảo hiểm tư nhân', { last: true });
    return ok && (await has('Hợp đồng bảo hiểm tư nhân của bệnh nhân')) || false;
  });

  // ---- 4. Báo cáo tài chính
  await step('báo cáo: doanh thu theo nhóm, lãi/lỗ, tải CSV', async () => {
    if (!(await openPage('fin_reports'))) return false;
    if (!(await has('Tổng ghi nhận'))) return false;
    await B.select('select[aria-label="Nhóm"]', 'method');
    await shot('bao-cao-doanh-thu');
    await clickText('Xuất CSV');
    await clickText('Lãi/lỗ');
    return (await has('Chi theo khoản mục')) || false;
  });
  await step('báo cáo: công nợ, giảm giá, cảnh báo, COD, xuất BHYT', async () => {
    const seen = [];
    for (const [tab, marker] of [['Công nợ', 'Tổng nợ'], ['Giảm giá', 'Tổng giảm giá'], ['Cảnh báo', 'Ngưỡng'], ['Thu hộ COD', 'Phiếu nộp'], ['Xuất BHYT', 'Hồ sơ hợp lệ']]) {
      await clickText(tab);
      if (!(await has(marker))) return `thẻ ${tab} thiếu "${marker}"`;
      seen.push(tab);
    }
    await shot('bao-cao-xuat-bhyt');
    for (const f of ['xml1', 'xml2', 'xml3']) await clickText(f.toUpperCase() + '.xml');
    return seen.join(', ');
  });
  await step('điện thoại 390px: sổ cái & báo cáo không tràn ngang', async () => {
    await B.viewport({ w: 390, h: 844, mobile: true });
    await openPage('fin_ledger');
    await has('Sổ nhật ký chung');
    const over1 = await B.ev('document.documentElement.scrollWidth - innerWidth');
    await shot('dien-thoai-so-cai');
    await openPage('fin_reports');
    await has('Tổng ghi nhận');
    const over2 = await B.ev('document.documentElement.scrollWidth - innerWidth');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return over1 <= 2 && over2 <= 2 ? 'không tràn' : `tràn ngang ${over1}px / ${over2}px`;
  });
  void NOTE; void sleep; void text;
};
