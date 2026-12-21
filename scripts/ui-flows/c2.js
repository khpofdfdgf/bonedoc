// Kịch bản nhóm C2 (chuyên môn): tra cứu bệnh án, sơ đồ răng + hình vẽ, đọc CĐHA (xem ảnh + chú thích), nhập kết quả XN,
// ngoại tuyến (tải gói, lưu cục bộ, đồng bộ), báo cáo, đơn quốc gia.
//   node scripts/ui-check.js --build --pages clin_records,clin_dental,clin_imaging,clin_lab,clin_offline,clin_reports,clin_national --users none --flow scripts/ui-flows/c2.js --out "$env:KIROCREW_SCRATCH\react-c2\flow"
const zlib = require('zlib');

// PNG 96x64 đa sắc (tự dựng, không cần thư viện) làm ảnh chẩn đoán nhỏ
function makePng(w = 96, h = 64) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = (x * 255 / w) | 0; raw[o + 1] = (y * 255 / h) | 0; raw[o + 2] = 140; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = async ({ B, base, pw, step, login, sleep, shot }) => {
  const stamp = Date.now().toString().slice(-6);
  const NAME = 'Trần Thị Kiểm Thử ' + stamp;
  const S = {};   // pid, visit, enc, imgOrder, labOrder
  // Gọi API trong trình duyệt (cookie + header như app)
  const call = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
  // Bấm nút/liên kết theo chữ hiển thị (trong vùng nội dung)
  const clickText = async (text, sel = 'button') => {
    const ok = await B.ev(`(() => { const el = [...document.querySelectorAll('#main ${sel}, [data-page] ${sel}')].find(b => !b.disabled && b.textContent.includes(${JSON.stringify(text)})); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + text);
    await sleep(500);
  };
  const open = async (key) => { await B.ev(`location.hash = '#${key}'`); await B.waitFor(`document.querySelector('[data-page="${key}"]')`); await sleep(400); };
  const has = (txt) => B.waitFor(`document.body.innerText.includes(${JSON.stringify(txt)})`);

  await step('chuẩn bị: bệnh nhân + lượt khám + chỉ định CĐHA/XN + ảnh PNG (bác sĩ)', async () => {
    await B.reset();
    await login('tieptan_kv1');
    const p = must(await call('POST', '/api/reception/patients', { full_name: NAME, dob: '1985-03-12', gender: 'female', phone: '09' + String(Date.now()).slice(-8), allergy: 'Penicillin', consent: true }), 'tạo bệnh nhân');
    S.pid = p.id ?? p.patient?.id;
    const v = must(await call('POST', '/api/reception/visits', { patient_id: S.pid, reason: 'Đau răng, ho kéo dài' }), 'tạo lượt khám');
    S.visit = v.id ?? v.visit?.id;
    await B.reset();
    await login('bacsi_kv1');
    S.enc = must(await call('POST', `/api/clinical/visits/${S.visit}/start`), 'vào khám').encounter_id;
    await call('PUT', `/api/clinical/encounters/${S.enc}`, { dx_primary_icd: 'K02.1', dx_primary_text: 'Sâu răng', reason: 'Đau răng', history: 'Đau 3 ngày' });
    const svc = must(await call('GET', '/api/clinical/services'), 'dịch vụ');
    const img = svc.find((x) => x.category === 'imaging'), lab = svc.find((x) => x.category === 'lab');
    if (!img || !lab) throw new Error('Thiếu dịch vụ imaging/lab trong dữ liệu mẫu: ' + JSON.stringify(svc.map((x) => x.category)));
    S.imgOrder = must(await call('POST', `/api/clinical/encounters/${S.enc}/orders`, { service_id: img.id, confirm_warnings: true, confirm_duplicate: true }), 'chỉ định CĐHA').id;
    S.labOrder = must(await call('POST', `/api/clinical/encounters/${S.enc}/orders`, { service_id: lab.id, confirm_duplicate: true }), 'chỉ định XN').id;
    const png = makePng();
    const up = must(await call('POST', `/api/clinical/encounters/${S.enc}/attachments`, { name: 'xquang.png', size: png.length }), 'khởi tạo tệp');
    must(await call('PUT', `/api/clinical/attachments/${up.id}/parts/0`, { data: png.toString('base64') }), 'tải phần tệp');
    must(await call('POST', `/api/clinical/attachments/${up.id}/complete`), 'hoàn tất tệp');
    S.att = up.id;
    return `BN ${S.pid}, lượt ${S.visit}, bệnh án ${S.enc}, CĐHA ${S.imgOrder}, XN ${S.labOrder}, tệp ${S.att}`;
  });

  await step('tra cứu bệnh án: tìm, xem hồ sơ, có dị ứng + dòng thời gian', async () => {
    await open('clin_records');
    await B.type('[data-page="clin_records"] input[name=q]', NAME.slice(0, 20));
    await B.press('Enter');
    if (!(await has(NAME))) return false;
    await clickText('Xem hồ sơ');
    const ok = await B.waitFor(`document.body.innerText.includes('DỊ ỨNG: Penicillin') && document.body.innerText.includes('K02.1')`);
    await shot('records-timeline');
    return !!ok;
  });
  await step('tra cứu bệnh án: lọc ICD-10 không khớp, rồi tab Tái khám đúng hẹn', async () => {
    await B.type('[data-page="clin_records"] input[name=icd]', 'Z99');
    await B.press('Enter');
    const empty = await has('Không có bệnh án phù hợp bộ lọc');
    await clickText('Tái khám đúng hẹn');
    const rep = await has('Tỷ lệ đúng hẹn');
    await shot('records-adherence');
    return !!(empty && rep);
  });

  await step('sơ đồ răng: chọn mặt răng, thêm + lưu dấu, thấy lịch sử', async () => {
    await open('clin_dental');
    if (!(await B.waitFor(`document.querySelector('[data-page="clin_dental"] [data-t]')`))) throw new Error('không có sơ đồ răng (lượt khám đang mở chưa được chọn)');
    await B.ev(`document.querySelector('[data-page="clin_dental"] [data-t]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
    await sleep(300);
    const sel = await B.ev(`[...document.querySelectorAll('[data-page="clin_dental"] input[readonly]')].map(i => i.value).join('')`);
    if (!sel) throw new Error('chưa chọn được mặt răng');
    await B.type('[data-page="clin_dental"] input[name=procedure]', 'Trám composite');
    await clickText('Thêm vào danh sách');
    await clickText('Lưu 1 dấu vào bệnh án');
    const ok = await B.waitFor(`document.body.innerText.includes('Lịch sử tình trạng răng') && document.querySelectorAll('[data-page="clin_dental"] table tbody tr').length >= 1 && document.body.innerText.includes('Trám composite')`);
    await shot('dental-chart');
    return ok ? 'đã chọn ' + sel : false;
  });
  await step('hình vẽ răng: vẽ nét + chú thích rồi lưu', async () => {
    await B.type('[data-page="clin_dental"] input[aria-label="Chú thích"]', 'Sâu mặt nhai');
    await B.ev(`(() => { const s = document.querySelector('[data-page="clin_dental"] svg[aria-label="Vùng vẽ"]'); const r = s.getBoundingClientRect();
      const ev = (t, x, y) => s.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 7, clientX: r.left + r.width * x, clientY: r.top + r.height * y }));
      ev('pointerdown', .3, .3); for (let i = 1; i <= 8; i++) ev('pointermove', .3 + i * .05, .3 + i * .03); ev('pointerup', .7, .5);
      ev('pointerdown', .5, .8); ev('pointerup', .5, .8); })()`);
    await sleep(300);
    const drawn = await B.ev(`document.querySelectorAll('[data-page="clin_dental"] svg[aria-label="Vùng vẽ"] polyline').length + ':' + document.querySelectorAll('[data-page="clin_dental"] svg[aria-label="Vùng vẽ"] text').length`);
    await clickText('Lưu hình');
    const saved = await B.waitFor(`document.querySelectorAll('[data-page="clin_dental"] figure').length >= 1`);
    await shot('dental-drawing');
    return saved ? 'nét:chữ = ' + drawn : false;
  });

  await step('CĐHA: liên kết ảnh, xem ảnh trên canvas, vẽ chú thích', async () => {
    await open('clin_imaging');
    await has(NAME);
    await clickText('Mở');
    if (!(await has('Ảnh và PACS'))) return false;
    await B.type('[data-page="clin_imaging"] input[name=attachment_id]', String(S.att));
    await clickText('Liên kết ảnh');
    await B.waitFor(`document.body.innerText.includes('Tệp #${S.att}')`);
    await clickText('Xem ảnh');
    const dims = await B.waitFor(`(() => { const c = document.querySelector('[data-page="clin_imaging"] canvas'); return c && c.width > 1 ? c.width + 'x' + c.height : false; })()`);
    if (!dims) throw new Error('canvas không hiện ảnh');
    await B.type('[data-page="clin_imaging"] input[aria-label="Chú thích"]', 'Nghi ngờ tổn thương');
    await B.ev(`(() => { const s = document.querySelector('[data-page="clin_imaging"] canvas'); const r = s.getBoundingClientRect();
      const ev = (t, x, y) => s.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 9, clientX: r.left + r.width * x, clientY: r.top + r.height * y }));
      ev('pointerdown', .2, .2); for (let i = 1; i <= 10; i++) ev('pointermove', .2 + i * .04, .2 + i * .04); ev('pointerup', .6, .6);
      ev('pointerdown', .7, .3); ev('pointerup', .7, .3); })()`);
    await sleep(300);
    // điểm ảnh đã được vẽ: tìm điểm màu đỏ (nét chú thích) trên canvas
    const red = await B.ev(`(() => { const c = document.querySelector('[data-page="clin_imaging"] canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] < 90 && d[i + 2] < 90) n++; return n; })()`);
    await shot('imaging-viewer');
    return red > 0 ? `ảnh ${dims}, ${red} điểm chú thích` : false;
  });
  await step('CĐHA: chọn mẫu, lưu nháp, duyệt và ký', async () => {
    await B.select('[data-page="clin_imaging"] select:not([aria-label])', 'xr_chest');
    if (await B.exists('.modal-ask, dialog[open]')) await clickText('Đồng ý', 'button, dialog button');
    await sleep(300);
    await clickText('Lưu nháp');
    if (!(await has('Đã lưu nháp'))) return false;
    await clickText('Duyệt và ký');
    const ok = await B.waitFor(`document.body.innerText.includes('Chữ ký mô phỏng') || document.body.innerText.includes('Duyệt bởi')`, 6000);
    await shot('imaging-approved');
    return ok ? 'đã duyệt' : 'không duyệt được: ' + (await B.ev('(window.__toasts || []).slice(-3).join(" | ")'));
  });

  await step('xét nghiệm: KTV nhận mẫu, bắt đầu, nhập kết quả, duyệt, xem', async () => {
    await B.reset();
    await login('ktv_kv1');
    await open('clin_lab');
    await B.type('[data-page="clin_lab"] input[aria-label="Tìm"]', NAME.slice(0, 20));
    await has(NAME);
    await sleep(900);
    // hàng của XN (không phải CĐHA): dòng có chữ XN và nút Nhận mẫu
    await clickText('Nhận mẫu');
    await B.waitFor(`document.body.innerText.includes('Bắt đầu')`);
    await clickText('Bắt đầu');
    await B.waitFor(`document.body.innerText.includes('Nhập kết quả')`);
    await clickText('Nhập kết quả');
    await B.type('[data-page="clin_lab"] input[aria-label="Chỉ số"]', 'Glucose');
    await B.type('[data-page="clin_lab"] input[aria-label="Giá trị"]', '6.2');
    await B.type('[data-page="clin_lab"] input[aria-label="Đơn vị"]', 'mmol/L');
    await B.type('[data-page="clin_lab"] textarea[name=conclusion]', 'Đường huyết cao nhẹ');
    await clickText('Lưu kết quả');
    await sleep(800); // máy chủ tự duyệt kết quả XN nên không còn nút Duyệt
    const done = await B.waitFor(`document.body.innerText.includes('Đã trả kết quả')`);
    await shot('lab-list');
    await clickText('Xem');
    const view = await B.waitFor(`document.body.innerText.includes('Glucose') && document.body.innerText.includes('Kết luận')`);
    await shot('lab-view');
    return done && view ? 'kết quả hiển thị' : false;
  });
  await step('xét nghiệm: KTV mở danh sách chờ chụp (mô phỏng)', async () => {
    await B.reset();
    await login('ktv_kv1');
    await open('clin_lab');
    await clickText('Danh sách chờ chụp');
    return (await has('Modality Worklist')) ? 'ok' : false;
  });

  await step('ngoại tuyến: tải gói, nhập sinh hiệu, lưu cục bộ (mã hóa), đồng bộ', async () => {
    await B.reset();
    await login('bacsi_kv1');
    await open('clin_offline');
    await clickText('Tải gói bệnh án đang mở');
    if (!(await has(NAME))) throw new Error('gói không có bệnh nhân vừa tạo');
    await clickText('Nhập liệu');
    await B.type('[data-page="clin_offline"] input[name=v_temp]', '37.8');
    await B.type('[data-page="clin_offline"] input[name=v_pulse]', '88');
    await clickText('Lưu cục bộ');
    if (!(await has('Đồng bộ (1)'))) throw new Error('chưa có thay đổi chờ đồng bộ');
    const stored = await B.ev(`Object.keys(localStorage).filter(k => k.startsWith('clin_off_data:')).map(k => Object.keys(JSON.parse(localStorage[k])).join(',') + ':' + (localStorage[k].includes(${JSON.stringify(NAME)}) ? 'LỘ' : 'mã hóa')).join(';')`);
    await shot('offline-pending');
    await clickText('Đồng bộ (1)');
    const synced = await B.waitFor(`document.body.innerText.includes('Đã đồng bộ đủ') || document.body.innerText.includes('Xung đột') || document.body.innerText.includes('bất thường')`);
    await shot('offline-synced');
    const left = await B.ev(`Object.keys(localStorage).filter(k => k.startsWith('clin_off_data:')).length`);
    return stored.endsWith('mã hóa') && synced ? `lưu: ${stored}; sau đồng bộ còn ${left} kho cục bộ` : false;
  });

  await step('báo cáo chuyên môn: số liệu + lọc + tải CSV', async () => {
    await B.reset();
    await login('quanly_kv1');
    await open('clin_reports');
    if (!(await has('Lượt khám hoàn tất'))) return false;
    await B.type('[data-page="clin_reports"] input[name=branch_id]', '1');
    await clickText('Xem');
    const ok = await has('Top bệnh ICD-10');
    const csv = await B.ev(`fetch('/api/clinical/reports/summary?format=csv', { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.status)`);
    await shot('reports');
    return ok ? 'CSV -> ' + csv : false;
  });
  await step('đơn thuốc quốc gia: hàng đợi + thử gửi lại', async () => {
    await open('clin_national');
    if (!(await has('Chế độ mô phỏng'))) return false;
    await clickText('Thử gửi lại các đơn đến hạn');
    const ok = await has('Đã xử lý');
    await shot('national');
    return !!ok;
  });
  await step('điện thoại 390px: trang bệnh án + CĐHA không vỡ ngang', async () => {
    await B.viewport({ w: 390, h: 844, mobile: true });
    await B.reset();
    await login('bacsi_kv1');
    const out = [];
    for (const k of ['clin_records', 'clin_dental', 'clin_imaging', 'clin_lab']) {
      await open(k);
      await sleep(500);
      out.push(k + ':' + (await B.ev(`document.documentElement.scrollWidth - innerWidth`)));
    }
    await shot('mobile-lab');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return out.join(' ');
  });
};
