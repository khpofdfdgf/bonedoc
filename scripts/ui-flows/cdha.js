// Kịch bản nhóm HA: CĐHA đối tác. Đường đi: tiếp tân + bác sĩ tạo lượt khám và chỉ định CĐHA (API) -> bác sĩ "Gửi đối tác chụp" trên trang img_orders (ghi đồng ý, in phiếu)
// -> doitac_cdha (390 px) mở ca, chọn nhiều tệp DICOM + PDF qua CDP DOM.setFileInputFiles, xem tiến độ, xem trước ảnh, nhập báo cáo, nộp kết quả
// -> trang đối soát của đối tác -> bacsi_kv1 xem ảnh, Nhận kết quả -> ảnh đối tác hiện ở trang CĐHA (clin_imaging) -> trang img_orders của tiếp tân và kế toán.
//   node scripts/ui-check.js --build --users none --flow scripts/ui-flows/cdha.js --out "$env:KIROCREW_SCRATCH\w3-HA\flow"
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeDicom, makeSeries } = require('../../tests/fixtures/dicom');

module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const stamp = Date.now().toString().slice(-6);
  const NAME = 'Phạm Văn Cdha ' + stamp;
  const S = {};
  const H = "{ 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' }";
  const F = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: ${H}, body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} })
    .then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
  const mobile = (on) => B.viewport(on ? { w: 390, h: 844, mobile: true } : { w: 1366, h: 860, mobile: false });
  const open = async (key) => { await B.goto(`${base}/quan-ly#${key}`); await B.cdp('Page.reload'); await B.settle(8000); if (!(await B.waitFor(`document.querySelector('[data-page="${key}"]')`))) throw new Error('Không mở được trang ' + key); };
  const clickText = async (root, text) => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(root.split(',').map((r) => r.trim() + ' button').join(', '))})].find((x) => x.textContent.trim().includes(${JSON.stringify(text)}) && !x.disabled);
      if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy nút "${text}" trong ${root}`);
    await B.settle(8000);
  };
  const toast = () => B.waitFor("(document.querySelector('#toast')||{}).textContent");
  const noHScroll = () => B.ev('document.documentElement.scrollWidth <= window.innerWidth + 1');
  const dlg = 'dialog[open], [role="dialog"]';

  // Tệp thử trên đĩa
  const dir = path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'w3-HA', 'flow-files-' + stamp);
  fs.mkdirSync(dir, { recursive: true });
  const dicom = (name, buf) => { const f = path.join(dir, name); fs.writeFileSync(f, buf); return f; };

  await step('chuẩn bị: bệnh nhân, lượt khám, chỉ định CĐHA bằng API (tiếp tân, bác sĩ)', async () => {
    await login('tieptan_kv1');
    const p = must(await F('POST', '/api/reception/patients', { full_name: NAME, dob: '1979-08-09', gender: 'male', phone: '09' + String(Date.now()).slice(-8), consent: true }), 'tạo bệnh nhân');
    S.pid = p.id ?? p.patient?.id;
    const v = must(await F('POST', '/api/reception/visits', { patient_id: S.pid, reason: 'Đau đầu kéo dài, chụp MRI sọ não' }), 'tạo lượt khám');
    S.visit = v.id ?? v.visit?.id;
    await B.reset();
    await login('bacsi_kv1');
    S.enc = must(await F('POST', `/api/clinical/visits/${S.visit}/start`), 'vào khám').encounter_id;
    await F('PUT', `/api/clinical/encounters/${S.enc}`, { dx_primary_icd: 'R51', dx_primary_text: 'Đau đầu', reason: 'Đau đầu', history: 'Đau đầu 2 tuần' });
    const svc = must(await F('GET', '/api/clinical/services'), 'dịch vụ');
    const img = svc.find((x) => x.category === 'imaging');
    if (!img) throw new Error('Thiếu dịch vụ imaging trong dữ liệu mẫu');
    S.vs = must(await F('POST', `/api/clinical/encounters/${S.enc}/orders`, { service_id: img.id, confirm_warnings: true, confirm_duplicate: true }), 'chỉ định CĐHA').id;
    S.partner = must(await F('GET', '/api/imaging/partners'), 'đối tác').find((x) => x.code === 'DT-CDHA')?.id;
    if (!S.partner) throw new Error('Thiếu đối tác DT-CDHA');
    return `bệnh nhân #${S.pid}, chỉ định #${S.vs}`;
  });

  await step('bác sĩ: trang img_orders, tab "Chỉ định cần gửi", Gửi đối tác chụp (bắt buộc đồng ý) và in phiếu hẹn', async () => {
    await mobile(false);
    await open('img_orders');
    await clickText('[data-page="img_orders"]', 'Chỉ định cần gửi');
    await B.waitFor(`[...document.querySelectorAll('[data-page="img_orders"] tbody tr')].some(r => r.textContent.includes(${JSON.stringify(NAME)}))`);
    await B.ev(`(() => { const tr = [...document.querySelectorAll('[data-page="img_orders"] tbody tr')].find(r => r.textContent.includes(${JSON.stringify(NAME)})); tr.querySelector('button').click(); })()`);
    await B.waitFor(`document.querySelector('${dlg.split(',')[0]} [data-role="img-partner"]')`);
    await B.waitFor(`document.querySelectorAll('[data-role="img-partner"] option').length > 1`);
    await B.select('[data-role="img-partner"]', String(S.partner));
    // chưa tích đồng ý: nút Gửi phải bị khóa
    const locked = await B.ev(`[...document.querySelectorAll('dialog[open] button, [role=\"dialog\"] button')].find(b => b.textContent.includes('Gửi và in phiếu hẹn')).disabled`);
    if (!locked) throw new Error('Nút Gửi không bị khóa khi chưa có đồng ý của bệnh nhân: ' + await B.ev(`JSON.stringify([...document.querySelectorAll('dialog[open] button, [role=\"dialog\"] button')].map(b => [b.textContent.trim(), b.disabled]))`));
    await B.click('[data-role="img-consent"]');
    await B.ev(`window.open = () => ({ document: { write: (h) => { window.__slip = (window.__slip || '') + h; }, close() {} }, focus() {}, print() {} }); true`);
    await shot('gui-doi-tac');
    await clickText(dlg, 'Gửi và in phiếu hẹn');
    const t = await toast();
    if (!/Đã gửi ca CD-/.test(t || '')) throw new Error('toast: ' + t);
    S.code = (t.match(/CD-[A-Z0-9]{8}/) || [])[0];
    await B.waitFor('window.__slip && window.__slip.length > 50');
    const slip = await B.ev('window.__slip');
    if (!slip.includes(S.code) || !slip.includes('<svg') || !slip.includes('Hòa Bình')) throw new Error('phiếu hẹn thiếu mã/QR/đối tác');
    return `ca ${S.code}`;
  });

  await step('đối tác (390 px): thấy ca, thông tin bệnh nhân tối thiểu, tra mã', async () => {
    await B.reset();
    await login('doitac_cdha');
    await mobile(true);
    await open('img_ptl_orders');
    if (!(await B.waitFor(`[...document.querySelectorAll('[data-page="img_ptl_orders"] [data-role="img-cases"] button')].some(b => b.dataset.code === ${JSON.stringify(S.code)})`))) throw new Error('không thấy ca trong danh sách');
    if (!(await noHScroll())) throw new Error('trang cuộn ngang ở 390 px');
    await shot('doitac-danh-sach-390');
    await B.type('[data-role="img-lookup"]', S.code.toLowerCase());
    await clickText('[data-page="img_ptl_orders"]', 'Mở ca');
    if (!(await B.waitFor(`document.querySelector('[data-role="img-uploader"]')`))) throw new Error('không mở được ca bằng mã');
    const txt = await B.text('[data-page="img_ptl_orders"]');
    if (!txt.includes(NAME) || /BN\d{4,}|CCCD|Tiền sử/.test(txt)) throw new Error('thông tin bệnh nhân hiển thị sai/lộ thừa');
    return 'đúng';
  });

  await step('đối tác: chọn nhiều tệp DICOM + PDF qua CDP, tải song song, tiến độ, đủ tệp ở bảng', async () => {
    const series = makeSeries({ count: 6, patientName: `PHAM^VAN CDHA ${stamp}`, birthDate: '19790809', modality: 'MR', seriesDescription: 'T2 axial' });
    const files = series.map((f) => dicom(f.name, f.buf));
    files.push(dicom('lon.dcm', makeDicom({ patientName: `PHAM^VAN CDHA ${stamp}`, birthDate: '19790809', modality: 'MR', rows: 640, cols: 900, bits: 16, instance: 9, seriesDescription: 'Localizer' })));   // > 1 MB: 2 phần
    files.push(dicom('ghi-chu.txt', Buffer.from('không phải ảnh')));
    const pdf = path.join(dir, 'ket-qua.pdf'); fs.writeFileSync(pdf, Buffer.from('%PDF-1.4\n% kết quả\n%%EOF'));
    files.push(pdf);
    const doc = await B.cdp('DOM.getDocument', { depth: 0 });
    const q = await B.cdp('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: 'input[data-role="img-files"]' });
    if (!q.result?.nodeId) throw new Error('không thấy ô chọn tệp');
    await B.cdp('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files });
    const ok = await B.waitFor(`(() => { const t = document.querySelector('[data-role="img-summary"]'); return !!t && /Đã xử lý: 8\\/8/.test(t.textContent); })()`, 20000);
    const sum = await B.text('[data-role="img-summary"]');
    if (!ok) throw new Error('chưa tải xong: ' + sum);
    if (!/1 tệp bỏ qua/.test(sum)) throw new Error('tệp .txt phải bị bỏ qua: ' + sum);
    const rows = await B.ev(`document.querySelectorAll('[data-role="img-files-table"] tbody tr').length`);
    if (rows !== 8) throw new Error('bảng tệp có ' + rows + ' dòng, cần 8');
    await B.waitFor("document.querySelector('[data-page=\"img_ptl_orders\"]').textContent.includes('Đang chụp')");
    await shot('doitac-da-tai-tep-390');
    if (!(await noHScroll())) throw new Error('trang cuộn ngang ở 390 px');
    return sum;
  });

  await step('đối tác: xem trước ảnh bằng DicomViewer (canvas có ảnh)', async () => {
    await clickText('[data-page="img_ptl_orders"]', 'Xem trước ảnh');
    if (!(await B.waitFor(`document.querySelector('[data-role="img-viewer"]')`))) throw new Error('không có khung xem ảnh');
    const stub = await B.ev(`!!document.querySelector('.dcm-stub')`);
    if (stub) return 'DicomViewer bản tạm (DV chưa xong)';
    const painted = await B.waitFor(`(() => { const c = document.querySelector('[data-role="img-viewer"] canvas'); if (!c || !c.width) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 40) return true; return false; })()`, 12000);
    await shot('doitac-xem-truoc-390');
    if (!painted) throw new Error('canvas không có điểm ảnh sáng');
    return 'canvas có ảnh';
  });

  await step('đối tác: nhập báo cáo, thiếu CCHN bị chặn, nộp kết quả', async () => {
    await B.type('[data-role="img-desc"]', 'Không thấy ổ tăng tín hiệu bất thường nhu mô não. Hệ thống não thất cân đối.');
    await B.type('[data-role="img-concl"]', 'MRI sọ não chưa phát hiện bất thường.');
    await B.type('[data-role="img-rname"]', 'BS. Lê Minh Quang');
    await clickText('[data-page="img_ptl_orders"]', 'Nộp kết quả');
    await B.waitFor(`document.querySelector('${dlg}')`);
    await clickText(dlg, 'Nộp kết quả');
    const t1 = await toast();
    if (!/chứng chỉ hành nghề/.test(t1 || '')) throw new Error('phải báo thiếu CCHN, nhận: ' + t1);
    await B.type('[data-role="img-rlic"]', '001234/HCM-CCHN');
    await clickText('[data-page="img_ptl_orders"]', 'Nộp kết quả');
    await B.waitFor(`document.querySelector('${dlg}')`);
    await clickText(dlg, 'Nộp kết quả');
    if (!(await B.waitFor(`document.querySelector('[data-page="img_ptl_orders"]').textContent.includes('Đã nộp lúc')`, 10000))) throw new Error('ca chưa chuyển sang đã nộp');
    await shot('doitac-da-nop-390');
    return 'đã nộp';
  });

  await step('đối tác: trang Đối soát ca chụp (390 px)', async () => {
    await open('img_ptl_stats');
    const txt = await B.waitFor(`(() => { const t = document.querySelector('[data-page="img_ptl_stats"]').textContent; return t.includes(${JSON.stringify(S.code)}) ? t : false; })()`);
    if (!txt) throw new Error('đối soát không có ca vừa nộp');
    if (!(await noHScroll())) throw new Error('trang cuộn ngang ở 390 px');
    await shot('doitac-doi-soat-390');
    return 'có ca';
  });

  await step('bác sĩ: cảnh báo kết quả, mở ca, xem ảnh, Nhận kết quả', async () => {
    await B.reset();
    await login('bacsi_kv1');
    await mobile(false);
    const al = must(await F('GET', '/api/clinical/lab/alerts?open=1'), 'cảnh báo');
    if (!al.some((a) => a.kind === 'imaging_ext' && a.visit_service_id === S.vs)) throw new Error('bác sĩ chỉ định không nhận cảnh báo imaging_ext');
    await open('img_orders');
    await B.waitFor(`[...document.querySelectorAll('[data-page="img_orders"] tbody tr')].some(r => r.textContent.includes(${JSON.stringify(S.code)}))`);
    await B.ev(`[...document.querySelectorAll('[data-page="img_orders"] tbody tr')].find(r => r.textContent.includes(${JSON.stringify(S.code)})).click()`);
    if (!(await B.waitFor(`document.querySelector('[data-role="img-accept"]')`))) throw new Error('không có nút Nhận kết quả');
    const txt = await B.text('[data-page="img_orders"]');
    if (!txt.includes('MRI sọ não chưa phát hiện bất thường')) throw new Error('không thấy kết luận của đối tác');
    await clickText('[data-page="img_orders"]', 'Xem ảnh');
    if (!(await B.waitFor(`document.querySelector('[data-role="img-viewer"]')`))) throw new Error('không có khung xem ảnh');
    await B.waitFor(`(document.querySelector('[data-role="img-viewer"] canvas') || document.querySelector('.dcm-stub'))`, 12000);
    await shot('bacsi-xem-anh');
    // B-12: báo cáo là PDF do đối tác nộp: màn hình ghi rõ chữ ký chưa được xác thực, nhận kết quả phải bấm xác nhận đã kiểm người ký
    if (!(await B.exists('[data-role="img-pdf-warning"]'))) throw new Error('không có cảnh báo PDF chưa xác thực chữ ký');
    await shot('bacsi-canh-bao-pdf');
    await clickText('[data-page="img_orders"]', 'Nhận kết quả');
    if (!(await B.waitFor(`document.querySelector('dialog[open]') && /chữ ký chưa được xác thực/.test(document.querySelector('dialog[open]').textContent)`))) throw new Error('không hỏi xác nhận người ký PDF');
    await shot('bacsi-xac-nhan-pdf');
    await B.ev(`[...document.querySelectorAll('dialog[open] button')].find((x) => /Đã kiểm tra/.test(x.textContent))?.click()`);
    const t = await toast();
    if (!/Đã nhận kết quả/.test(t || '')) throw new Error('toast: ' + t);
    const o = must(await F('GET', '/api/imaging/orders?q=' + S.code), 'ca').find((x) => x.code === S.code);
    if (o.status !== 'completed') throw new Error('ca chưa completed: ' + o.status);
    return t;
  });

  await step('ảnh đối tác hiện ở trang CĐHA (clin_imaging) của bác sĩ; chỉ định đã hoàn thành', async () => {
    const rep = must(await F('GET', `/api/clinical/imaging/${S.vs}/report`), 'báo cáo');
    if (!rep.studies.some((s) => s.kind === 'partner' && s.ext_order_id)) throw new Error('studies không có ca đối tác');
    await open('clin_imaging');
    await B.waitFor(`[...document.querySelectorAll('[data-page="clin_imaging"] tbody tr')].some(r => r.textContent.includes(${JSON.stringify(NAME)}))`);
    await B.ev(`[...document.querySelectorAll('[data-page="clin_imaging"] tbody tr')].find(r => r.textContent.includes(${JSON.stringify(NAME)})).querySelector('button').click()`);
    await B.waitFor(`[...document.querySelectorAll('[data-page="clin_imaging"] button')].some(b => b.textContent.includes('Xem ảnh đối tác'))`);
    await clickText('[data-page="clin_imaging"]', 'Xem ảnh đối tác');
    if (!(await B.waitFor(`document.querySelector('[data-page="clin_imaging"] [data-role="img-viewer"]')`))) throw new Error('không mở được ảnh đối tác ở clin_imaging');
    await shot('clin-imaging-doi-tac');
    return 'đúng';
  });

  // ---- Đợt 5 (DPS): bác sĩ đọc phim của đối tác KÝ báo cáo; phòng khám xem người ký rồi trả ca về ----
  await step('đợt 5: bác sĩ gửi ca thứ 2 (Khẩn); bác sĩ đọc phim bsdoc_cdha tải 1 tệp DICOM bằng API', async () => {
    await B.reset();
    await login('bacsi_kv1');
    await mobile(false);
    const svc = must(await F('GET', '/api/clinical/services'), 'dịch vụ').find((x) => x.category === 'imaging');
    S.vs2 = must(await F('POST', `/api/clinical/encounters/${S.enc}/orders`, { service_id: svc.id, confirm_warnings: true, confirm_duplicate: true }), 'chỉ định CĐHA 2').id;
    const o = must(await F('POST', '/api/imaging/orders', { visit_service_id: S.vs2, partner_id: S.partner, consent: true, modality: 'CT', body_part: 'Sọ não', priority: 'stat', partner_cost: 300000 }), 'gửi ca 2');
    S.id2 = o.id; S.code2 = o.code;
    // Đợt 9: quản trị (chủ phòng khám) khai báo phạm vi hành nghề của bác sĩ đọc phim thì bác sĩ mới ký được
    await B.reset();
    await login('chu_pk');
    const rs = must(await F('GET', '/api/imaging/reader-scopes'), 'danh sách phạm vi').find((u) => u.full_name.includes('Đọc phim') || /bsdoc/.test(u.full_name));
    if (!rs) throw new Error('không thấy bác sĩ đọc phim trong danh sách phạm vi');
    must(await F('PUT', '/api/imaging/reader-scopes/' + rs.id, { modalities: ['CT', 'MR', 'XR', 'US', 'MG'], note: 'kịch bản cdha' }), 'nhập phạm vi');
    await B.reset();
    await login('bsdoc_cdha');
    const buf = makeDicom({ patientName: `PHAM^VAN CDHA ${stamp}`, birthDate: '19790809', modality: 'CT', instance: 1 });
    const init = must(await F('POST', `/api/imaging/ptl/orders/${S.id2}/files`, { name: 'ct1.dcm', size: buf.length, kind: 'dicom' }), 'khởi tạo tệp');
    must(await F('PUT', `/api/imaging/ptl/files/${init.id}/parts/0`, { data: buf.toString('base64') }), 'tải phần');
    must(await F('POST', `/api/imaging/ptl/files/${init.id}/complete`, {}), 'hoàn tất tệp');
    const wl = must(await F('GET', '/api/imaging/ptl/worklist'), 'danh sách chờ đọc');
    if (!wl.some((x) => x.id === S.id2 && x.ready_images === 1)) throw new Error('ca 2 không có trong danh sách chờ đọc');
    return `ca ${S.code2}`;
  });

  await step('bác sĩ đọc phim (390 px): thấy mẫu, nguy kịch cần ghi chú, tên + CCHN chỉ đọc, Ký và nộp', async () => {
    await mobile(true);
    await open('img_ptl_orders');
    await B.type('[data-role="img-lookup"]', S.code2);
    await clickText('[data-page="img_ptl_orders"]', 'Mở ca');
    if (!(await B.waitFor(`document.querySelector('[data-role="img-sign"]')`))) throw new Error('bác sĩ đọc phim không thấy nút Ký và nộp');
    if (await B.exists('[data-role="img-submit"]')) throw new Error('bác sĩ không được thấy nút nộp PDF');
    await B.waitFor(`document.querySelectorAll('[data-role="img-template"] option').length > 1`);
    await B.select('[data-role="img-template"]', 'ct_head');
    const desc = await B.waitFor(`document.querySelector('[data-role="img-desc"]').value.length > 20 && document.querySelector('[data-role="img-desc"]').value`);
    if (!desc) throw new Error('mẫu không điền mô tả');
    const lic = await B.ev(`[document.querySelector('[data-role="img-rname"]').readOnly, document.querySelector('[data-role="img-rlic"]').readOnly, document.querySelector('[data-role="img-rlic"]').value]`);
    if (!lic[0] || !lic[1] || !String(lic[2]).includes('CCHN-CDHA-0001')) throw new Error('tên/CCHN phải chỉ đọc và lấy từ tài khoản: ' + JSON.stringify(lic));
    await B.type('[data-role="img-concl"]', ' Nghi nhồi máu não cấp, cần xử trí ngay.');
    await B.click('[data-role="img-critical"]');
    await clickText('[data-page="img_ptl_orders"]', 'Ký và nộp');
    await B.waitFor(`document.querySelector('${dlg}')`);
    await clickText(dlg, 'Ký và nộp');
    const t1 = await toast();
    if (!/đã báo cho ai|critical_note|nguy kịch/i.test(t1 || '')) throw new Error('nguy kịch thiếu ghi chú phải bị chặn, nhận: ' + t1);
    await B.type('[data-role="img-cnote"]', 'Đã báo BS chỉ định qua điện thoại lúc 10:05');
    await clickText('[data-page="img_ptl_orders"]', 'Lưu nháp');
    await shot('bsdoc-truoc-khi-ky-390');
    await clickText('[data-page="img_ptl_orders"]', 'Ký và nộp');
    await B.waitFor(`document.querySelector('${dlg}')`);
    await clickText(dlg, 'Ký và nộp');
    if (!(await B.waitFor(`document.querySelector('[data-role="img-signed"]')`, 10000))) throw new Error('chưa thấy thông tin đã ký');
    if (!(await noHScroll())) throw new Error('trang cuộn ngang ở 390 px');
    await shot('bsdoc-da-ky-390');
    return await B.text('[data-role="img-signed"]');
  });

  await step('bác sĩ phòng khám: thấy người ký + CCHN + mã băm + nguy kịch, Trả về đối tác sửa; đối tác thấy lý do', async () => {
    await B.reset();
    await login('bacsi_kv1');
    await mobile(false);
    const al = must(await F('GET', '/api/clinical/lab/alerts?open=1'), 'cảnh báo');
    if (!al.some((a) => a.kind === 'imaging_ext' && a.visit_service_id === S.vs2 && /^\[NGUY KỊCH\]/.test(a.message))) throw new Error('thiếu cảnh báo [NGUY KỊCH] cho ca 2');
    await open('img_orders');
    await B.waitFor(`[...document.querySelectorAll('[data-page="img_orders"] tbody tr')].some(r => r.textContent.includes(${JSON.stringify(S.code2)}))`);
    await B.ev(`[...document.querySelectorAll('[data-page="img_orders"] tbody tr')].find(r => r.textContent.includes(${JSON.stringify(S.code2)})).click()`);
    if (!(await B.waitFor(`document.querySelector('[data-role="img-signer"]')`))) throw new Error('không thấy người ký');
    const signer = await B.text('[data-role="img-signer"]');
    if (!signer.includes('CCHN-CDHA-0001')) throw new Error('người ký thiếu CCHN: ' + signer);
    await shot('bacsi-thay-nguoi-ky');
    await clickText('[data-page="img_orders"]', 'Trả về đối tác sửa');
    await B.waitFor(`document.querySelector('#ask-form')`);
    await B.type('#ask-form input, #ask-form textarea', 'Thiếu mô tả vùng hố sau');
    await clickText(dlg, 'Đồng ý');
    const t = await toast();
    if (!/Đã trả ca về/.test(t || '')) throw new Error('toast: ' + t);
    const o = must(await F('GET', `/api/imaging/orders/${S.id2}`), 'ca 2');
    if (o.status !== 'in_progress' || o.return_reason !== 'Thiếu mô tả vùng hố sau') throw new Error('ca chưa được trả về: ' + o.status);
    await B.reset();
    await login('bsdoc_cdha');
    await mobile(true);
    await open('img_ptl_orders');
    await B.type('[data-role="img-lookup"]', S.code2);
    await clickText('[data-page="img_ptl_orders"]', 'Mở ca');
    if (!(await B.waitFor(`document.querySelector('[data-role="img-returned"]')`))) throw new Error('đối tác không thấy lý do trả về');
    if (!(await B.text('[data-role="img-returned"]')).includes('Thiếu mô tả vùng hố sau')) throw new Error('lý do sai');
    await shot('bsdoc-bi-tra-lai-390');
    return 'đúng';
  });

  await step('tiếp tân (ca của người khác, không xem được ảnh) và kế toán (đối soát) mở img_orders', async () => {
    await B.reset();
    await login('tieptan_kv1');
    await open('img_orders');
    await B.waitFor(`[...document.querySelectorAll('[data-page="img_orders"] tbody tr')].some(r => r.textContent.includes(${JSON.stringify(S.code)}))`);
    await B.ev(`[...document.querySelectorAll('[data-page="img_orders"] tbody tr')].find(r => r.textContent.includes(${JSON.stringify(S.code)})).click()`);
    await B.waitFor(`document.querySelector('[data-page="img_orders"]').textContent.includes('không có quyền xem ảnh')`);
    if (await B.exists('[data-role="img-view-btn"]')) throw new Error('tiếp tân không được thấy nút xem ảnh');
    await B.reset();
    await login('ketoan_kv1');
    await open('img_orders');
    await B.select('[data-page="img_orders"] select', String(S.partner));
    const ok = await B.waitFor(`document.querySelector('[data-page="img_orders"]').textContent.includes(${JSON.stringify(S.code)})`);
    if (!ok) throw new Error('đối soát của kế toán không có ca');
    await shot('ketoan-doi-soat');
    return 'đúng';
  });
};
