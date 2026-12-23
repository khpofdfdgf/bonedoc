// Kịch bản nhóm PM (Đợt 9): trang phần mềm mới (tính năng, giải pháp, hỏi đáp, bài viết) ở máy tính và 390 px,
// và vòng đời bài viết: admin soạn -> tải ảnh -> xuất bản -> xem công khai -> đổi địa chỉ -> địa chỉ cũ chuyển hướng -> gỡ -> 404.
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES -ErrorAction SilentlyContinue
//   node scripts/ui-check.js --build --entries platform,site --users none --flow scripts/ui-flows/pm9.js --out "$env:KIROCREW_SCRATCH\pm-pm9"
// Bước thất bại: ném lỗi.
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';   // PNG 1x1

module.exports = async ({ B, base, pw, step, shot }) => {
  const noOverflow = async () => {
    const o = await B.ev('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    if (o > 1) throw new Error('trang tràn ngang ' + o + 'px');
  };
  const open = async (url, sel) => {
    await B.goto(base + url);
    if (!(await B.waitFor(`document.querySelector(${JSON.stringify(sel)})`, 15000))) throw new Error(url + ': không thấy ' + sel);
    await B.settle(3000);
  };
  const h1s = () => B.ev("document.querySelectorAll('h1').length");
  // Hỏi bằng Node (không qua trình duyệt, để trang 404 cố ý không bị tính là lỗi console): { status, location, noindex }
  const hit = async (u) => { const r = await fetch(base + u, { redirect: 'manual' }); const html = await r.text(); return { status: r.status, location: r.headers.get('location'), noindex: /<meta name="robots" content="noindex">/.test(html) }; };

  for (const [name, view] of [['may-tinh', { w: 1280, h: 860, mobile: false }], ['390', { w: 390, h: 844, mobile: true }]]) {
    await B.viewport(view);
    await step(`[${name}] đầu trang có Giới thiệu, Tính năng, Giải pháp, Bảng giá, Bài viết, Hướng dẫn, Dùng thử; chân trang có Hỏi đáp, Hướng dẫn`, async () => {
      await open('/phan-mem', '.sx-head');
      if (view.mobile) await B.click('.sx-menu-btn');
      const nav = await B.ev("[...document.querySelectorAll('.sx-nav a')].map((a) => a.textContent.trim() + '=' + a.getAttribute('href')).join('|')");
      for (const want of ['Giới thiệu=/', 'Tính năng=/phan-mem/tinh-nang', 'Giải pháp=/phan-mem/giai-phap', 'Bảng giá=/phan-mem/bang-gia', 'Bài viết=/phan-mem/bai-viet', 'Hướng dẫn=/huong-dan', 'Dùng thử=/phan-mem/dung-thu'])
        if (!nav.includes(want)) throw new Error('thiếu mục menu ' + want + ': ' + nav);
      // dải đăng nhập trên đầu trang: phòng khám -> /quan-ly, bệnh nhân -> /app (thấy ngay, không cần mở menu)
      const top = await B.ev("[...document.querySelectorAll('.sx-top a')].map((a) => a.textContent.trim() + '=' + a.getAttribute('href') + (a.getBoundingClientRect().width > 0 ? '' : '(ẩn)')).join('|')");
      if (top !== 'Phòng khám=/quan-ly|Bệnh nhân=/app') throw new Error('dải đăng nhập: ' + top);
      const foot = await B.ev("[...document.querySelectorAll('.sx-foot-links a')].map((a) => a.textContent.trim()).join('|')");
      if (!foot.includes('Hỏi đáp') || !foot.includes('Hướng dẫn sử dụng')) throw new Error('chân trang: ' + foot);
      await noOverflow();
      await shot(`${name}-gioi-thieu`);
      return nav;
    });
    await step(`[${name}] /phan-mem/tinh-nang: 14 nhóm; mở một nhóm có lời giới thiệu, danh sách tính năng, ghi chú cần đăng ký`, async () => {
      await open('/phan-mem/tinh-nang', '[data-group]');
      const n = await B.ev("document.querySelectorAll('[data-group]').length");
      if (n !== 14) throw new Error('số nhóm: ' + n);
      if ((await h1s()) > 1) throw new Error('nhiều hơn một h1');
      await noOverflow();
      await shot(`${name}-tinh-nang`);
      await open('/phan-mem/tinh-nang/tin-nhan-sms-email', '.sx-md');
      const t = await B.ev("({ h1: document.querySelector('h1,h2.sx-sec-title').textContent, words: document.querySelector('.sx-md').textContent.split(/\\s+/).length, items: document.querySelectorAll('ul[aria-label=\"Tính năng trong nhóm\"] li').length, need: document.body.textContent.includes('đăng ký') })");
      if (t.words < 250 || t.items < 10 || !t.need) throw new Error('nhóm tin nhắn: ' + JSON.stringify(t));
      await noOverflow();
      await shot(`${name}-tinh-nang-nhom`);
      return JSON.stringify(t);
    });
    await step(`[${name}] giải pháp: danh sách 6 loại và một trang chi tiết; hỏi đáp có 15 câu trở lên`, async () => {
      await open('/phan-mem/giai-phap', '[data-solution]');
      const n = await B.ev("document.querySelectorAll('[data-solution]').length");
      if (n !== 6) throw new Error('số giải pháp: ' + n);
      await open('/phan-mem/giai-phap/nha-khoa', '.sx-md');
      await noOverflow();
      await shot(`${name}-giai-phap-nha-khoa`);
      await open('/phan-mem/hoi-dap', '.sw-qa');
      const q = await B.ev("document.querySelectorAll('.sw-qa').length");
      if (q < 15) throw new Error('số câu hỏi: ' + q);
      await noOverflow();
      await shot(`${name}-hoi-dap`);
      return `${n} giải pháp, ${q} câu hỏi`;
    });
  }

  // ---------- Vòng đời bài viết ----------
  await B.viewport({ w: 1280, h: 860, mobile: false });
  await step('chưa có bài: /phan-mem/bai-viet báo chưa có bài viết', async () => {
    await open('/phan-mem/bai-viet', '.sx-note');
    return B.text('.sx-note');
  });
  await step('admin đăng nhập /platform, mở mục Bài viết, tạo bài nháp qua hộp hỏi tiêu đề', async () => {
    await B.reset();
    await B.goto(base + '/platform');
    await B.waitFor("document.querySelector('#lf #lf_u')");
    await B.type('#lf_u', 'sysadmin'); await B.type('#lf_p', pw); await B.press('Enter');
    await B.waitFor("document.querySelector('#nav button[data-k=\"posts\"]')");
    await B.click('#nav button[data-k="posts"]');
    await B.waitFor("document.querySelector('[data-page=\"posts\"] #po-new')");
    await shot('admin-danh-sach-rong');
    await B.click('#po-new');
    await B.waitFor("document.querySelector('#ask-form')");
    await B.type('#ask-form input, #ask-form textarea', 'Kiểm thử bài viết: đặt lịch & nhắc lịch');
    await B.click('button[form="ask-form"]');
    const ok = await B.waitFor("document.querySelector('#post-editor [name=title]')");
    return ok ? 'đã mở trình soạn' : false;
  });
  let postId;
  await step('soạn bài: mô tả SEO, nội dung Markdown có HTML thô, tải ảnh, chèn ảnh, đặt ảnh bìa, xem trước không chạy HTML', async () => {
    postId = await B.ev("document.querySelector('#post-editor').dataset.id");
    const slug0 = await B.ev("document.querySelector('#post-editor [name=slug]').value");
    if (slug0 !== 'kiem-thu-bai-viet-dat-lich-nhac-lich') throw new Error('slug tự sinh: ' + slug0);
    await B.type('#post-editor [name=description]', 'Bài kiểm thử cho trang bài viết.');
    await B.type('#post-editor [name=body]', '## Mở đầu\n\nĐây là bài **kiểm thử**. <script>window.__xss = 1</script>\n\n- Ý một\n- Ý hai\n');
    // tải ảnh bằng API từ chính trang (cookie phiên admin), rồi tải lại trình soạn
    const up = await B.ev(`fetch('/api/platform/posts/${postId}/media', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify({ data: '${PNG_B64}' }) }).then((r) => r.json())`);
    if (!up.id) throw new Error('tải ảnh: ' + JSON.stringify(up));
    await B.click('#po-save');
    await B.waitFor("document.querySelector('#po-media [data-media]')", 10000);
    await B.click('#po-media [data-media] button:nth-of-type(2)');   // Làm ảnh bìa (tải lại trình soạn)
    await B.waitFor("document.querySelector('#po-media .tag')", 10000);
    await B.click('#po-media [data-media] button:nth-of-type(1)');   // Chèn vào bài (sau khi tải lại, chưa lưu)
    const hasImg = await B.ev("document.querySelector('#post-editor [name=body]').value.includes('![Mô tả ảnh](/api/platform/public/posts/media/')");
    if (!hasImg) throw new Error('không chèn được ảnh vào nội dung');
    await B.click('#po-save');
    await B.settle(1500);
    await B.click('#po-preview');
    if (!(await B.waitFor("document.querySelector('#po-preview-box h2')", 10000))) throw new Error('không có xem trước');
    const xss = await B.ev("({ ran: window.__xss === 1, script: !!document.querySelector('#po-preview-box script'), text: document.querySelector('#po-preview-box').textContent.includes('<script>') })");
    if (xss.ran || xss.script || !xss.text) throw new Error('xem trước không an toàn: ' + JSON.stringify(xss));
    await shot('admin-soan-bai');
    return `bài ${postId}, ảnh ${up.id}`;
  });
  await step('xuất bản: xem công khai có h1, ảnh bìa, BlogPosting; xuất hiện ở danh sách bài viết', async () => {
    await B.click('#po-publish');
    if (!(await B.waitFor("document.querySelector('#po-unpublish')", 10000))) throw new Error('chưa xuất bản được');
    await open('/phan-mem/bai-viet/kiem-thu-bai-viet-dat-lich-nhac-lich', '.sx-md');
    const p = await B.ev("({ h1: (document.querySelector('h1') || document.querySelector('.sx-sec-title')).textContent, img: !!document.querySelector('.sx-md img'), cover: !!document.querySelector('.sw-cover'), ld: [...document.querySelectorAll('script[type=\"application/ld+json\"]')].map((s) => JSON.parse(s.textContent)).flat().map((x) => x['@type']), xss: window.__xss === 1, article: document.querySelector('meta[property=\"og:type\"]').content })");
    if (!p.h1.includes('Kiểm thử bài viết') || !p.img || !p.cover || p.xss || p.article !== 'article' || !p.ld.includes('BlogPosting')) throw new Error('trang bài: ' + JSON.stringify(p));
    await noOverflow();
    await shot('cong-khai-bai-viet');
    await open('/phan-mem/bai-viet', '[data-post]');
    return JSON.stringify(p);
  });
  await step('đổi địa chỉ: địa chỉ cũ chuyển hướng sang địa chỉ mới', async () => {
    await open('/platform', '#nav button[data-k="posts"]');
    await B.click('#nav button[data-k="posts"]');
    await B.waitFor("document.querySelector('#posts-list button[data-act=\"edit\"]')");
    await B.click('#posts-list button[data-act="edit"]');
    await B.waitFor("document.querySelector('#post-editor [name=slug]')");
    await B.type('#post-editor [name=slug]', 'dat-lich-moi');
    await B.click('#po-save');
    await B.waitFor("document.querySelector('#post-editor [name=slug]').value === 'dat-lich-moi' && document.querySelector('#post-editor').textContent.includes('kiem-thu-bai-viet-dat-lich-nhac-lich')", 10000);
    const r = await hit('/phan-mem/bai-viet/kiem-thu-bai-viet-dat-lich-nhac-lich');
    if (r.status !== 301 || r.location !== '/phan-mem/bai-viet/dat-lich-moi') throw new Error('chuyển hướng: ' + JSON.stringify(r));
    await open('/phan-mem/bai-viet/kiem-thu-bai-viet-dat-lich-nhac-lich', '.sx-md');
    const at = await B.ev('location.pathname');
    if (at !== '/phan-mem/bai-viet/dat-lich-moi') throw new Error('trình duyệt không ở địa chỉ mới: ' + at);
    return 'đã chuyển tới ' + at;
  });
  await step('gỡ bài: địa chỉ mới và cũ đều 404, danh sách không còn bài', async () => {
    await open('/platform', '#nav button[data-k="posts"]');
    await B.click('#nav button[data-k="posts"]');
    await B.waitFor("document.querySelector('#posts-list button[data-act=\"edit\"]')");
    await B.click('#posts-list button[data-act="edit"]');
    await B.waitFor("document.querySelector('#po-unpublish')");
    await B.click('#po-unpublish');
    await B.waitFor("document.querySelector('#ask-form, .modal, [role=dialog]')");
    await B.click('button[form="ask-form"]');
    if (!(await B.waitFor("document.querySelector('#po-publish')", 10000))) throw new Error('chưa gỡ được');
    await shot('admin-da-go');
    for (const u of ['/phan-mem/bai-viet/dat-lich-moi', '/phan-mem/bai-viet/kiem-thu-bai-viet-dat-lich-nhac-lich']) {
      const r = await hit(u);
      if (r.status !== 404 || !r.noindex) throw new Error(u + ' -> ' + JSON.stringify(r));
    }
    await open('/phan-mem/bai-viet', '.sx-note');
    return true;
  });
};
