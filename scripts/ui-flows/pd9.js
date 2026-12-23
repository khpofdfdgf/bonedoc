// Kịch bản nhóm PD (Đợt 9b): nút "Tải PDF" ở báo cáo tùy biến (QL-20, Báo cáo quản trị) và báo cáo kho (KT-28, Báo cáo kho & nhật ký).
// Bấm nút thật, bắt tệp trình duyệt định tải (thẻ <a download> với blob), kiểm tên .pdf, kiểu application/pdf, đầu tệp %PDF-. Lịch gửi chọn được định dạng PDF.
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES,Env:PUBLIC_URL -ErrorAction SilentlyContinue
//   node scripts/ui-check.js --build --entries index --users none --flow scripts/ui-flows/pd9.js --out "$env:KIROCREW_SCRATCH\pd-pd9"
// Bước thất bại: ném lỗi.
module.exports = async ({ B, base, step, shot, login }) => {
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };
  const open = async (key) => { await B.goto(`${base}/quan-ly#${key}`); must(await B.waitFor(`document.querySelector('[data-page="${key}"]')`, 15000), 'không mở được trang ' + key); };
  const clickText = async (text, scope = '[data-page]') => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button, ' + scope + ' [role=tab]')})].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    must(ok, 'không thấy nút: ' + text);
    await B.settle(8000);
  };
  const api = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} }).then(async r => ({ status: r.status, data: await r.json().catch(() => null) }))`);
  // Bắt lần tải: ghi tên tệp + kiểu + 5 byte đầu của blob thay vì lưu xuống đĩa.
  // (CSP của trang chặn fetch('blob:...') nên giữ lại chính Blob khi URL.createObjectURL được gọi.)
  const hook = () => B.ev(`(() => { window.__dl = []; if (window.__dlHooked) return true; window.__dlHooked = true;
    const blobs = new Map(), mk = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => { const u = mk(b); blobs.set(u, b); return u; };
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download && blobs.has(this.href)) {
        const name = this.download, b = blobs.get(this.href);
        Promise.resolve().then(async () => { const head = new TextDecoder('latin1').decode(new Uint8Array(await b.slice(0, 5).arrayBuffer())); window.__dl.push({ name, type: b.type, size: b.size, head }); });
        return;
      }
      return orig.call(this);
    }; return true; })()`);
  const lastDownload = async () => { must(await B.waitFor('window.__dl && window.__dl.length', 15000), 'không thấy tệp được tải về'); return B.ev('window.__dl[window.__dl.length - 1]'); };
  const checkPdf = (d, what) => {
    must(/\.pdf$/.test(d.name), `${what}: tên tệp phải .pdf, nhận ${d.name}`);
    must(d.type === 'application/pdf', `${what}: kiểu ${d.type}`);
    must(d.head === '%PDF-', `${what}: đầu tệp ${JSON.stringify(d.head)}`);
    must(d.size > 1000, `${what}: tệp quá nhỏ ${d.size}`);
    return `${d.name} (${Math.round(d.size / 1024)} KB)`;
  };
  const stamp = String(Date.now()).slice(-6);

  await login('quanly_kv1');
  await step('QL-20: tạo mẫu "Lượt khám theo trạng thái", bấm "Tải PDF" ở dòng mẫu, tải về PDF', async () => {
    await B.viewport({ w: 1366, h: 860, mobile: false });
    await open('adm_reports');
    const r = await api('POST', '/api/adm/report-templates', { name: 'Lượt khám PD ' + stamp, dataset: 'visits', group_by: ['status'], filters: { period: 'last_30d' } });
    must(r.status === 200, 'tạo mẫu: ' + JSON.stringify(r.data));
    await clickText('Báo cáo tùy biến');
    must(await B.waitFor(`document.querySelector('[data-page]').innerText.includes('Lượt khám PD ${stamp}')`, 15000), 'không thấy mẫu vừa tạo');
    await hook();
    const ok = await B.ev(`(() => { const row = [...document.querySelectorAll('[data-page] tr')].find(tr => tr.innerText.includes('Lượt khám PD ${stamp}')); const b = row && row.querySelector('[data-a=pdf]'); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    must(ok, 'không thấy nút "Tải PDF" ở dòng mẫu');
    const msg = checkPdf(await lastDownload(), 'báo cáo tùy biến');
    await shot('ql20-bao-cao-tuy-bien');
    return msg;
  });

  await step('QL-20: lịch gửi có định dạng "PDF (tối đa 5.000 dòng)"', async () => {
    await clickText('Lịch gửi');
    must(await B.waitFor("document.querySelector('[data-page] select[name=format]')", 15000), 'không thấy ô Định dạng');
    const opts = await B.ev("[...document.querySelector('[data-page] select[name=format]').options].map(o => o.value + ':' + o.textContent)");
    must(opts.some(o => o.startsWith('pdf:') && /PDF/.test(o)), 'thiếu lựa chọn PDF: ' + JSON.stringify(opts));
    await B.select('[data-page] select[name=format]', 'pdf');
    await shot('ql20-lich-gui-pdf');
    return opts.join(', ');
  });

  await step('KT-28: Báo cáo kho & nhật ký, thẻ Báo cáo gộp, bấm "Tải PDF"', async () => {
    await open('ph_reports');
    must(await B.waitFor("[...document.querySelectorAll('[data-page] button')].some(b => b.textContent.trim() === 'Tải PDF')", 15000), 'không thấy nút Tải PDF');
    await hook();
    await clickText('Tải PDF');
    const msg = checkPdf(await lastDownload(), 'báo cáo gộp');
    await shot('kt28-bao-cao-gop');
    return msg;
  });

  await step('KT-28: thẻ Đối tác và Giá trị tồn cũng tải PDF được', async () => {
    const out = [];
    for (const tab of ['Đối tác', 'Giá trị tồn']) {
      await clickText(tab);
      must(await B.waitFor("[...document.querySelectorAll('[data-page] button')].some(b => b.textContent.trim() === 'Tải PDF')", 15000), 'thẻ ' + tab + ': không thấy nút Tải PDF');
      await hook();
      await clickText('Tải PDF');
      out.push(tab + ': ' + checkPdf(await lastDownload(), tab));
    }
    await shot('kt28-gia-tri-ton');
    return out.join('; ');
  });
};
