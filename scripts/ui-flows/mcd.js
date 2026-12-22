// Kịch bản app Ca chụp (/m) của đối tác CĐHA ở 390 px: doitac_cdha thấy 2 ca (Khẩn lên đầu) -> quét phiếu: mã lạ báo rõ, gõ đúng mã -> mở đúng ca (nhận diện 2 yếu tố, lưu ý an toàn)
// -> hẹn giờ -> bắt đầu chụp (hỏi xác nhận đúng người) -> tải 2 tệp DICOM + 1 ảnh (ô chụp camera) -> tệp lệch người bệnh bị cảnh báo rồi xóa -> xem ảnh toàn màn hình
// -> nộp kết quả (PDF + báo cáo qua API như bản máy tính) -> đối soát tháng.
//   $env:WEB_STAFF_SCREENS='me,cd_cases,cd_case,cd_scan,cd_stats'
//   node --no-warnings scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mcd-seed.js --flow scripts/ui-flows/mcd.js --out "$env:KIROCREW_SCRATCH\w5-CT\flow"
// Ghi chú: máy quét camera là của nhóm QR; kịch bản dùng ô gõ tay của Scanner. Ô "Chụp ảnh" (capture) nhận tệp qua CDP DOM.setFileInputFiles.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { makeSeries } = require('../../tests/fixtures/dicom');
const ST = require('./_lib/staff');

