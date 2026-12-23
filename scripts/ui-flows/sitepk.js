// Kịch bản trang web phòng khám (nhóm PK, Đợt 6): chủ phòng khám soạn trên site_editor, xuất bản, rồi mở /pk/PK001 và các trang con
// ở 1280 px và 390 px; khối tin / ưu đãi bị chặn khi thiếu số giấy xác nhận; gỡ xuất bản -> trang "chưa có trang web".
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES -ErrorAction SilentlyContinue
//   node scripts/ui-check.js --build --entries site,index --users none --flow scripts/ui-flows/sitepk.js --out "$env:KIROCREW_SCRATCH\sitepk"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const ST = require('./_lib/staff');

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

module.exports = async ({ B, base, step, shot, login }) => {
  const DESKTOP = { w: 1280, h: 860, mobile: false }, PHONE = { w: 390, h: 844, mobile: true };
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };
  const tagText = () => B.text('.se-bar');
  const confirmOk = async () => { must(await B.waitFor("document.querySelector('button[form=\"ask-form\"]')", 6000), 'không thấy hộp xác nhận'); await B.click('button[form="ask-form"]'); };
  const openEditor = async () => {
    await B.goto(base + '/quan-ly#site_editor');
    await ST.reload(B);
    must(await B.waitFor("document.querySelector('[data-page=\"site_editor\"] .se-bar')", 15000), 'không mở được trang soạn');
  };
  const tab = async (label) => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.includes(${JSON.stringify(label)})); if (!b) return false; b.click(); return true; })()`);
    must(ok, 'không thấy thẻ ' + label);
    await B.settle?.(2000);
    await new Promise((r) => setTimeout(r, 250));
  };
  // Trang trả 404 (đúng chủ ý): trình duyệt ghi một dòng console về tải trang 404, bỏ dòng đó.
  const publicPage404 = async (path, sel) => { await publicPage(path, sel); await new Promise((r) => setTimeout(r, 300)); B.clearIssues(); };
  const publicPage = async (path, sel) => {
    await B.goto(base + path);
    must(await B.waitFor(`document.querySelector(${JSON.stringify(sel)})`, 15000), `${path}: không thấy ${sel}: ` + (await B.text('body')).slice(0, 200));
  };

  await step('chủ phòng khám mở “Trang web phòng khám”: bản mẫu đã xuất bản', async () => {
    await B.viewport(DESKTOP);
    await login('chu_pk');
    must(await B.waitFor("document.querySelector('#nav button[data-k=\"site_editor\"]')", 15000), 'menu thiếu mục Trang web phòng khám');
    await openEditor();
    const t = await tagText();
    must(/Đã xuất bản/.test(t), 'trạng thái: ' + t);
    must(/\/pk\/PK001/.test(t), 'thiếu địa chỉ công khai');
    await shot('editor-thong-tin');
    return t.replace(/\s+/g, ' ');
  });

  await step('sửa tên + giới thiệu, lưu nháp: trạng thái “Nháp đã lưu”', async () => {
    await B.type('[data-f="name"]', 'Phòng khám Đa khoa Mẫu - thử');
    await B.type('[data-f="tagline"]', 'Khám gần nhà, giá công khai');
    must(/chưa lưu/.test(await tagText()), 'chưa báo thay đổi chưa lưu');
    await B.click('[data-act="save"]');
    must(await B.waitFor("/Nháp đã lưu/.test(document.querySelector('.se-bar').innerText)", 8000), 'không lưu được: ' + (await tagText()));
    return 'ok';
  });

  await step('chi nhánh + dịch vụ + người hành nghề: có dữ liệu để chọn', async () => {
    await tab('Chi nhánh');
    must((await B.ev("document.querySelectorAll('[data-branch]').length")) === 3, 'cần 3 chi nhánh');
    await shot('editor-chi-nhanh');
    await tab('Dịch vụ');
    const nSv = await B.ev("document.querySelectorAll('[data-page=\"site_editor\"] tbody tr').length");
    must(nSv > 5, 'ít dịch vụ: ' + nSv);
    await tab('Người hành nghề');
    const nP = await B.ev("document.querySelectorAll('[data-user]').length");
    must(nP >= 3, 'ít người hành nghề: ' + nP);
    await shot('editor-nguoi-hanh-nghe');
    return `${nSv} dịch vụ, ${nP} người`;
  });

  await step('ảnh: tải ảnh PNG; tệp giả ảnh bị từ chối', async () => {
    const ok = await ST.api(B, 'POST', '/api/site/media', { kind: 'cover', alt: 'Ảnh thử', name: 'bia', data_url: 'data:image/png;base64,' + PNG_B64 });
    must(ok.status === 200, 'tải ảnh: ' + JSON.stringify(ok));
    const bad = await ST.api(B, 'POST', '/api/site/media', { kind: 'cover', data_url: 'data:image/png;base64,' + Buffer.from('khong phai anh').toString('base64') });
    must(bad.status === 400, 'tệp giả ảnh phải bị từ chối: ' + bad.status);
    await openEditor();
    await tab('Ảnh');
    must((await B.ev("document.querySelectorAll('[data-media]').length")) === 1, 'thư viện phải có 1 ảnh');
    await shot('editor-anh');
    return 'ok';
  });

  await step('tin / ưu đãi: có nhắc pháp lý; thiếu số xác nhận thì xuất bản bị chặn, trang công khai không có tin', async () => {
    await tab('Tin và ưu đãi');
    must(/cơ quan y tế xác nhận/.test(await B.text('[data-legal="news"]')), 'thiếu nhắc pháp lý');
    await B.click('[data-f="news-on"]');
    const added = await B.ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Thêm tin')); if (!b) return false; b.click(); return true; })()`);
    must(added, 'không thấy nút Thêm tin');
    await B.type('[data-news="0"] input:not([type=date])', 'Ưu đãi khám cuối năm');
    await B.type('[data-news="0"] textarea', 'Giảm 10% phí khám cho lần khám đầu.');
    await shot('editor-tin-uu-dai');
    await B.click('[data-act="publish"]');
    await confirmOk();
    must(await B.waitFor("document.querySelector('[data-review] .bad')", 8000), 'chưa thấy lỗi thiếu giấy xác nhận');
    const t = await B.text('[data-review]');
    must(/giấy xác nhận/.test(t), 'lỗi: ' + t);
    const r = await ST.api(B, 'GET', '/api/public/site?clinic=PK001');
    must(r.status === 200 && r.data.news === null && r.data.version === 1, 'trang công khai không được có tin: ' + JSON.stringify(r.data.news));
    return t.replace(/\s+/g, ' ').slice(0, 120);
  });

  await step('nhập số + ngày giấy xác nhận, xuất bản: bản 2, trang công khai có tin kèm số xác nhận', async () => {
    await B.type('[data-f="cert-no"]', '245/XN-SYT');
    await B.type('[data-f="cert-date"]', '');
    await ST.setValue(B, '[data-f="cert-date"]', new Date().toLocaleDateString('sv-SE'));
    await B.click('[data-act="publish"]');
    await confirmOk();
    must(await B.waitFor("/Đã xuất bản \\(bản 2\\)/.test(document.querySelector('.se-bar').innerText)", 10000), 'chưa xuất bản được: ' + (await B.text('.se-bar')) + (await B.text('[data-review]')));
    const r = await ST.api(B, 'GET', '/api/public/site?clinic=PK001');
    must(r.data.news?.ad_cert_no === '245/XN-SYT' && r.data.clinic.name === 'Phòng khám Đa khoa Mẫu - thử', 'dữ liệu công khai: ' + JSON.stringify(r.data.clinic));
    return 'ok';
  });

  await step('xem trước: có tên, tin, số xác nhận; trang con theo nội dung', async () => {
    await tab('Xem trước');
    must(await B.waitFor("document.querySelector('[data-pv=\"home\"]')", 8000), 'không thấy xem trước');
    const t = await B.text('[data-pv]');
    must(/Phòng khám Đa khoa Mẫu - thử/.test(t) && /245\/XN-SYT/.test(t), 'xem trước: ' + t.slice(0, 200));
    await shot('editor-xem-truoc');
    return 'ok';
  });

  await step('đồng ý đăng ảnh (A-6): bật cho một người, nhập ghi chú, lưu nháp: hiện "Đã ghi nhận đồng ý bởi ... lúc ..."; tắt thì mất', async () => {
    await tab('Người hành nghề');
    // bật hiển thị người đầu tiên nếu chưa bật, rồi bật đồng ý
    await B.ev(`(() => { const d = document.querySelector('[data-user]'); const cb = d.querySelector('label.inline input[type=checkbox]'); if (!cb.checked) cb.click(); })()`);
    must(await B.waitFor("document.querySelector('[data-user] .se-person-f')", 5000), 'không mở khung người hành nghề');
    await B.ev(`(() => { const d = document.querySelector('[data-user]'); const l = [...d.querySelectorAll('label.inline')].find((x) => /đã đồng ý cho đăng ảnh/.test(x.textContent)); const cb = l.querySelector('input'); if (!cb.checked) cb.click(); })()`);
    must(await B.waitFor("document.querySelector('[data-consent] input[name=photo_consent_ref]')", 5000), 'không hiện ô ghi chú đồng ý');
    must(/Chưa ghi nhận người xác nhận/.test(await B.text('.se-consent-by')), 'trước khi lưu phải nhắc: ' + (await B.text('.se-consent-by')));
    await B.type('[data-consent] input[name=photo_consent_ref]', 'Phiếu đồng ý số 07');
    await B.click('[data-act="save"]');
    must(await B.waitFor("/Đã ghi nhận đồng ý bởi .+ lúc \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}/.test((document.querySelector('.se-consent-by') || {}).innerText || '')", 8000), 'chưa ghi nhận người / lúc: ' + (await B.text('.se-consent-by')));
    await shot('editor-dong-y-anh');
    const msg = await B.text('.se-consent-by');
    await B.ev(`(() => { const d = document.querySelector('[data-user]'); const l = [...d.querySelectorAll('label.inline')].find((x) => /đã đồng ý cho đăng ảnh/.test(x.textContent)); l.querySelector('input').click(); })()`);
    must(await B.waitFor("!document.querySelector('[data-consent]')", 5000), 'tắt đồng ý mà ô ghi chú vẫn còn');
    await B.click('[data-act="save"]');
    await B.waitFor("/Nháp đã lưu/.test(document.querySelector('.se-bar').innerText)", 8000);
    return msg;
  });

  await step('trang chủ /pk/PK001 ở 1280 px: tên, nút Đặt lịch, Tải app, tin kèm số xác nhận, chi nhánh', async () => {
    await B.viewport(DESKTOP);
    await publicPage('/pk/PK001', '[data-sc="name"]');
    must(/Phòng khám Đa khoa Mẫu - thử/.test(await B.text('[data-sc="name"]')), 'tên: ' + (await B.text('[data-sc="name"]')));
    must(/Phòng khám Đa khoa Mẫu - thử/.test(await B.ev('document.title')), 'tiêu đề tab: ' + (await B.ev('document.title')));
    const hrefs = await B.ev("[...document.querySelectorAll('a')].map((a) => a.getAttribute('href'))");
    must(hrefs.includes('/modules/reception_booking.html?clinic=PK001'), 'thiếu liên kết đặt lịch');
    must(hrefs.includes('/tai-app?pk=PK001'), 'thiếu liên kết tải app');
    must((await B.ev("document.querySelectorAll('[data-sc=\"branch\"]').length")) === 3, 'cần 3 chi nhánh');
    must(/245\/XN-SYT/.test(await B.text('main')), 'thiếu số xác nhận quảng cáo');
    must(!/tốt nhất/i.test(await B.text('main')), 'không được có từ cấm');
    await shot('pk-trang-chu-1280');
    return `${hrefs.length} liên kết`;
  });

  await step('dich-vu: bảng giá, tìm kiếm lọc được', async () => {
    await publicPage('/pk/PK001/dich-vu', '[data-sc="search"]');
    const n = await B.ev("document.querySelectorAll('[data-sc=\"service\"]').length");
    must(n > 5, 'ít dịch vụ: ' + n);
    must(/₫/.test(await B.text('main')), 'thiếu giá');
    await B.type('[data-sc="search"]', 'zzzzkhongco');
    must(await B.waitFor("document.querySelectorAll('[data-sc=\"service\"]').length === 0", 4000), 'tìm không có kết quả phải rỗng');
    await B.type('[data-sc="search"]', 'khám');
    must(await B.waitFor("document.querySelectorAll('[data-sc=\"service\"]').length > 0", 4000), 'tìm “khám” phải có kết quả');
    await B.type('[data-sc="search"]', '');
    await shot('pk-dich-vu-1280');
    return n + ' dịch vụ';
  });

  await step('bac-si và lien-he: người hành nghề kèm số giấy phép; chi nhánh kèm giờ, liên kết bản đồ ra ngoài', async () => {
    await publicPage('/pk/PK001/bac-si', '[data-sc="person"]');
    must((await B.ev("document.querySelectorAll('[data-sc=\"person\"]').length")) === 3, 'cần 3 người');
    const t = await B.text('main');
    must(/CCHN-KV1-001/.test(t), 'thiếu số giấy phép hành nghề');
    must(!/@|0909|password/i.test(t), 'không được lộ thông tin riêng tư');
    await shot('pk-bac-si-1280');
    await publicPage('/pk/PK001/lien-he', '[data-sc="branch"]');
    const maps = await B.ev("[...document.querySelectorAll('a.sc-maplink')].map((a) => a.target + '|' + a.rel)");
    must(maps.length === 3 && maps.every((m) => m === '_blank|noopener noreferrer'), 'liên kết bản đồ: ' + maps.join(','));
    must(/Thứ 2 - Thứ 7/.test(await B.text('main')), 'thiếu giờ làm việc');
    await shot('pk-lien-he-1280');
    await publicPage404('/pk/PK001/khong-co', '.sx-main');
    must(/Không tìm thấy/.test(await B.text('main')), 'trang lạ phải báo không tìm thấy');
    return 'ok';
  });

  await step('điện thoại 390 px: menu gập, không tràn ngang ở mọi trang', async () => {
    await B.viewport(PHONE);
    const out = [];
    for (const p of ['', '/dich-vu', '/bac-si', '/lien-he']) {
      await publicPage('/pk/PK001' + p, '.sx-main h1, .sx-main h2');
      const w = await B.ev('({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })');
      must(w.sw <= w.cw + 1, `${p || '/'}: tràn ngang ${w.sw} > ${w.cw}`);
      must(await B.ev("getComputedStyle(document.querySelector('.sx-menu-btn')).display !== 'none'"), 'thiếu nút menu');
      await shot('pk' + (p.replace('/', '-') || '-trang-chu') + '-390');
      out.push(p || '/');
    }
    await B.click('.sx-menu-btn');
    must(await B.ev("document.querySelector('.sx-nav').classList.contains('open')"), 'menu không mở');
    await shot('pk-menu-390');
    return out.join(' ');
  });

  await step('gỡ xuất bản: /pk/PK001 báo “chưa có trang web”; phòng khám lạ cũng vậy', async () => {
    await B.viewport(DESKTOP);
    await login('chu_pk');
    await openEditor();
    await B.click('[data-act="unpublish"]');
    await confirmOk();
    must(await B.waitFor("/Đã gỡ/.test(document.querySelector('.se-bar').innerText)", 8000), 'chưa gỡ: ' + (await B.text('.se-bar')));
    await publicPage404('/pk/PK001', '[data-sc="no-site"]');
    must(/chưa có trang web/i.test(await B.text('main')), 'nội dung: ' + (await B.text('main')));
    await shot('pk-chua-xuat-ban');
    await publicPage404('/pk/ZZZ999', '[data-sc="no-site"]');
    return 'ok';
  });
};