// Trang HTML dựng sẵn của /phan-mem/* (Đợt 9, nhóm PM): meta + body + JSON-LD cho từng trang, và danh sách sitemap.
// Dùng bởi platform/modules/marketing.js. Mọi chữ chèn vào HTML đều thoát (esc) hoặc đi qua core/md.js.
const md = require('../../../core/md');
const { ssrPage, crumbsLd, esc, clip } = require('../../../core/site-html');
const spec = require('./spec');
const needs = require('./needs');
const faq = require('./faq');
const solutions = require('./solutions');
const TEXT = { ...require('./features-a'), ...require('./features-b'), ...require('./features-c') };

const BASE = '/phan-mem';
const HOME = '/';   // trang giới thiệu ở gốc; trang con ở /phan-mem/...
const NAV = [
  { href: HOME, label: 'Giới thiệu' }, { href: BASE + '/tinh-nang', label: 'Tính năng' }, { href: BASE + '/giai-phap', label: 'Giải pháp' },
  { href: BASE + '/bang-gia', label: 'Bảng giá' }, { href: BASE + '/bai-viet', label: 'Bài viết' }, { href: '/huong-dan', label: 'Hướng dẫn' }, { href: BASE + '/dung-thu', label: 'Dùng thử' },
  { href: '/quan-ly', label: 'Phòng khám đăng nhập' }, { href: '/app', label: 'Bệnh nhân đăng nhập' },
];
const FOOT = [
  { href: BASE + '/hoi-dap', label: 'Hỏi đáp' }, { href: '/huong-dan', label: 'Hướng dẫn' }, { href: BASE + '/dieu-khoan', label: 'Điều khoản sử dụng' },
  { href: BASE + '/bao-mat', label: 'Chính sách dữ liệu cá nhân' }, { href: '/tai-app', label: 'Tải app người bệnh' },
];
const SITE_DESC = 'Phần mềm quản lý phòng khám nhiều cơ sở: tiếp đón, đặt lịch, khám bệnh, kê đơn, xét nghiệm, chẩn đoán hình ảnh, nhà thuốc, thu ngân, app cho người bệnh, nhân viên và đối tác.';

const PAGES = {
  '': { title: 'Bonedoc - Phần mềm quản lý phòng khám nhiều cơ sở', description: 'Phần mềm quản lý phòng khám nhiều cơ sở: tiếp đón, đặt lịch, khám bệnh, kê đơn, xét nghiệm, chẩn đoán hình ảnh, nhà thuốc, thu ngân, BHYT, hóa đơn điện tử, app cho người bệnh và nhân viên.' },
  'tinh-nang': { title: 'Tính năng phần mềm quản lý phòng khám - Bonedoc', description: 'Các nhóm tính năng của Bonedoc: tiếp đón, khám bệnh, xét nghiệm, kho thuốc, thu phí, nhân sự, chăm sóc khách hàng, giao thuốc, app và cổng đối tác.' },
  'giai-phap': { title: 'Giải pháp theo loại phòng khám - Bonedoc', description: 'Bonedoc cho phòng khám đa khoa, chuyên khoa, nha khoa, chẩn đoán hình ảnh, chuỗi nhiều chi nhánh và phòng khám có nhà thuốc, giao thuốc.' },
  'bang-gia': { title: 'Bảng giá phần mềm quản lý phòng khám - Bonedoc', description: 'Các gói thuê bao Bonedoc: tính năng, số khu vực, số tài khoản và giá theo tháng, theo năm. Có gói dùng thử.' },
  'dung-thu': { title: 'Đăng ký dùng thử Bonedoc', description: 'Để lại thông tin để dùng thử phần mềm quản lý phòng khám Bonedoc. Chúng tôi liên hệ lại và tạo phòng khám dùng thử cho bạn.' },
  'hoi-dap': { title: 'Hỏi đáp về phần mềm quản lý phòng khám - Bonedoc', description: 'Câu hỏi thường gặp về Bonedoc: dữ liệu lưu thế nào, dùng thử, gửi SMS và email, hóa đơn điện tử, BHYT, chẩn đoán hình ảnh, bảo vệ dữ liệu cá nhân.' },
  'bai-viet': { title: 'Bài viết - Bonedoc', description: 'Bài viết về quản lý phòng khám và cách dùng phần mềm Bonedoc.' },
  'bao-mat': { title: 'Chính sách xử lý dữ liệu cá nhân - Bonedoc', description: 'Bonedoc thu thập, dùng và lưu dữ liệu cá nhân từ biểu mẫu đăng ký dùng thử như thế nào. Bản nháp, chờ luật sư duyệt.' },
  'dieu-khoan': { title: 'Điều khoản sử dụng - Bonedoc', description: 'Điều khoản sử dụng trang web và dịch vụ dùng thử Bonedoc. Bản nháp, chờ luật sư duyệt.' },
};

