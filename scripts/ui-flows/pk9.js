// Kịch bản trang web phòng khám Đợt 9 (nhóm PK): chủ phòng khám soạn đường dẫn (slug) và ô SEO, xuất bản, mở trang dịch vụ / bác sĩ / tin
// ở 1280 px và 390 px, rồi đổi slug dịch vụ: địa chỉ cũ chuyển hướng 301 sang địa chỉ mới.
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES -ErrorAction SilentlyContinue
//   node scripts/ui-check.js --build --entries site,index --users none --flow scripts/ui-flows/pk9.js --out "$env:KIROCREW_SCRATCH\pk-pk9"
// Dùng dữ liệu mẫu có sẵn (PK001, chu_pk, 3 chi nhánh, 3 người hành nghề). Bước thất bại: ném lỗi.
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login }) => {
  const DESKTOP = { w: 1280, h: 860, mobile: false }, PHONE = { w: 390, h: 844, mobile: true };
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const confirmOk = async () => { must(await B.waitFor("document.querySelector('button[form=\"ask-form\"]')", 6000), 'không thấy hộp xác nhận'); await B.click('button[form="ask-form"]'); };
  const openEditor = async () => {
    await B.goto(base + '/quan-ly#site_editor');
    await ST.reload(B);
    must(await B.waitFor("document.querySelector('[data-page=\"site_editor\"] .se-bar')", 15000), 'không mở được trang soạn');
  };
  const tab = async (label) => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.includes(${JSON.stringify(label)})); if (!b) return false; b.click(); return true; })()`);
    must(ok, 'không thấy thẻ ' + label);
    await sleep(350);
  };
  const barText = () => B.text('.se-bar');
  const save = async () => {
    await B.click('[data-act="save"]');
    must(await B.waitFor("/Nháp đã lưu/.test(document.querySelector('.se-bar').innerText)", 8000), 'không lưu được: ' + (await barText()));
  };
  const publish = async (n) => {
    await B.click('[data-act="publish"]');
    await confirmOk();
    must(await B.waitFor(`/Đã xuất bản \\(bản ${n}\\)/.test(document.querySelector('.se-bar').innerText)`, 12000), 'chưa xuất bản bản ' + n + ': ' + (await barText()) + (await B.text('[data-review]').catch(() => '')));
  };
  const publicPage = async (path, sel = '.sx-main h1, .sx-main h2') => {
    await B.goto(base + path);
    must(await B.waitFor(`document.querySelector(${JSON.stringify(sel)})`, 15000), `${path}: không thấy ${sel}: ` + (await B.text('body')).slice(0, 200));
  };
  const raw = (url) => B.ev(`fetch(${JSON.stringify(url)}).then(async (r) => ({ status: r.status, url: r.url, redirected: r.redirected, text: await r.text() }))`);
  const SV = 'kham-tong-quat-pk9', DOC = 'bs-pk9', NEWS = 'uu-dai-pk9';
  let version = 0;

  await step('soạn ô SEO: đếm ký tự, cắt ở 70, xem trước kết quả tìm kiếm, noindex, mã Google', async () => {
    await B.viewport(DESKTOP);
    await login('chu_pk');
    await openEditor();
    version = Number((/bản (\d+)/.exec(await barText()) || [])[1] || 1);
    await tab('SEO');
    must(/quảng cáo/.test(await B.text('[data-legal="seo"]')), 'thiếu nhắc quy định quảng cáo');
    await B.type('[data-seo="home"] [data-f="seo-title"]', 'T'.repeat(90));
    const len = await B.ev("document.querySelector('[data-seo=\"home\"] [data-f=\"seo-title\"]').value.length");
    must(len === 70, 'tiêu đề phải bị giới hạn 70 ký tự, đang ' + len);
    await B.type('[data-seo="home"] [data-f="seo-title"]', 'Phòng khám Mẫu PK9 - khám gần nhà');
    await B.type('[data-seo="home"] [data-f="seo-desc"]', 'Phòng khám Mẫu PK9: bảng giá công khai, giờ làm việc và người hành nghề.');
    must(/\d+\/70/.test(await B.text('[data-seo="home"]')) && /\d+\/160/.test(await B.text('[data-seo="home"]')), 'thiếu bộ đếm ký tự');
    const serp = await B.text('[data-seo="home"] [data-serp]');
    must(/Phòng khám Mẫu PK9 - khám gần nhà/.test(serp) && /bảng giá công khai/.test(serp) && /\/pk\/PK001/.test(serp), 'xem trước kết quả tìm kiếm: ' + serp);
    await B.click('[data-seo="lien-he"] [data-f="seo-noindex"]');
    must(/noindex/.test(await B.text('[data-seo="lien-he"]')), 'thiếu ghi chú noindex');
    await B.click('[data-seo="lien-he"] [data-f="seo-noindex"]');
    await B.type('[data-f="google-verify"]', 'abcd1234EFGH_-pk9xyz');
    await shot('pk9-seo');
    return 'ok';
  });

  await step('slug dịch vụ, người hành nghề, tin: nhập, lưu nháp', async () => {
    await tab('Dịch vụ');
    must(await B.waitFor("document.querySelector('[data-service]')", 6000), 'không có dịch vụ');
    await B.ev("document.querySelector('[data-service] summary').click()");
    await sleep(200);
    await B.type('[data-service] [data-f="slug"]', 'Khám Tổng Quát PK9');
    await B.type('[data-service] [data-f="intro"]', 'Khám **tổng quát** theo bảng giá công khai.');
    await B.type('[data-service] [data-f="meta-title"]', 'Khám tổng quát tại Phòng khám Mẫu');
    await B.ev("document.querySelector('[data-service] [data-f=\"slug\"]').blur()");
    await sleep(200);
    const sv = await B.ev("document.querySelector('[data-service] [data-f=\"slug\"]').value");
    must(sv === SV, 'slug phải được chuẩn hóa thành ' + SV + ', đang ' + sv);
    await shot('pk9-slug-dich-vu');

    await tab('Người hành nghề');
    const hasOn = await B.ev("!!document.querySelector('.se-person.on')");
    if (!hasOn) await B.ev("document.querySelector('.se-person input[type=checkbox]').click()");
    await sleep(200);
    await B.type('.se-person.on [data-f="slug"]', DOC);
    await B.type('.se-person.on [data-f="meta-desc"]', 'Người hành nghề tại Phòng khám Mẫu.');

    await tab('Tin và ưu đãi');
    if (!(await B.ev("document.querySelector('[data-f=\"news-on\"]').checked"))) await B.click('[data-f="news-on"]');
    await B.type('[data-f="cert-no"]', '245/XN-SYT');
    await ST.setValue(B, '[data-f="cert-date"]', new Date().toLocaleDateString('sv-SE'));
    const added = await B.ev("(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Thêm tin')); if (!b) return false; b.click(); return true; })()");
    must(added, 'không thấy nút Thêm tin');
    await sleep(200);
    const idx = (await B.ev("document.querySelectorAll('[data-news]').length")) - 1;
    const N = `[data-news="${idx}"]`;
    await B.type(`${N} input:not([type=date])`, 'Ưu đãi khám PK9');
    await B.type(`${N} textarea`, 'Giảm **10%** phí khám lần đầu trong tháng này.');
    await B.type(`${N} [data-f="slug"]`, NEWS);
    await shot('pk9-tin');
    await save();
    return `tin #${idx}`;
  });

  await step('xuất bản rồi mở trang dịch vụ / bác sĩ / tin ở 1280 px: có nội dung dựng sẵn, JSON-LD, tiêu đề đúng', async () => {
    await publish(version + 1);
    for (const [path, ldType, h1re] of [[`/pk/PK001/dich-vu/${SV}`, 'Offer', /./], [`/pk/PK001/bac-si/${DOC}`, 'Physician', /./], [`/pk/PK001/tin/${NEWS}`, 'NewsArticle', /Ưu đãi khám PK9/]]) {
      const r = await raw(path);
      must(r.status === 200, `${path}: HTTP ${r.status}`);
      must(/<div class="sx-ssr">/.test(r.text) && /application\/ld\+json/.test(r.text) && r.text.includes(ldType), `${path}: thiếu nội dung dựng sẵn / JSON-LD ${ldType}`);
      await publicPage(path);
      must(h1re.test(await B.text('.sx-main h1, .sx-main h2')), `${path}: tiêu đề: ` + (await B.text('.sx-main h1, .sx-main h2')));
      await shot('pk9' + path.replace('/pk/PK001', '').replace(/[^a-z0-9]+/g, '-') + '-1280');
    }
    must(/Ưu đãi khám PK9/.test(await B.ev('document.title')), 'tiêu đề tab tin: ' + (await B.ev('document.title')));
    const home = await raw('/pk/PK001');
    must(home.text.includes('<title>Phòng khám Mẫu PK9 - khám gần nhà</title>') && home.text.includes('google-site-verification" content="abcd1234EFGH_-pk9xyz"'), 'trang chủ thiếu tiêu đề SEO / mã Google');
    must(!(await raw(`/pk/PK001/dich-vu/${SV}`)).text.includes('google-site-verification'), 'mã Google chỉ ở trang chủ');
    must(/<loc>[^<]*\/pk\/PK001\/tin\/uu-dai-pk9<\/loc>/.test((await raw('/sitemap.xml')).text), 'sitemap thiếu trang tin');
    await publicPage('/pk/PK001');
    const links = await B.ev("[...document.querySelectorAll('main a')].map((a) => a.getAttribute('href'))");
    must(links.includes(`/pk/PK001/tin/${NEWS}`) && links.includes(`/pk/PK001/bac-si/${DOC}`), 'trang chủ phải liên kết tới trang con: ' + links.filter((x) => /pk\/PK001\/(tin|bac-si)/.test(x)).join(','));
    return 'ok';
  });

  await step('điện thoại 390 px: ba trang con không tràn ngang', async () => {
    await B.viewport(PHONE);
    for (const path of [`/pk/PK001/dich-vu/${SV}`, `/pk/PK001/bac-si/${DOC}`, `/pk/PK001/tin/${NEWS}`]) {
      await publicPage(path);
      const w = await B.ev('({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })');
      must(w.sw <= w.cw + 1, `${path}: tràn ngang ${w.sw} > ${w.cw}`);
      await shot('pk9' + path.replace('/pk/PK001', '').replace(/[^a-z0-9]+/g, '-') + '-390');
    }
    return 'ok';
  });

  await step('đổi slug dịch vụ: địa chỉ cũ chuyển hướng 301 sang địa chỉ mới', async () => {
    await B.viewport(DESKTOP);
    await login('chu_pk');
    await openEditor();
    await tab('Dịch vụ');
    await B.ev(`(() => { const d = document.querySelector('[data-service] [data-f="slug"]'); return !!d; })()`).then(async (open) => { if (!open) { await B.ev("document.querySelector('[data-service] summary').click()"); await sleep(200); } });
    const idOf = await B.ev("(() => { const el = [...document.querySelectorAll('[data-service]')].find((d) => d.querySelector('summary').textContent.includes('" + SV + "')); return el ? el.getAttribute('data-service') : null; })()");
    must(idOf, 'không thấy dịch vụ có slug ' + SV);
    const sel = `[data-service="${idOf}"]`;
    await B.ev(`(() => { const d = document.querySelector('${sel}'); if (!d.open) d.querySelector('summary').click(); })()`);
    await sleep(200);
    await B.type(`${sel} [data-f="slug"]`, SV + '-moi');
    await save();
    await publish(version + 2);
    const r = await raw(`/pk/PK001/dich-vu/${SV}`);
    must(r.redirected && r.status === 200 && r.url.endsWith(`/pk/PK001/dich-vu/${SV}-moi`), 'địa chỉ cũ phải chuyển sang địa chỉ mới: ' + r.url);
    const head = await B.ev(`fetch(${JSON.stringify(`/pk/PK001/dich-vu/${SV}`)}, { redirect: 'manual' }).then((x) => x.type)`);
    must(head === 'opaqueredirect', 'phải là chuyển hướng (301), nhận ' + head);
    await publicPage(`/pk/PK001/dich-vu/${SV}`);
    must(/-moi$/.test(await B.ev('location.pathname')), 'trình duyệt không ở địa chỉ mới');
    await shot('pk9-301-dia-chi-moi');
    must((await raw('/pk/PK001/dich-vu/khong-co-pk9')).status === 404, 'slug lạ phải 404');
    await sleep(300); B.clearIssues();
    return 'ok';
  });
};
