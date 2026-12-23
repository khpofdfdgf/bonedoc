// Kịch bản nhóm P1: danh mục thuốc, nhà cung cấp, kho (nhập lô, chuyển kho, kiểm kê), báo cáo, tải tệp.
//   node scripts/ui-check.js --build --pages ph_stock,ph_suppliers,ph_drugs,ph_returns_in,ph_reports --users none --flow scripts/ui-flows/p1.js --out "$env:KIROCREW_SCRATCH\react-p1\flow"
module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const open = async (key) => { await B.goto(`${base}/quan-ly#${key}`); return B.waitFor(`document.querySelector('[data-page="${key}"]')`); };
  const has = (text, scope = '[data-page]') => B.waitFor(`(document.querySelector(${JSON.stringify(scope)}) || {}).innerText && document.querySelector(${JSON.stringify(scope)}).innerText.includes(${JSON.stringify(text)})`);
  const clickText = async (text, scope = '[data-page]') => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button, ' + scope + ' a')})].find((x) => x.textContent.trim().includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + text);
    await B.settle(8000);
  };
  // Gán giá trị cho ô điều khiển của React (input/textarea/select) rồi phát sự kiện
  const setVal = async (sel, v) => {
    const ok = await B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false;
      const set = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; set.call(el, ${JSON.stringify(String(v))});
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
    if (!ok) throw new Error('Không thấy ô: ' + sel);
    await sleep(60);
  };
  const api = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }${body ? ', body: JSON.stringify(' + JSON.stringify(body) + ')' : ''} }).then(r => r.json())`);
  const tab = (name) => clickText(name, '[data-page] .tabs');
  const stamp = String(Date.now()).slice(-6);
  const drugName = 'Thuốc thử P1 ' + stamp, supName = 'NCC thử P1 ' + stamp;

  // Chi nhánh thứ hai cùng khu vực để thử chuyển kho (quản trị khu vực tạo)
  const brName = 'CN thử P1 ' + stamp;
  await login('admin_kv1');
  const br = await api('POST', '/api/adm/branches', { code: 'P1' + stamp, name: brName });
  if (!br || !br.id) throw new Error('không tạo được chi nhánh thử: ' + JSON.stringify(br));

  await login('quanly_kv1');

  await step('danh mục thuốc: thêm thuốc mới', async () => {
    if (!(await open('ph_drugs'))) return false;
    await clickText('Thêm thuốc / vật tư');
    await B.waitFor(`document.querySelector('form.card input[name="name"]')`);
    await setVal('form.card input[name="name"]', drugName);
    await setVal('form.card input[name="active_ingredient"]', 'paracetamol');
    await setVal('form.card input[name="unit"]', 'viên');
    await setVal('form.card input[name="sale_price"]', '1500');
    await shot('drugs-new');
    await B.click('form.card button[type="submit"]');
    const ok = await has(drugName);
    await shot('drugs-list');
    return !!ok;
  });
  await step('danh mục thuốc: tìm theo tên + nhóm kiểm soát', async () => {
    await setVal('[data-page] input[aria-label="Tìm thuốc"]', drugName);
    await clickText('Tìm', '[data-page] .toolbar');
    await sleep(500);
    const n = await B.ev(`document.querySelectorAll('[data-page] tbody tr').length`);
    return n === 1 ? '1 dòng' : false;
  });
  await step('danh mục thuốc: đổi giá bán + lưu đơn vị quy đổi', async () => {
    await B.click('[data-page] button[title="Giá, đơn vị, thông tin"]');
    await B.waitFor(`document.querySelector('[data-page] input[name="factor"]')`);
    await setVal('[data-page] input[name="price"]', '1800');
    await clickText('Lưu giá');
    const ok1 = await B.waitFor(`document.body.innerText.includes('Đã đổi giá') || document.body.innerText.includes('lên lịch')`);
    await setVal('[data-page] input[name="unit"]', 'hộp');
    await setVal('[data-page] input[name="factor"]', '10');
    await clickText('Lưu đơn vị');
    const ok2 = await B.waitFor(`document.body.innerText.includes('Đã lưu đơn vị')`);
    await shot('drugs-detail');
    return !!(ok1 && ok2);
  });
  await step('danh mục thuốc: nhập CSV (tải tệp) + tải tệp mẫu', async () => {
    await B.goto(`${base}/quan-ly#ph_drugs`);
    await B.waitFor(`document.querySelector('[data-page="ph_drugs"] table')`);
    await clickText('Nhập từ CSV');
    await clickText('Tải tệp mẫu');
    await setVal('[data-page] textarea[aria-label="Nội dung CSV"]', `name,active_ingredient,unit,sale_price\nCSV thử P1 ${stamp},amoxicillin,viên,2000\n,,,`);
    await clickText('Nhập', '[data-page] .card');
    const ok = await has('Đã tạo 1/');
    await shot('drugs-import');
    return !!ok;
  });

  await step('nhà cung cấp: thêm nhà cung cấp', async () => {
    if (!(await open('ph_suppliers'))) return false;
    await setVal('[data-page] form.card input[name="name"]', supName);
    await setVal('[data-page] form.card input[name="tax_code"]', '0312345678');
    await setVal('[data-page] form.card input[name="license_no"]', 'GDP-' + stamp);
    await setVal('[data-page] form.card input[name="license_expiry"]', '2030-12-31');
    await B.click('[data-page] form.card button[type="submit"]');
    const ok = await has(supName);
    await shot('suppliers');
    return !!ok;
  });
  await step('nhà cung cấp: bảng giá + đơn đặt hàng + công nợ', async () => {
    await tab('Bảng giá NCC');
    if (!(await has('Giá thỏa thuận mới'))) return false;
    await tab('Đơn đặt hàng');
    if (!(await has('Lập đơn đặt hàng'))) return false;
    await tab('Trả hàng NCC');
    if (!(await has('Lập phiếu trả hàng'))) return false;
    await tab('Công nợ');
    const ok = await has('Tổng nợ');
    await shot('suppliers-debt');
    return !!ok;
  });

  const drugs = await api('GET', '/api/ph/drugs?search=' + encodeURIComponent(drugName));
  const drug = Array.isArray(drugs) ? drugs[0] : null;
  const sups = await api('GET', '/api/ph/suppliers');
  const sup = (sups || []).find((s) => s.name === supName);

  await step('kho: nhập lô mới (số lô, hạn dùng, đơn vị quy đổi)', async () => {
    if (!drug || !sup) throw new Error('thiếu dữ liệu từ bước trước');
    if (!(await open('ph_stock'))) return false;
    await tab('Nhập kho');
    await B.waitFor(`document.querySelector('[data-page] select[aria-label="Thuốc"]')`);
    await setVal('[data-page] select[name="supplier_id"]', sup.id);
    await setVal('[data-page] input[name="invoice_no"]', 'HD' + stamp);
    await setVal('[data-page] select[aria-label="Thuốc"]', drug.id);
    await B.waitFor(`document.querySelector('[data-page] select[aria-label="Đơn vị"] option')`);
    await setVal('[data-page] input[aria-label="Số lô"]', 'LO' + stamp);
    await setVal('[data-page] input[aria-label="Hạn dùng"]', '2030-06-30');
    await setVal('[data-page] input[aria-label="Số lượng"]', '100');
    await setVal('[data-page] input[aria-label="Đơn giá"]', '900');
    await shot('stock-receipt');
    await clickText('Nhập kho', '[data-page] form');
    const ok = await has('HD' + stamp);
    return !!ok;
  });
  await step('kho: tồn theo lô thấy lô vừa nhập + lọc', async () => {
    await tab('Tồn theo lô');
    if (!(await has('LO' + stamp))) return false;
    await setVal('[data-page] input[placeholder^="Lọc"]', 'LO' + stamp);
    await sleep(200);
    const n = await B.ev(`document.querySelectorAll('[data-page] tbody tr').length`);
    await shot('stock-batches');
    return n >= 1;
  });
  await step('kho: cảnh báo + tải CSV tồn', async () => {
    await tab('Cảnh báo');
    if (!(await has('Tồn thấp'))) return false;
    await tab('Tồn theo lô');
    await clickText('Xuất CSV');
    await sleep(500);
    return true;
  });
  await step('kho: chuyển kho (nếu có chi nhánh nhận)', async () => {
    await tab('Chuyển kho');
    if (!(await has('Lập phiếu chuyển kho'))) return false;
    await setVal('[data-page] select[name="to_branch_id"]', br.id);
    await setVal('[data-page] select[name="batch_id"]', (await api('GET', '/api/ph/stock')).batches.find((b) => b.batch_no === 'LO' + stamp).id);
    await setVal('[data-page] input[name="qty"]', '5');
    await clickText('Chuyển', '[data-page] form');
    const ok = await has('Đang vận chuyển');
    await shot('stock-transfer');
    return !!ok;
  });
  // Người duyệt kiểm kê phải khác người lập: dược sĩ lập đợt, quản lý duyệt
  await login('duocsi_kv1');
  await step('kho (dược sĩ): tạo đợt kiểm kê', async () => {
    if (!(await open('ph_stock'))) return false;
    await tab('Kiểm kê');
    await clickText('Tạo đợt kiểm kê');
    return !!(await B.waitFor(`document.querySelector('[data-page] tbody button')`));
  });
  await login('quanly_kv1');
  await step('kho (quản lý): mở đợt, nhập số đếm, lưu, duyệt', async () => {
    if (!(await open('ph_stock'))) return false;
    await tab('Kiểm kê');
    await B.waitFor(`document.querySelector('[data-page] tbody button')`);
    await clickText('Mở', '[data-page] tbody');
    await B.waitFor(`document.querySelector('[data-page] input[aria-label^="Thực tế"]')`);
    const first = await B.ev(`document.querySelector('[data-page] input[aria-label^="Thực tế"]').getAttribute('aria-label')`);
    await setVal(`[data-page] input[aria-label="${first}"]`, '1');
    await setVal(`[data-page] input[aria-label="${first.replace('Thực tế', 'Giải trình')}"]`, 'Kiểm thử P1');
    await clickText('Lưu số đếm');
    const ok1 = await B.waitFor(`document.body.innerText.includes('Đã lưu')`);
    await shot('stock-stocktake');
    await clickText('Duyệt và điều chỉnh');
    const ok2 = await B.waitFor(`document.body.innerText.includes('Đã điều chỉnh')`);
    return !!(ok1 && ok2);
  });
  await step('kho: duyệt điều chỉnh, hủy thuốc, sổ KSĐB', async () => {
    await tab('Duyệt điều chỉnh');
    if (!(await has('Lập yêu cầu điều chỉnh tồn'))) return false;
    await tab('Hủy thuốc');
    if (!(await has('Lập phiếu hủy'))) return false;
    await tab('Sổ thuốc KSĐB');
    return !!(await has('Chỉ ghi thêm, không sửa hoặc xóa'));
  });
  await step('kho: báo cáo nhập-xuất-tồn + thẻ kho + tải CSV', async () => {
    await tab('Báo cáo & thẻ kho');
    if (!(await has('Nhập - xuất - tồn'))) return false;
    await clickText('Xuất Excel (CSV)');
    await setVal('[data-page] select[aria-label="Chọn thuốc"]', drug.id);
    const ok = await has('Biến động');
    await shot('stock-report');
    return !!ok;
  });
  await step('hàng hoàn: trang mở được, có ghi chú', async () => {
    if (!(await open('ph_returns_in'))) return false;
    return !!(await has('Hàng chỉ nhập lại đúng lô gốc'));
  });
  await step('báo cáo dược (quản lý): gộp, giá trị tồn, bán chạy, nhật ký', async () => {
    // Tab Đối tác không thử ở đây: GET /api/ph/reports/partners trả 500 (lỗi máy chủ có sẵn, xem docs/react/p1.md)
    if (!(await open('ph_reports'))) return false;
    if (!(await has('Tổng'))) return false;
    await clickText('Xuất Excel (CSV)');
    await shot('reports-gop');
    for (const [t, m] of [['Giá trị tồn', 'Tổng giá trị tồn'], ['Bán chạy & tồn chậm', 'Bán chạy'], ['Nhật ký thao tác', 'Nhật ký chỉ thêm']]) {
      await tab(t);
      if (!(await has(m))) return 'thiếu: ' + m;
    }
    return true;
  });

  // ---------- Dược sĩ khu vực 1: trang báo cáo không còn lỗi 403 ----------
  await login('duocsi_kv1');
  await step('dược sĩ: báo cáo dược không gọi API cấm (không 403, không lỗi đỏ)', async () => {
    B.clearIssues();
    if (!(await open('ph_reports'))) return false;
    if (!(await has('Tổng giá trị tồn'))) return false;
    await sleep(500);
    const bad = B.issues().api.filter((a) => a.status === 403);
    const note = await has('dành cho quản lý và kế toán');
    await shot('reports-pharmacist');
    return !bad.length && note ? 'không có 403, có ghi chú' : false;
  });
  await step('dược sĩ: kho thuốc đủ tab, danh mục thuốc có nút thêm', async () => {
    if (!(await open('ph_stock'))) return false;
    if (!(await has('Sổ thuốc KSĐB', '[data-page] .tabs'))) return false;
    if (!(await open('ph_drugs'))) return false;
    return !!(await has('Thêm thuốc / vật tư'));
  });
  await B.viewport({ w: 390, h: 844, mobile: true });
  await step('điện thoại 390 px: kho thuốc không vỡ bố cục', async () => {
    if (!(await open('ph_stock'))) return false;
    await sleep(500);
    await shot('mobile-stock');
    return (await B.ev(`document.documentElement.scrollWidth <= window.innerWidth + 2`)) ? true : 'trang tràn ngang';
  });
  await B.viewport({ w: 1366, h: 860, mobile: false });

  // ---------- Kế toán: chỉ xem ----------
  await login('ketoan_kv1');
  await step('kế toán: kho chỉ có tab xem; nhà cung cấp có công nợ', async () => {
    if (!(await open('ph_stock'))) return false;
    const hasNo = await B.ev(`![...document.querySelectorAll('[data-page] .tabs button')].some((b) => b.textContent.includes('Nhập kho'))`);
    if (!hasNo) return false;
    if (!(await open('ph_suppliers'))) return false;
    return !!(await has('Công nợ', '[data-page] .tabs'));
  });
};