// Ảnh chia sẻ (og:image) tự dựng: /site/og/<tên>.png (scripts/build-site-images.js, chữ trên ảnh ở OG). Bài viết không có ảnh bìa dùng ảnh 'bai-viet'.
const OG_FILE = { '': 'trang-chu', 'tinh-nang': 'tinh-nang', 'giai-phap': 'giai-phap', 'bang-gia': 'bang-gia', 'dung-thu': 'dung-thu', 'hoi-dap': 'hoi-dap', 'bai-viet': 'bai-viet', 'bao-mat': 'phap-ly', 'dieu-khoan': 'phap-ly' };
const ogOf = (key) => `/site/og/${OG_FILE[key] || 'trang-chu'}.png`;
// Ảnh chụp màn hình thật (dữ liệu mẫu) ở trang chủ: [tệp, tên, chữ thay thế]. Khớp web/src/site/software/art.jsx (SHOTS).
const SHOTS = [
  ['tiep-don', 'Tiếp đón', 'Màn hình tiếp đón của Bonedoc: danh sách lịch hẹn và hàng chờ trong ngày của phòng khám'],
  ['kham-benh', 'Khám bệnh', 'Màn hình khám bệnh của bác sĩ trên Bonedoc: hàng chờ khám, hồ sơ bệnh án và đơn thuốc'],
  ['thu-ngan', 'Thu ngân', 'Màn hình thu ngân của Bonedoc: phiếu thu, dịch vụ đã dùng và các hình thức thanh toán'],
  ['kho-thuoc', 'Kho thuốc', 'Màn hình kho thuốc của Bonedoc: tồn kho, hạn dùng và cảnh báo sắp hết thuốc'],
  ['bao-cao', 'Báo cáo', 'Màn hình báo cáo của Bonedoc: doanh thu, lượt khám và biểu đồ theo thời gian'],
];

const link = (href, label) => `<a href="${esc(href)}">${esc(label)}</a>`;
const ul = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const vnDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const wrap = ({ crumbs = [], h1, lead, html }) => ssrPage({ brand: 'Bonedoc', home: HOME, nav: NAV, crumbs: [['Bonedoc', HOME], ...crumbs], h1, lead, html, foot: FOOT });

const groupOf = (slug) => spec.bySlug.get(slug);
const textOf = (slug) => TEXT[slug] || null;
const solutionOf = (slug) => solutions.find((s) => s.slug === slug) || null;

// Danh sách tính năng của một nhóm, dạng HTML (done: tên; done có điều kiện bên ngoài hoặc partial: thêm câu "cần đăng ký...").
function featureList(slug) {
  return ul(spec.featuresOf(slug).map((f) => {
    const n = needs[f.id];
    if (f.status === 'partial') return `${esc(f.name)}. <em>Một phần:</em> ${esc(n || 'đang hoàn thiện')}`;
    return n ? `${esc(f.name)}. <em>Lưu ý:</em> ${esc(n)}` : esc(f.name);
  }));
}
const groupCounts = (slug) => {
  const fs = spec.featuresOf(slug);
  return { total: fs.length, partial: fs.filter((f) => f.status === 'partial' || needs[f.id]).length };
};