// PNG thật 32x32 (xem được bằng trình duyệt): dốc xám + ô vuông sáng
function png() {
  const w = 32, h = 32, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, v = x > 8 && x < 24 && y > 8 && y < 24 ? 250 : x * 6; raw[o] = raw[o + 1] = raw[o + 2] = v; }
  const crc = (b) => { const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(b) >>> 0); return c; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t, 'latin1'), d]); return Buffer.concat([len, td, crc(td)]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = async ({ B, base, step, shot, login }) => {
  const text = (sel) => B.text(sel);
  const need = async (re, sel = '[data-screen]') => { const t = await text(sel); if (!re.test(t)) throw new Error(`Thiếu ${re} trong: ${t.slice(0, 300)}`); return t; };
  const noHScroll = async () => { if (!(await B.ev('document.documentElement.scrollWidth <= window.innerWidth + 1'))) throw new Error('cuộn ngang ở 390 px'); };
  const dir = path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'w5-CT', 'files-' + Date.now().toString().slice(-6));
  fs.mkdirSync(dir, { recursive: true });
  const put = (name, buf) => { const f = path.join(dir, name); fs.writeFileSync(f, buf); return f; };
  const setFiles = async (selector, files) => {
    const doc = await B.cdp('DOM.getDocument', { depth: 0 });
    const q = await B.cdp('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector });
    if (!q.result?.nodeId) throw new Error('không thấy ' + selector);
    await B.cdp('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files });
  };
  const scanType = async (code) => {
    const ok = await B.ev(`(() => { const el = document.querySelector('[data-screen="cd_scan"] input[type="text"], [data-screen="cd_scan"] input:not([type])'); if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(code)});
      el.dispatchEvent(new Event('input', { bubbles: true })); (el.form || el.closest('form')).requestSubmit(); return true; })()`);
    if (!ok) throw new Error('Không thấy ô gõ mã của Scanner');
    await B.settle(8000);
  };
  let urgent, normal, orderId;

  await ST.mobile(B);
  await step('đối tác CĐHA đăng nhập: app Ca chụp, 2 ca, ca Khẩn lên đầu và nổi bật', async () => {
    await ST.login(B, base, login, 'doitac_cdha');
    if (!/Ca chụp/.test(await text('.st-appbar'))) throw new Error('thanh app: ' + (await text('.st-appbar')));
    for (const t of ['cd_cases', 'cd_scan', 'cd_stats']) if (!(await B.exists(`.pa-tabs a[href="#${t}"]`))) throw new Error('thiếu tab ' + t);
    await ST.open(B, base, 'cd_cases');
    await B.waitFor(`document.querySelectorAll('[data-cd="row"]').length >= 2`, 10000);
    const rows = await B.ev(`[...document.querySelectorAll('[data-cd="row"]')].map((r) => ({ code: r.dataset.code, t: r.innerText }))`);
    if (rows.length !== 2) throw new Error('số ca: ' + rows.length);
    if (!/Khẩn/.test(rows[0].t) || !/Trần Văn Hai · 1962/.test(rows[0].t) || !/Cản quang/.test(rows[0].t)) throw new Error('ca đầu phải là ca Khẩn: ' + rows[0].t);
    if (!/Nguyễn Thị Một · 1975/.test(rows[1].t) || !/MRI/.test(rows[1].t)) throw new Error('ca thứ hai: ' + rows[1].t);
    [urgent, normal] = rows.map((r) => r.code);
    await noHScroll();
    await shot('1-danh-sach');
    // lọc + tìm
    await ST.setValue(B, '[data-cd="search"]', 'nguyen thi');
    await B.settle(1500);
    if ((await B.ev(`document.querySelectorAll('[data-cd="row"]').length`)) !== 1) throw new Error('tìm không dấu phải còn 1 ca');
    await ST.setValue(B, '[data-cd="search"]', '');
    return `khẩn ${urgent}, thường ${normal}`;
  });

  await step('Quét phiếu: mã lạ báo rõ; gõ đúng mã (chữ thường, có tiền tố CDHA:) -> mở đúng ca', async () => {
    await ST.open(B, base, 'cd_scan');
    await scanType('xyz');
    await need(/không phải mã ca chụp/, '[data-cd="scan-msg"]');
    await scanType('CD-ZZZZZZZZ');
    await need(/Không thấy ca CD-ZZZZZZZZ/, '[data-cd="scan-msg"]');
    await shot('2-quet-khong-thay');
    await scanType('cdha:' + normal.toLowerCase());
    await B.waitFor(`document.querySelector('[data-screen="cd_case"] [data-cd="who"]')`, 10000);
    await need(/Nguyễn Thị Một/, '[data-cd="who"]');
    await need(new RegExp('20/04/1975'), '[data-cd="who"]');
    await need(new RegExp(normal), '[data-cd="who"]');
    orderId = await B.ev(`new URLSearchParams(location.hash.split('?')[1]).get('id')`);
    const api = await ST.api(B, 'GET', `/api/imaging/ptl/lookup?code=${normal}`);
    if (String(api.data.id) !== String(orderId)) throw new Error('mở sai ca: ' + orderId + ' / ' + api.data.id);
    await need(/Đau thắt lưng/, '[data-cd="clinical"]');
    await shot('3-chi-tiet-ca');
    return 'ok';
  });

  await step('ca Khẩn: lưu ý an toàn (dị ứng cản quang) nổi bật; ca thường chưa có', async () => {
    const id = (await ST.api(B, 'GET', `/api/imaging/ptl/lookup?code=${urgent}`)).data.id;
    await ST.open(B, base, 'cd_case', { id });
    await B.waitFor(`document.querySelector('[data-cd="safety"]')`, 10000);
    await need(/Dị ứng thuốc cản quang/, '[data-cd="safety"]');
    await need(/CÓ cản quang/, '[data-cd="safety"]');
    await shot('4-ca-khan-an-toan');
    await ST.open(B, base, 'cd_case', { id: orderId });
    await B.waitFor(`document.querySelector('[data-cd="who"]')`, 10000);
    if (await B.exists('[data-cd="safety"]')) throw new Error('ca thường không có lưu ý an toàn');
    return 'ok';
  });

  await step('hẹn giờ: chọn ngày giờ -> Đã hẹn; giờ không hợp lệ bị chặn', async () => {
    await B.click('[data-cd="schedule"]');
    await B.waitFor(`document.querySelector('[data-cd="slot"]')`, 5000);
    await ST.setValue(B, '[data-cd="slot"]', '');
    await B.click('[data-cd="slot-save"]');
    await B.settle(1500);
    if (!(await B.exists('[data-cd="slot"]'))) throw new Error('giờ rỗng phải bị chặn, bảng vẫn mở');
    await ST.setValue(B, '[data-cd="slot"]', '2026-12-24T08:30');
    await shot('5-hen-gio');
    await B.click('[data-cd="slot-save"]');
    await B.waitFor(`document.querySelector('[data-cd="case"]')?.dataset.status === 'scheduled'`, 10000);
    await need(/Đã hẹn/, '[data-cd="case"]');
    await need(/2026-12-24 08:30/, '[data-cd="case"]');
    return 'ok';
  });

  await step('bắt đầu chụp: hỏi xác nhận đúng người (Chưa = không đổi); xác nhận -> Đang chụp, hiện ô tải ảnh', async () => {
    await B.click('[data-cd="begin"]');
    await need(/Nguyễn Thị Một[\s\S]*20\/04\/1975[\s\S]*đúng người/i, '.pa-sheet');
    await shot('6-xac-nhan-dung-nguoi');
    await ST.clickText(B, 'Chưa', '.pa-sheet');
    await B.settle(1500);
    const st1 = (await ST.api(B, 'GET', `/api/imaging/ptl/orders/${orderId}`)).data.status;
    if (st1 !== 'scheduled') throw new Error('hủy xác nhận mà ca đổi sang ' + st1);
    await B.click('[data-cd="begin"]');
    await ST.clickText(B, 'Đúng người, bắt đầu chụp', '.pa-sheet');
    await B.waitFor(`document.querySelector('[data-cd="case"]')?.dataset.status === 'in_progress'`, 10000);
    if (!(await B.exists('[data-cd="file-input"]'))) throw new Error('thiếu ô chọn tệp');
    const cam = await B.ev(`(() => { const e = document.querySelector('[data-cd="photo-input"]'); return e && e.getAttribute('capture') + '|' + e.getAttribute('accept'); })()`);
    if (cam !== 'environment|image/*') throw new Error('ô chụp ảnh sai: ' + cam);
    return 'ok';
  });

  await step('tải 2 tệp DICOM (chọn tệp) + 1 ảnh (ô chụp camera): tiến độ 3/3, danh sách tệp', async () => {
    const ser = makeSeries({ count: 2, patientName: 'NGUYEN^THI MOT', birthDate: '19750420', modality: 'MR', seriesDescription: 'T2 sagittal' });
    await setFiles('input[data-cd="file-input"]', ser.map((f) => put(f.name, f.buf)).concat(put('ghi-chu.txt', Buffer.from('không phải ảnh'))));
    await B.waitFor(`/Đã xử lý: 2\\/2/.test(document.querySelector('[data-cd="up-summary"]')?.textContent || '')`, 20000);
    const sum1 = await text('[data-cd="up-summary"]');
    if (!/1 tệp bỏ qua/.test(sum1)) throw new Error('tệp .txt phải bị bỏ qua: ' + sum1);
    await setFiles('input[data-cd="photo-input"]', [put('anh-chup.png', png())]);
    await B.waitFor(`/Đã xử lý: 3\\/3/.test(document.querySelector('[data-cd="up-summary"]')?.textContent || '')`, 20000);
    // danh sách tệp tải lại từ máy chủ sau khi tải xong: chờ đủ 3 dòng (máy bận thì chậm hơn tiến độ)
    await B.waitFor(`document.querySelectorAll('[data-cd="files"] .cd-file-name').length >= 3`, 10000);
    const names = await B.ev(`[...document.querySelectorAll('[data-cd="files"] .cd-file-name')].map((e) => e.textContent)`);
    if (names.length !== 3) throw new Error('danh sách tệp: ' + JSON.stringify(names));
    await B.waitFor(`document.querySelector('[data-cd="files"]') && document.querySelector('[data-cd="files"]').textContent.includes('anh-chup.png')`, 10000);
    await need(/Chờ bác sĩ đọc phim/, '[data-cd="report"]');
    await noHScroll();
    await shot('7-da-tai-tep');
    return await text('[data-cd="up-summary"]');
  });

  await step('tệp DICOM của người khác: cảnh báo lệch thông tin; xóa tệp (hỏi lại) -> hết cảnh báo', async () => {
    const bad = makeSeries({ count: 1, patientName: 'TRAN^THI KHAC', birthDate: '19900101', modality: 'MR' })[0];
    await setFiles('input[data-cd="file-input"]', [put('khac-' + bad.name, bad.buf)]);
    await B.waitFor(`document.querySelector('[data-cd="mismatch"]')`, 20000);
    await need(/không khớp hồ sơ/, '.cd-warn, [data-cd="mismatch"]');
    await shot('8-canh-bao-lech');
    const idx = await B.ev(`[...document.querySelectorAll('[data-cd="files"] .cd-file')].findIndex((e) => e.textContent.includes('khac-'))`);
    if (idx < 0) throw new Error('không thấy tệp lệch trong danh sách');
    await B.ev(`document.querySelectorAll('[data-cd="files"] [data-cd="del"]')[${idx}].click()`);
    await need(/Xóa tệp "khac-/, '.pa-sheet');
    await ST.clickText(B, 'Xóa', '.pa-sheet');
    await B.waitFor(`!document.querySelector('[data-cd="mismatch"]')`, 10000);
    return 'ok';
  });

  await step('xem ảnh toàn màn hình (DicomViewer): canvas có ảnh; đóng', async () => {
    await B.click('[data-cd="view"]');
    await B.waitFor(`document.querySelector('[data-cd="viewer"] canvas')`, 15000);
    const ok = await B.waitFor(`(() => { const c = document.querySelector('[data-cd="viewer"] canvas'); if (!c || !c.width) return false;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 40) return true; return false; })()`, 15000);
    if (!ok) throw new Error('canvas trống');
    await noHScroll();
    await shot('9-xem-anh');
    await B.click('[data-cd="viewer-close"]');
    await B.settle(1000);
    if (await B.exists('[data-cd="viewer"]')) throw new Error('chưa đóng được trình xem');
    return 'ok';
  });

  await step('mất mạng (CDP Network.emulateNetworkConditions): ảnh vào hàng chờ, mã hóa trên máy; có mạng lại -> tự gửi, đúng 1 bản (chống trùng)', async () => {
    const before = await ST.api(B, 'GET', `/api/imaging/ptl/orders/${orderId}`);
    const n0 = (before.data.files || []).length;
    const cond = (offline) => B.cdp('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await B.cdp('Network.enable');
    await cond(true);
    try {
      await setFiles('input[data-cd="photo-input"]', [put('anh-mat-mang.png', png())]);
      await B.waitFor(`document.querySelector('[data-cd="upq"] [data-cd="upq-item"]')`, 20000);
      const t = await text('[data-cd="upq"]');
      if (!/Chờ mạng/.test(t) || !/anh-mat-mang\.png/.test(t)) throw new Error('hàng chờ không hiện tệp: ' + t);
      // IndexedDB: có 1 việc, nội dung là bản mã hóa (không chứa chữ ký PNG), gắn userId + phòng khám
      const row = await B.ev(`new Promise((res, rej) => { const r = indexedDB.open('bonedoc-imgq'); r.onerror = () => rej(r.error); r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').getAll(); q.onsuccess = () => res(q.result.map((x) => ({ n: x.name, u: x.userId, c: x.clinic, k: x.clientKey, enc: x.blob && x.blob.data instanceof ArrayBuffer, png: x.blob && new TextDecoder('latin1').decode(new Uint8Array(x.blob.data).slice(0, 64)).includes('PNG') }))); }; })`);
      if (row.length !== 1 || row[0].n !== 'anh-mat-mang.png' || !row[0].enc || row[0].png || !row[0].u || !/^u[0-9a-f]{32}$/.test(row[0].k)) throw new Error('IndexedDB: ' + JSON.stringify(row));
      await shot('11-mat-mang-hang-cho');
    } finally { await cond(false); }
    await B.cdp('Network.disable');
    // có mạng lại: tự gửi (sự kiện online), không cần bấm
    await B.waitFor(`!document.querySelector('[data-cd="upq"] [data-cd="upq-item"]')`, 40000);
    await B.waitFor(`document.querySelector('[data-cd="files"]') && document.querySelector('[data-cd="files"]').textContent.includes('anh-mat-mang.png')`, 20000);
    const after = await ST.api(B, 'GET', `/api/imaging/ptl/orders/${orderId}`);
    const same = (after.data.files || []).filter((f) => f.name === 'anh-mat-mang.png');
    if (same.length !== 1 || (after.data.files || []).length !== n0 + 1) throw new Error('phải đúng 1 bản, có: ' + same.length);
    B.clearIssues?.();   // lỗi mạng lúc giả lập mất mạng là chủ ý
    return 'ok';
  });

  await step('nộp kết quả (PDF + báo cáo như bản máy tính) -> ca "Đã nộp", không còn tải/xóa; Đối soát thấy ca + tiền đối tác', async () => {
    const pdf = Buffer.from('%PDF-1.4\n% kết quả CT\n%%EOF');
    const f = (await ST.api(B, 'POST', `/api/imaging/ptl/orders/${orderId}/files`, { name: 'ket-qua.pdf', size: pdf.length, kind: 'report_pdf' })).data;
    const p = await ST.api(B, 'PUT', `/api/imaging/ptl/files/${f.id}/parts/0`, { data: pdf.toString('base64') });
    const c = await ST.api(B, 'POST', `/api/imaging/ptl/files/${f.id}/complete`, {});
    if (p.status !== 200 || c.status !== 200) throw new Error('tải PDF: ' + JSON.stringify([p, c]).slice(0, 300));
    const s = await ST.api(B, 'POST', `/api/imaging/ptl/orders/${orderId}/submit`, { description: 'Không thấy tổn thương khu trú.', conclusion: 'Chưa ghi nhận bất thường.', radiologist_name: 'BS. Đọc Phim', radiologist_license: 'CCHN-TT-0001' });
    if (s.status !== 200) throw new Error('nộp: ' + s.status + ' ' + JSON.stringify(s.data));
    await ST.open(B, base, 'cd_case', { id: orderId });
    await B.waitFor(`document.querySelector('[data-cd="case"]')?.dataset.status === 'submitted'`, 10000);
    await need(/Đã nộp/, '[data-cd="report"]');
    if (await B.exists('[data-cd="begin"]') || await B.exists('[data-cd="file-input"]') || await B.exists('[data-cd="del"]')) throw new Error('ca đã nộp không còn thao tác tải/xóa');
    await shot('10-da-nop');
    await ST.open(B, base, 'cd_stats');
    await B.waitFor(`document.querySelector('[data-cd="stats"]')`, 10000);
    await need(/Ca đã nộp/, '[data-cd="stats"]');
    const n = await B.ev(`document.querySelectorAll('[data-cd="rows"] .pa-item').length`);
    if (n !== 1) throw new Error('đối soát phải có 1 ca, có ' + n);
    await need(new RegExp(normal), '[data-cd="rows"]');
    await need(/450\.000/, '[data-cd="rows"]');
    await noHScroll();
    await shot('11-doi-soat');
    await B.click('[data-cd="prev"]');
    await B.waitFor(`document.querySelector('[data-cd="rows"]') === null`, 10000);
    // quay lại danh sách: ca đã nộp nằm ở nhóm "Chờ đọc / đã nộp", ca khẩn còn ở "Cần làm"
    await ST.open(B, base, 'cd_cases');
    await B.waitFor(`document.querySelectorAll('[data-cd="row"]').length >= 1`, 10000);
    if ((await B.ev(`document.querySelectorAll('[data-cd="row"]').length`)) !== 1) throw new Error('"Cần làm" chỉ còn ca Khẩn');
    return 'ok';
  });

  await step('đối tác khác/nhân viên: tài khoản không phải đối tác CĐHA không thấy app Ca chụp', async () => {
    await ST.login(B, base, login, 'doitac_nhathuoc');
    if (/Ca chụp/.test(await text('.st-appbar'))) throw new Error('đối tác mua thuốc không được có app Ca chụp');
    const r = await ST.api(B, 'GET', '/api/imaging/ptl/orders');
    if (r.status !== 403) throw new Error('máy chủ phải chặn: ' + r.status);
    return 'ok';
  });
};
