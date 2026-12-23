// Kịch bản nhóm D (giao thuốc + bán buôn đối tác): dựng kho bán buôn + đơn đối tác bằng API, rồi đi hết đường giao bằng giao diện:
// đối tác đặt hàng -> quản lý duyệt -> dược sĩ kho đóng gói (tạo đơn giao) -> điều phối gán cho giaohang_kv1 -> người giao nhận hàng
// -> giao (ảnh gói hàng nhỏ, chữ ký, mã nhận hàng) -> dược sĩ xem ảnh xác nhận (có ghi nhật ký) -> đối tác xem đơn, công nợ. Xem ảnh ở 390 px.
//   node scripts/ui-check.js --build --pages dl_dispatch,dl_ship,dl_partner,dl_proofs,dl_config,ph_b2b,ph_ptl_shop,ph_ptl_orders,ph_ptl_debt --users none --flow scripts/ui-flows/d.js --out "$env:KIROCREW_SCRATCH\react-d\flow"
module.exports = async ({ B, base, step, shot, login }) => {
  const H = "{ 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' }";
  const F = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: ${H}, body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} })
    .then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const must = async (p, what) => { const r = await p; if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
  const clickText = async (root, text) => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(root + ' button, ' + root + ' a')})].find((x) => x.textContent.trim().includes(${JSON.stringify(text)}) && !x.disabled);
      if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy nút "${text}" trong ${root}`);
    await B.settle(8000);
  };
  const open = async (key) => { await B.goto(`${base}/quan-ly#${key}`); await B.cdp('Page.reload'); await B.settle(8000); return B.waitFor(`document.querySelector('[data-page="${key}"]')`); };
  const toast = () => B.waitFor("(document.querySelector('#toast')||{}).textContent");
  const mobile = (on) => B.viewport(on ? { w: 390, h: 844, mobile: true } : { w: 1366, h: 860, mobile: false });
  const st = {};

  await step('dựng dữ liệu bằng API: chi nhánh kho, dược sĩ kho, kho bán buôn, tồn, hồ sơ đối tác mua', async () => {
    await login('admin_kv1');
    const br = await must(F('POST', '/api/adm/branches', { code: 'KHOD', name: 'Kho bán buôn D' }), 'tạo chi nhánh');
    st.kho = br.id;
    await must(F('POST', '/api/users', { username: 'ds_kho_d', full_name: 'DS. Kho bán buôn', password: 'Tmp@123456789', roles: ['pharmacist'], branch_id: st.kho, practice_license_no: 'CCHN-KHOD' }), 'tạo dược sĩ kho');
    // tài khoản mới phải đổi mật khẩu lần đầu: đổi sang mật khẩu mẫu để các bước sau đăng nhập được
    const lg = await must(F('POST', '/api/auth/login?clinic=PK001', { username: 'ds_kho_d', password: 'Tmp@123456789' }), 'đăng nhập lần đầu');
    await must(F('POST', '/api/auth/password', { old_password: 'Tmp@123456789', new_password: 'Demo@12345' }), 'đổi mật khẩu');
    await login('quanly_kv1');
    const far = new Date(Date.now() + 800 * 864e5).toISOString().slice(0, 10);
    const drugs = await must(F('GET', '/api/ph/drugs'), 'danh mục thuốc');
    const drug = drugs.find((d) => d.control_class === 'normal' && d.active) || drugs[0];
    st.drug = drug.id;
    await must(F('PUT', '/api/ph/drugs/' + drug.id, { registration_no: drug.registration_no || 'VD-FLOW-1', sale_price: 1000 }), 'giá thuốc');
    await must(F('POST', '/api/ph/warehouses', { branch_id: st.kho, address: '1 Kho Bán Buôn', license_no: 'GCN-BB-1', license_scope: 'wholesale', license_expiry: far, gdp_no: 'GDP-1', gdp_expiry: far, responsible_name: 'DS Phụ trách', responsible_license: 'CCHN-PT' }), 'kho bán buôn');
    await must(F('PUT', '/api/ph/b2b/config', { enabled: true }), 'bật cổng bán buôn');
    const sup = await must(F('POST', '/api/ph/suppliers', { name: 'NCC Flow D', tax_code: 'MST-FLOW-D', payment_days: 30 }), 'nhà cung cấp');
    await must(F('POST', '/api/ph/receipts', { supplier_id: sup.id, invoice_no: 'HD-FLOW', branch_id: st.kho, items: [{ drug_id: drug.id, batch_no: 'L-FLOW', expiry_date: far, qty: 500, unit_cost: 500 }] }), 'nhập kho bán buôn');
    const ps = await must(F('GET', '/api/ph/partners'), 'đối tác');
    const buyer = ps.find((p) => p.code === 'DT-NTMA');
    await must(F('PUT', '/api/ph/partners/' + buyer.id, { types: ['buyer'], facility_type: 'retail_pharmacy', license_no: 'GCN-NT-1', license_expiry: far, license_address: '12 Lê Lợi, Quận 1', license_copy_ref: 'scan-gcn-nt1.pdf', phone: '0912345678', contact: 'Nhà thuốc Minh An', credit_limit: 50000000, payment_days: 30 }), 'hồ sơ đối tác mua');
    return `kho #${st.kho}, thuốc #${drug.id} (${drug.name})`;
  });

  await step('đối tác mua: xem cổng, thêm thuốc vào giỏ, đặt hàng (ghi nợ)', async () => {
    await login('doitac_nhathuoc');
    if (!(await open('ph_ptl_shop'))) return false;
    if (!(await B.waitFor("document.querySelector('[data-page=\"ph_ptl_shop\"] input[type=number]')"))) return 'không có thuốc trong danh mục';
    await B.type('[data-page="ph_ptl_shop"] input[type=number]', '20');
    await clickText('[data-page="ph_ptl_shop"]', 'Thêm vào giỏ');
    const inCart = await B.waitFor("[...document.querySelectorAll('[data-page=\"ph_ptl_shop\"] .card')].some(c => /Giỏ hàng/.test(c.textContent) && /Tổng/.test(c.textContent))");
    if (!inCart) return 'giỏ không có dòng';
    await shot('ptl-shop-gio-hang');
    await clickText('[data-page="ph_ptl_shop"]', 'Đặt hàng');
    const t = await toast();
    return /Đã gửi đơn/.test(t || '') ? t : 'toast: ' + t;
  });

  await step('quản lý duyệt đơn đối tác trên ph_b2b', async () => {
    await login('quanly_kv1');
    if (!(await open('ph_b2b'))) return false;
    await B.waitFor("[...document.querySelectorAll('[data-page=\"ph_b2b\"] button')].some(b => b.textContent.includes('Duyệt'))");
    await clickText('[data-page="ph_b2b"]', 'Duyệt');
    const ok = await B.waitFor("/Đã duyệt/.test(document.querySelector('[data-page=\"ph_b2b\"] tbody').textContent)");
    await shot('b2b-da-duyet');
    return !!ok;
  });

  await step('dược sĩ kho đóng gói theo lô: sinh đơn giao', async () => {
    await login('ds_kho_d');
    if (!(await open('ph_b2b'))) return false;
    await B.waitFor("[...document.querySelectorAll('[data-page=\"ph_b2b\"] button')].some(b => b.textContent.includes('Đóng gói'))");
    await clickText('[data-page="ph_b2b"]', 'Đóng gói');
    const t = await toast();
    st.seal = (/niêm phong (\w+)/.exec(t || '') || [])[1];
    if (!st.seal) throw new Error('toast: ' + t);
    return t;
  });

  await step('điều phối (dược sĩ KV1): gán đơn giao cho giaohang_kv1', async () => {
    await login('duocsi_kv1');
    if (!(await open('dl_dispatch'))) return false;
    await B.waitFor("document.querySelector('[data-page=\"dl_dispatch\"] tbody tr')");
    await B.click('[data-page="dl_dispatch"] tbody tr');
    if (!(await B.waitFor("document.querySelector('[data-page=\"dl_dispatch\"] .form-grid select')"))) return 'không có ô chọn người giao';
    const sh = (await must(F('GET', `/api/delivery/shippers?branch_id=${st.kho}`), 'người giao')).find((x) => /giao/i.test(x.full_name));
    if (!sh) return 'không có người giao';
    await B.select('[data-page="dl_dispatch"] .form-grid select', sh.id);
    await shot('dispatch-chon-nguoi-giao');
    await clickText('[data-page="dl_dispatch"]', 'Gán giao');
    const t = await toast();
    return /Đã gán/.test(t || '') ? t : 'toast: ' + t;
  });

  await step('người giao (390 px): xem danh sách, nhận hàng', async () => {
    await login('giaohang_kv1');
    await mobile(true);
    if (!(await open('dl_ship'))) return false;
    await B.waitFor("document.querySelector('[data-page=\"dl_ship\"] [role=button]')");
    await shot('ship-danh-sach-390');
    await B.click('[data-page="dl_ship"] [role=button]');
    if (!(await B.waitFor("document.querySelector('[data-detail]')"))) return false;
    if (await B.exists('[data-page="dl_ship"] input[name=seal]')) await B.type('[data-page="dl_ship"] input[name=seal]', st.seal);
    await clickText('[data-page="dl_ship"]', 'Đã nhận hàng');
    const ok = await B.waitFor("document.querySelector('[data-page=\"dl_ship\"] input[name=otp]')");
    await shot('ship-chi-tiet-390');
    return !!ok;
  });

  await step('lấy mã nhận hàng từ hộp thư thử (mock-outbox)', async () => {
    await login('admin_kv1');
    const out = await must(F('GET', '/api/delivery/mock-outbox'), 'mock-outbox');
    const m = out.map((x) => /(\d{6})/.exec(x.text || '')).find(Boolean);
    if (!m) return false;
    st.otp = m[1];
    return 'đã có mã';
  });

  await step('người giao (390 px): giao thành công với ảnh gói hàng, chữ ký, mã nhận hàng', async () => {
    await login('giaohang_kv1');
    await mobile(true);
    if (!(await open('dl_ship'))) return false;
    await B.waitFor("document.querySelector('[data-page=\"dl_ship\"] [role=button]')");
    await B.click('[data-page="dl_ship"] [role=button]');
    if (!(await B.waitFor("document.querySelector('[data-page=\"dl_ship\"] input[name=otp]')"))) throw new Error('không thấy form giao');
    await B.type('[data-page="dl_ship"] input[name=otp]', st.otp);
    // ảnh nhỏ: dựng bằng canvas, đưa vào ô chọn tệp như người dùng chọn ảnh
    const put = await B.ev(`(async () => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 48; const x = c.getContext('2d'); x.fillStyle = '#6a9'; x.fillRect(0, 0, 64, 48); x.fillStyle = '#fff'; x.fillRect(10, 10, 20, 20);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
      const inp = document.querySelector('[data-page="dl_ship"] input[type=file]'); if (!inp) return false;
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'kien-hang.jpg', { type: 'image/jpeg' })); inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true })); return true;
    })()`);
    if (!put) throw new Error('không có ô chọn ảnh');
    if (!(await B.waitFor("document.querySelector('[data-page=\"dl_ship\"] img[alt=\"Ảnh gói hàng đã chọn\"]')"))) throw new Error('ảnh không hiện xem trước');
    // ký tên: kéo chuột trên canvas
    const box = await B.ev(`(() => { const c = document.querySelector('[data-page="dl_ship"] canvas'); c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    const mv = (type, x, y) => B.cdp('Input.dispatchMouseEvent', { type, x: box.x + x, y: box.y + y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mv('mousePressed', 20, 40); await mv('mouseMoved', 80, 90); await mv('mouseMoved', 150, 50); await mv('mouseReleased', 150, 50);
    await B.click('[data-page="dl_ship"] input[name=ack]');
    await shot('ship-form-giao-390');
    await clickText('[data-page="dl_ship"]', 'Xác nhận đã giao');
    const ok = await B.waitFor("/Đã giao/.test((document.querySelector('[data-detail]')||{}).textContent || '')");
    await shot('ship-da-giao-390');
    if (!ok) throw new Error('toast: ' + (await toast()));
    return 'đã giao';
  });

  await step('người giao (390 px): mở tab Thu hộ', async () => {
    await clickText('[data-page="dl_ship"]', 'Danh sách đơn');
    await B.waitFor("document.querySelector('[data-page=\"dl_ship\"] [role=tablist]')");
    await clickText('[data-page="dl_ship"]', 'Thu hộ');
    const ok = await B.waitFor("/Chưa nộp/.test(document.querySelector('[data-page=\"dl_ship\"]').textContent)");
    await shot('ship-thu-ho-390');
    await mobile(false);
    return !!ok;
  });

  await step('dược sĩ xem ảnh xác nhận trên dl_proofs (ghi nhật ký máy chủ)', async () => {
    await login('duocsi_kv1');
    if (!(await open('dl_proofs'))) return false;
    await B.waitFor("[...document.querySelectorAll('[data-page=\"dl_proofs\"] button')].some(b => b.textContent.includes('Xem ảnh'))");
    await clickText('[data-page="dl_proofs"]', 'Xem ảnh');
    const img = await B.waitFor("document.querySelector('dialog[open] img[alt=\"Ảnh xác nhận\"]')");
    await shot('proofs-xem-anh');
    const audit = await must(F('GET', '/api/audit?entity=delivery_proof'), 'nhật ký').catch(() => null);
    await B.ev("document.querySelector('dialog[open] .modal-foot button')?.click()");
    return img ? (audit ? 'ảnh hiện' : 'ảnh hiện (không đọc được nhật ký bằng tài khoản này)') : false;
  });

  await step('điều phối: đơn đã giao hiện trong dl_dispatch, xem báo cáo', async () => {
    if (!(await open('dl_dispatch'))) return false;
    await B.waitFor("document.querySelector('[data-page=\"dl_dispatch\"] tbody tr')");
    await clickText('[data-page="dl_dispatch"]', 'Báo cáo');
    const ok = await B.waitFor("/Tỷ lệ giao thành công/.test(document.querySelector('[data-page=\"dl_dispatch\"]').textContent)");
    await shot('dispatch-bao-cao');
    return !!ok;
  });

  await step('quản lý: cấu hình giao (dl_config) lưu được', async () => {
    await login('quanly_kv1');
    if (!(await open('dl_config'))) return false;
    await B.waitFor("document.querySelector('[data-page=\"dl_config\"] input[name=max_attempts]')");
    await clickText('[data-page="dl_config"]', 'Lưu cấu hình');
    const t = await toast();
    return /Đã lưu/.test(t || '') ? t : 'toast: ' + t;
  });

  await step('đối tác mua: xem đơn đã giao và công nợ', async () => {
    await login('doitac_nhathuoc');
    if (!(await open('ph_ptl_orders'))) return false;
    const ok = await B.waitFor("/Đã giao/.test(document.querySelector('[data-page=\"ph_ptl_orders\"]').textContent)");
    await shot('ptl-don-hang');
    if (!(await open('ph_ptl_debt'))) return false;
    await B.waitFor("document.querySelector('[data-page=\"ph_ptl_debt\"] .stat')");
    await shot('ptl-cong-no');
    return ok ? 'đơn đã giao' : false;
  });
};