// factory: { publicPlans(), company() -> {name, tax_code, address, phone, email} (giá trị rỗng = null), blog() -> pctx.services.blog | undefined, consentVersion(), retentionDays() }
function createPages(deps) {
  const blog = () => deps.blog?.();

  const orgLd = () => {
    const c = deps.company();
    if (!c.name || !c.tax_code) return null;
    return { '@context': 'https://schema.org', '@type': 'Organization', name: c.name, taxID: c.tax_code, ...(c.address ? { address: c.address } : {}), ...(c.phone ? { telephone: c.phone } : {}), ...(c.email ? { email: c.email } : {}) };
  };
  // Mọi trang: BreadcrumbList + (nếu có) Organization
  const ld = (origin, crumbs, extra = []) => [crumbsLd(origin, [['Bonedoc', HOME], ...crumbs]), ...extra].filter(Boolean);
  const out = (key, origin, crumbs, body, extra = {}, extraLd = []) => ({ ...PAGES[key], image: ogOf(key), ...extra, body, jsonld: ld(origin, crumbs, extraLd) });

  function home(origin) {
    const groups = spec.GROUPS.map((g) => link(`${BASE}/tinh-nang/${g.slug}`, g.name));
    const sols = solutions.map((s) => link(`${BASE}/giai-phap/${s.slug}`, s.name));
    const pics = `<p><img src="/site/img/hero.svg" width="640" height="400" fetchpriority="high" decoding="async" alt="Bonedoc trên máy tính và điện thoại: bảng điều khiển phòng khám cho nhân viên và app đặt khám cho người bệnh"></p>`;
    const shots = `<h2>Xem phần mềm làm việc</h2><p>Ảnh chụp từ bản dùng thử, dữ liệu mẫu.</p>` + SHOTS.map(([id, name, alt]) => `<figure><img src="/site/img/${id}-640.webp" srcset="/site/img/${id}-640.webp 640w, /site/img/${id}-1280.webp 1280w" sizes="(min-width: 900px) 360px, 100vw" width="640" height="400" loading="lazy" decoding="async" alt="${esc(alt)}"><figcaption>${esc(name)}</figcaption></figure>`).join('');
    const html = pics + shots + `<h2>Phần mềm có những gì</h2><p>Các phần việc chính của một phòng khám, dùng chung dữ liệu. Xem chi tiết từng nhóm:</p>${ul(groups)}`
      + `<h2>Giải pháp theo loại phòng khám</h2>${ul(sols)}`
      + `<h2>Bắt đầu</h2><p>${link(BASE + '/dung-thu', 'Đăng ký dùng thử 30 ngày')}, không cần thẻ thanh toán. Xem ${link(BASE + '/bang-gia', 'bảng giá')}, ${link(BASE + '/hoi-dap', 'hỏi đáp')} hoặc ${link('/huong-dan', 'hướng dẫn sử dụng')}.</p>`
      + `<p>Phần cần đăng ký với nhà cung cấp bên ngoài (SMS brandname, hóa đơn điện tử, cổng giám định BHYT, chữ ký số...) được ghi rõ ở từng nhóm tính năng.</p>`;
    // Giá các gói đang bán (nếu có) -> offers; ảnh chụp màn hình và ảnh chia sẻ là ảnh tự dựng
    let plans = [];
    try { plans = deps.publicPlans().plans.filter((p) => Number(p.price_month) > 0); } catch { plans = []; }
    const app = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Bonedoc', applicationCategory: 'HealthApplication', operatingSystem: 'Web, Android, iOS (PWA)', description: PAGES[''].description, inLanguage: 'vi',
      ...(origin ? { url: origin + HOME, image: origin + ogOf(''), screenshot: SHOTS.map(([id, , alt]) => ({ '@type': 'ImageObject', contentUrl: `${origin}/site/img/${id}-1280.webp`, caption: alt, width: 1280, height: 800 })) } : {}),
      ...(plans.length ? { offers: plans.map((p) => ({ '@type': 'Offer', name: p.name, price: String(Math.round(Number(p.price_month))), priceCurrency: 'VND', ...(origin ? { url: origin + BASE + '/bang-gia' } : {}) })) } : {}) };
    return out('', origin, [], wrap({ h1: 'Phần mềm quản lý phòng khám nhiều cơ sở', lead: SITE_DESC, html }), {}, [app, orgLd()]);
  }

  function featuresIndex(origin) {
    const html = ul(spec.GROUPS.map((g) => {
      const t = textOf(g.slug);
      return `${link(`${BASE}/tinh-nang/${g.slug}`, g.name)}${t ? ': ' + esc(clip(t.description, 160)) : ''}`;
    })) + `<p>${link(BASE + '/giai-phap', 'Xem giải pháp theo loại phòng khám')} · ${link(BASE + '/bang-gia', 'Bảng giá')} · ${link(BASE + '/dung-thu', 'Dùng thử')}</p>`;
    return out('tinh-nang', origin, [['Tính năng', BASE + '/tinh-nang']], wrap({ crumbs: [['Tính năng', BASE + '/tinh-nang']], h1: 'Tính năng phần mềm quản lý phòng khám', lead: 'Các nhóm tính năng của Bonedoc, lấy theo đúng những gì phần mềm đang có. Phần chạy mô phỏng hoặc cần đăng ký với nhà cung cấp được ghi rõ.', html }));
  }

  function feature(origin, slug) {
    const g = groupOf(slug), t = textOf(slug);
    if (!g) return null;
    const pg = BASE + '/tinh-nang/' + slug, c = groupCounts(slug);
    const intro = t ? md.render(t.intro, { idPrefix: 'f' }).html : `<p>${esc(g.name)}.</p>`;
    const rel = g.related.map((s) => groupOf(s)).filter(Boolean).map((r) => link(`${BASE}/tinh-nang/${r.slug}`, r.name));
    const html = intro + `<h2>Tính năng trong nhóm</h2>${featureList(slug)}`
      + (c.partial ? '<p><em>Ghi chú:</em> tính năng ghi "Một phần" hoặc "Lưu ý" chạy được ở chế độ mô phỏng hoặc đang hoàn thiện; kết nối thật cần đăng ký với nhà cung cấp hoặc cơ quan liên quan.</p>' : '')
      + `<h2>Xem thêm</h2>${ul([...rel, link(BASE + '/bang-gia', 'Bảng giá'), link(BASE + '/dung-thu', 'Đăng ký dùng thử'), link(BASE + '/tinh-nang', 'Tất cả nhóm tính năng')])}`;
    const crumbs = [['Tính năng', BASE + '/tinh-nang'], [g.name, pg]];
    return { title: t?.title || `${g.name} - Bonedoc`, description: t?.description || `${g.name} trong phần mềm quản lý phòng khám Bonedoc.`, image: ogOf('tinh-nang'),
      body: wrap({ crumbs, h1: g.name, html }), jsonld: ld(origin, crumbs) };
  }

  function solutionsIndex(origin) {
    const html = ul(solutions.map((s) => `${link(`${BASE}/giai-phap/${s.slug}`, s.name)}: ${esc(clip(s.description, 160))}`)) + `<p>${link(BASE + '/tinh-nang', 'Xem các nhóm tính năng')} · ${link(BASE + '/dung-thu', 'Dùng thử')}</p>`;
    return out('giai-phap', origin, [['Giải pháp', BASE + '/giai-phap']], wrap({ crumbs: [['Giải pháp', BASE + '/giai-phap']], h1: 'Giải pháp theo loại phòng khám', lead: 'Cùng một phần mềm, chọn các nhóm tính năng phù hợp với cách phòng khám bạn làm việc.', html }));
  }

  function solution(origin, slug) {
    const s = solutionOf(slug);
    if (!s) return null;
    const groups = s.groups.map((x) => groupOf(x)).filter(Boolean);
    const html = md.render(s.intro, { idPrefix: 's' }).html
      + `<h2>Phần mềm có gì cho ${esc(s.name.toLowerCase())}</h2>${ul(s.bullets.map(esc))}`
      + `<h2>Nhóm tính năng liên quan</h2>${ul(groups.map((g) => link(`${BASE}/tinh-nang/${g.slug}`, g.name)))}`
      + `<p>${link(BASE + '/bang-gia', 'Bảng giá')} · ${link(BASE + '/dung-thu', 'Đăng ký dùng thử')} · ${link(BASE + '/giai-phap', 'Các giải pháp khác')}</p>`;
    const crumbs = [['Giải pháp', BASE + '/giai-phap'], [s.name, `${BASE}/giai-phap/${s.slug}`]];
    return { title: s.title, description: s.description, image: ogOf('giai-phap'), body: wrap({ crumbs, h1: s.name, html }), jsonld: ld(origin, crumbs) };
  }

  function faqPage(origin) {
    const html = faq.map((f) => `<h2>${esc(f.q)}</h2><p>${esc(f.a)}</p>`).join('')
      + `<p>Chưa thấy câu trả lời? ${link(BASE + '/dung-thu', 'Để lại thông tin')} để chúng tôi liên hệ. Xem thêm ${link(BASE + '/tinh-nang', 'tính năng')} và ${link('/huong-dan', 'hướng dẫn sử dụng')}.</p>`;
    const qld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
    return out('hoi-dap', origin, [['Hỏi đáp', BASE + '/hoi-dap']], wrap({ crumbs: [['Hỏi đáp', BASE + '/hoi-dap']], h1: 'Hỏi đáp về Bonedoc', lead: 'Câu trả lời theo đúng những gì phần mềm đang làm được. Phần cần đăng ký với nhà cung cấp được ghi rõ.', html }), {}, [qld]);
  }

  function pricing(origin) {
    const plans = deps.publicPlans().plans;
    const money = (n) => (Number(n) || 0).toLocaleString('vi-VN') + ' đ';
    const html = (plans.length ? ul(plans.map((p) => `<b>${esc(p.name)}</b>: ${p.price_month ? esc(money(p.price_month)) + ' / tháng' : 'liên hệ'}${p.price_year ? `, hoặc ${esc(money(p.price_year))} / năm` : ''}. `
      + `${p.max_regions == null ? 'Không giới hạn' : esc(p.max_regions)} khu vực, ${p.max_users == null ? 'không giới hạn' : esc(p.max_users)} tài khoản nhân viên. Tính năng: ${esc(p.features.map((f) => f.label).join(', '))}.`))
      : '<p>Bảng giá đang được cập nhật. Vui lòng để lại thông tin, chúng tôi sẽ báo giá.</p>')
      + `<p>Giá tham khảo, tính bằng đồng Việt Nam. Thuế, phí đi kèm (nếu có) và điều kiện cụ thể ghi trong hợp đồng và hóa đơn. ${link(BASE + '/dung-thu', 'Đăng ký dùng thử')} · ${link(BASE + '/hoi-dap', 'Hỏi đáp')} · ${link(BASE + '/tinh-nang', 'Tính năng')}.</p>`;
    return out('bang-gia', origin, [['Bảng giá', BASE + '/bang-gia']], wrap({ crumbs: [['Bảng giá', BASE + '/bang-gia']], h1: 'Bảng giá', lead: 'Thuê bao theo tháng hoặc theo năm. Có thể dùng thử trước.', html }));
  }

  function trial(origin) {
    const html = `<p>Dùng thử miễn phí ${30} ngày, không cần thẻ thanh toán. Bạn để lại họ tên, số điện thoại, email và tên phòng khám; chúng tôi liên hệ lại và tạo phòng khám dùng thử.</p>`
      + `<p>Xem ${link(BASE + '/bao-mat', 'chính sách xử lý dữ liệu cá nhân')} và ${link(BASE + '/dieu-khoan', 'điều khoản sử dụng')} (bản nháp) trước khi gửi. Muốn biết thêm: ${link(BASE + '/tinh-nang', 'tính năng')}, ${link(BASE + '/bang-gia', 'bảng giá')}, ${link(BASE + '/hoi-dap', 'hỏi đáp')}.</p>`;
    return out('dung-thu', origin, [['Dùng thử', BASE + '/dung-thu']], wrap({ crumbs: [['Dùng thử', BASE + '/dung-thu']], h1: 'Đăng ký dùng thử Bonedoc', lead: 'Điền biểu mẫu ngắn, chúng tôi liên hệ lại để tạo phòng khám dùng thử cho bạn.', html }));
  }

  function privacy(origin) {
    const days = deps.retentionDays(), c = deps.company();
    const html = '<p>Bản nháp, chờ luật sư duyệt. Trang này giải thích cách xử lý thông tin bạn gửi qua biểu mẫu đăng ký dùng thử. Dữ liệu người bệnh nằm trong phần mềm do từng phòng khám quản lý và không thuộc phạm vi trang này.</p>'
      + ul(['Thu thập: họ tên, số điện thoại, email, tên phòng khám, tỉnh/thành, số cơ sở, lời nhắn (nếu có), thời điểm đồng ý.', 'Mục đích: liên hệ lại, tư vấn và tạo phòng khám dùng thử.',
        'Cơ sở xử lý: sự đồng ý của bạn; bạn có thể rút lại bất kỳ lúc nào.', 'Lưu trữ: thông tin liên hệ được mã hóa khi lưu.',
        `Thời hạn: nếu không trở thành khách hàng, đăng ký tự xóa sau ${days} ngày.`, 'Quyền của bạn: xem, sửa, xóa, hạn chế xử lý hoặc rút lại đồng ý.'].map(esc))
      + (c.name ? `<p>Đơn vị: ${esc(c.name)}${c.email ? '. Email: ' + esc(c.email) : ''}.</p>` : '<p>Thông tin đơn vị đang cập nhật.</p>')
      + `<p>Xem thêm ${link(BASE + '/dieu-khoan', 'điều khoản sử dụng')} và ${link(BASE + '/hoi-dap', 'hỏi đáp')}.</p>`;
    return out('bao-mat', origin, [['Chính sách dữ liệu', BASE + '/bao-mat']], wrap({ crumbs: [['Chính sách dữ liệu', BASE + '/bao-mat']], h1: 'Chính sách xử lý dữ liệu cá nhân', html }));
  }
  function terms(origin) {
    const html = '<p>Bản nháp, chờ luật sư duyệt. Điều khoản áp dụng cho việc dùng trang web Bonedoc và dịch vụ dùng thử phần mềm quản lý phòng khám.</p>'
      + ul(['Dịch vụ: phần mềm cung cấp theo hình thức thuê bao qua mạng; dùng thử kéo dài 30 ngày kể từ ngày tạo phòng khám dùng thử.', 'Đăng ký: cung cấp thông tin đúng; gửi biểu mẫu chưa tạo hợp đồng.',
        'Dữ liệu: nên dùng dữ liệu thử; dữ liệu người bệnh thật do phòng khám chịu trách nhiệm.', 'Giá: bảng giá là giá tham khảo; giá cuối cùng ghi trong hợp đồng và hóa đơn.',
        'Trách nhiệm chuyên môn: mọi quyết định khám bệnh, chữa bệnh do người hành nghề có chứng chỉ chịu trách nhiệm.', 'Chấm dứt: bạn có thể dừng dùng thử bất kỳ lúc nào và được xuất dữ liệu của mình.'].map(esc))
      + `<p>Xem thêm ${link(BASE + '/bao-mat', 'chính sách xử lý dữ liệu cá nhân')} và ${link(BASE + '/bang-gia', 'bảng giá')}.</p>`;
    return out('dieu-khoan', origin, [['Điều khoản sử dụng', BASE + '/dieu-khoan']], wrap({ crumbs: [['Điều khoản sử dụng', BASE + '/dieu-khoan']], h1: 'Điều khoản sử dụng', html }));
  }

  function blogIndex(origin) {
    const posts = blog()?.list(30) || [];
    const html = (posts.length
      ? ul(posts.map((p) => `${link(`${BASE}/bai-viet/${p.slug}`, p.title)}${p.published_at ? ' (' + esc(vnDate(p.published_at)) + ')' : ''}${p.description ? ': ' + esc(clip(p.description, 160)) : ''}`))
      : '<p>Chưa có bài viết nào.</p>')
      + `<p>${link(BASE + '/tinh-nang', 'Tính năng')} · ${link(BASE + '/hoi-dap', 'Hỏi đáp')} · ${link('/huong-dan', 'Hướng dẫn sử dụng')}</p>`;
    return out('bai-viet', origin, [['Bài viết', BASE + '/bai-viet']], wrap({ crumbs: [['Bài viết', BASE + '/bai-viet']], h1: 'Bài viết', lead: 'Bài viết về quản lý phòng khám và cách dùng Bonedoc.', html }));
  }

  function post(origin, slug) {
    const r = blog()?.resolve(slug);
    if (!r) return null;
    if (r.redirect) return { title: 'Bài viết đã đổi địa chỉ - Bonedoc', redirect: `${BASE}/bai-viet/${r.redirect}` };
    const p = r.post, pg = `${BASE}/bai-viet/${p.slug}`;
    const crumbs = [['Bài viết', BASE + '/bai-viet'], [p.title, pg]];
    const html = `<p class="sx-ssr-lead">${p.published_at ? 'Đăng ngày ' + esc(vnDate(p.published_at)) : ''}${p.modified_at && vnDate(p.modified_at) !== vnDate(p.published_at) ? ', cập nhật ' + esc(vnDate(p.modified_at)) : ''}.</p>`
      + (p.cover_url ? `<p><img src="${esc(p.cover_url)}" alt="${esc(p.title)}" loading="lazy" decoding="async"></p>` : '')
      + `<div class="sx-md">${p.html}</div>`
      + `<h2>Xem thêm</h2>${ul([link(BASE + '/bai-viet', 'Tất cả bài viết'), link(BASE + '/tinh-nang', 'Tính năng phần mềm'), link(BASE + '/dung-thu', 'Đăng ký dùng thử')])}`;
    const company = deps.company();
    const publisher = { '@type': 'Organization', name: company.name || 'Bonedoc' };
    const bp = { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: clip(p.title, 110), description: p.description, datePublished: p.published_at, dateModified: p.modified_at || p.published_at,
      author: publisher, publisher, inLanguage: 'vi', ...(origin ? { mainEntityOfPage: origin + pg } : {}), ...(origin ? { image: origin + (p.cover_url || ogOf('bai-viet')) } : {}) };
    return { title: clip(p.seo_title || `${p.title} - Bonedoc`, 120), description: p.description, image: p.cover_url || ogOf('bai-viet'), ogType: 'article', published: p.published_at, modified: p.modified_at || p.published_at,
      body: wrap({ crumbs, h1: p.title, html }), jsonld: ld(origin, crumbs, [bp]) };
  }

  function meta({ page, sub, origin }) {
    switch (page) {
      case '': return sub ? null : home(origin);
      case 'tinh-nang': return sub ? feature(origin, sub) : featuresIndex(origin);
      case 'giai-phap': return sub ? solution(origin, sub) : solutionsIndex(origin);
      case 'bai-viet': return sub ? post(origin, sub) : blogIndex(origin);
      case 'bang-gia': return sub ? null : pricing(origin);
      case 'dung-thu': return sub ? null : trial(origin);
      case 'hoi-dap': return sub ? null : faqPage(origin);
      case 'bao-mat': return sub ? null : privacy(origin);
      case 'dieu-khoan': return sub ? null : terms(origin);
      default: return null;
    }
  }

  function urls() {
    // Mỗi trang kèm ảnh chia sẻ (sitemap ảnh); trang chủ thêm ảnh chụp màn hình
    const u = [{ loc: HOME, image: ogOf('') }, ...Object.keys(PAGES).filter(Boolean).map((k) => ({ loc: `${BASE}/${k}`, image: ogOf(k) }))];
    for (const g of spec.GROUPS) u.push({ loc: `${BASE}/tinh-nang/${g.slug}`, image: ogOf('tinh-nang') });
    for (const s of solutions) u.push({ loc: `${BASE}/giai-phap/${s.slug}`, image: ogOf('giai-phap') });
    for (const p of blog()?.sitemap() || []) u.push({ loc: `${BASE}/bai-viet/${p.slug}`, lastmod: p.lastmod });
    return u;
  }

  // Dữ liệu cho giao diện React (API công khai /api/platform/public/software/*): cùng nguồn với trang dựng sẵn.
  const api = {
    features: () => ({ groups: spec.GROUPS.map((g) => ({ slug: g.slug, name: g.name, description: textOf(g.slug)?.description || '', count: spec.featuresOf(g.slug).length })) }),
    feature(slug) {
      const g = groupOf(slug), t = textOf(slug);
      if (!g) return null;
      const fs = spec.featuresOf(slug);
      return { slug, name: g.name, title: t?.title || `${g.name} - Bonedoc`, description: t?.description || '', html: t ? md.render(t.intro, { idPrefix: 'f' }).html : '',
        features: fs.map((f) => ({ name: f.name, partial: f.status === 'partial', note: needs[f.id] || (f.status === 'partial' ? 'Đang hoàn thiện' : null) })),
        related: g.related.map((s) => groupOf(s)).filter(Boolean).map((r) => ({ slug: r.slug, name: r.name })) };
    },
    solutions: () => ({ items: solutions.map((s) => ({ slug: s.slug, name: s.name, description: s.description })) }),
    solution(slug) {
      const s = solutionOf(slug);
      if (!s) return null;
      return { slug: s.slug, name: s.name, title: s.title, description: s.description, html: md.render(s.intro, { idPrefix: 's' }).html, bullets: s.bullets,
        groups: s.groups.map((x) => groupOf(x)).filter(Boolean).map((g) => ({ slug: g.slug, name: g.name })) };
    },
    faq: () => ({ items: faq.map((f) => ({ q: f.q, a: f.a })) }),
  };

  return { meta, urls, PAGES, api };
}

module.exports = { createPages, PAGES };
