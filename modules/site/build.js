// Dựng dữ liệu công khai của trang web phòng khám từ bản đã xuất bản (hoặc bản nháp khi xem trước) + dữ liệu đang dùng
// (chi nhánh, bảng giá dịch vụ, người hành nghề). Chỉ trả trường công khai: không SĐT/email cá nhân, không tên đăng nhập, không dữ liệu người bệnh.
// Đợt 9: trang con theo slug (dich-vu/<slug>, bac-si/<slug>, tin/<slug>), JSON-LD, nội dung dựng sẵn (body) và sitemap có lastmod.
const crypto = require('node:crypto');
const L = require('./lib');
const md = require('../../core/md');
const { ssrPage, crumbsLd, esc, clip } = require('../../core/site-html');

const hasTable = (db, name) => !!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name);
const nowIso = () => new Date().toISOString();

// Người hành nghề còn hoạt động, không phải đối tác. Dùng cả cho trang công khai và danh sách chọn trong trang soạn.
function liveUser(db, id) {
  return db.get(`SELECT id, full_name, roles, branch_id, practice_license_no, active FROM users
    WHERE id = ? AND active = 1 AND kind <> 'partner' AND (expires_at IS NULL OR expires_at > ?)`, id, nowIso());
}

function titleOf(roles) {
  const list = String(roles || '').split(',');
  return L.TITLE_BY_ROLE.find(([r]) => list.includes(r))?.[1] || '';
}

// Bộ nhớ đệm kết quả dựng Markdown (trang công khai dựng lại mỗi lượt xem): khóa = mã băm nội dung + tiền tố id, tối đa 300 mục (rà soát Đợt 9, A-2).
const mdCache = new Map();
const renderMd = (src, id) => {
  const key = crypto.createHash('sha256').update(String(id) + '\u0000' + String(src)).digest('base64');
  const hit = mdCache.get(key);
  if (hit) { mdCache.delete(key); mdCache.set(key, hit); return hit; }
  const r = md.render(src, { imageOk: () => false, idPrefix: id }), v = { html: r.html, text: r.text };
  mdCache.set(key, v);
  if (mdCache.size > 300) mdCache.delete(mdCache.keys().next().value);
  return v;
};

// Bảng giá: dịch vụ đang dùng, trừ nhóm / dịch vụ bị ẩn. -> [{ key, label, items: [{ id, name, price, slug, intro_html, meta_title, meta_desc }] }]
function servicesOf(db, content) {
  const hideCat = new Set(content.services.hide_categories), hideId = new Set(content.services.hide_ids);
  const rows = db.all('SELECT id, name, category, price FROM services WHERE active = 1 ORDER BY category, name');
  const groups = new Map();
  for (const s of rows) {
    const cat = s.category || 'other';
    if (hideCat.has(cat) || hideId.has(s.id)) continue;
    if (!groups.has(cat)) groups.set(cat, { key: cat, label: L.CATEGORY_VI[cat] || 'Dịch vụ khác', items: [] });
    const m = content.services.meta[s.id] || {};
    groups.get(cat).items.push({ id: s.id, name: s.name, price: s.price, slug: m.slug || null, intro_html: m.intro ? renderMd(m.intro, 'dv' + s.id).html : null,
      meta_title: m.meta_title || null, meta_desc: m.meta_desc || null });
  }
  return [...groups.values()];
}

function peopleOf(db, content, branchName) {
  const out = [];
  const hasSched = hasTable(db, 'doctor_schedules');
  for (const p of content.people) {
    if (!p.show) continue;
    const u = liveUser(db, p.user_id);
    if (!u) continue;
    const sched = hasSched ? db.all('SELECT weekday, start_time, end_time FROM doctor_schedules WHERE doctor_id = ? AND active = 1 ORDER BY weekday, start_time', u.id) : [];
    out.push({ id: u.id, full_name: u.full_name, title: p.title || titleOf(u.roles), specialty: p.specialty || null, bio: p.bio || null,
      license_no: u.practice_license_no || null, branch: u.branch_id ? { id: u.branch_id, name: branchName(u.branch_id) } : null,
      hours: L.scheduleLines(sched), photo: p.photo && p.photo_consent ? p.photo : null,
      slug: p.slug || null, meta_title: p.meta_title || null, meta_desc: p.meta_desc || null });
  }
  return out;
}

// Tin / ưu đãi chỉ hiện khi bật, có tin, và (nếu bắt buộc) có số + ngày giấy xác nhận. Đã kiểm lúc xuất bản; kiểm lại để an toàn khi đổi tham số.
function newsOf(content, lim) {
  const n = content.news;
  if (!n.enabled || !n.items.length) return null;
  if (lim.ad_cert_required && (!n.ad_cert_no || !n.ad_cert_date)) return null;
  const items = n.items.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { items, ad_cert_no: n.ad_cert_no || null, ad_cert_date: n.ad_cert_date || null };
}

// opts: { code, name, version, at, lim }. Trả null-an toàn: luôn trả đối tượng.
function publicData(db, content, opts) {
  const lim = opts.lim;
  const allBranches = db.all('SELECT id, name, address, phone, license_no FROM branches WHERE active = 1 ORDER BY id');
  const bname = (id) => allBranches.find((b) => b.id === id)?.name || null;
  const setting = new Map(content.branches.map((b) => [b.id, b]));
  const branches = allBranches.filter((b) => setting.get(b.id)?.show !== false).map((b) => {
    const s = setting.get(b.id);
    return { id: b.id, name: b.name, address: b.address || null, phone: b.phone || null, license_no: b.license_no || null,
      hours: L.hoursOut(s?.hours), hours_ld: L.hoursLd(s?.hours), note: s?.note || null };
  });
  const media = (id) => {
    if (!id) return null;
    const m = db.get('SELECT id, alt FROM site_media WHERE id = ?', id);
    return m ? { id: m.id, alt: m.alt || null } : null;
  };
  const people = peopleOf(db, content, bname).map((p) => ({ ...p, photo: media(p.photo) }));
  const n = newsOf(content, lim);
  const news = n && { ...n, items: n.items.map((it) => {
    const r = renderMd(it.body, 'tin' + it.id);
    return { id: it.id, title: it.title, date: it.date || null, slug: it.slug || null, html: r.html, excerpt: md.excerpt(r.text, 200), image: media(it.image),
      meta_title: it.meta_title || null, meta_desc: it.meta_desc || null };
  }) };
  const seo = Object.fromEntries(L.SEO_PAGES.map((k) => [k, { title: content.seo[k].title || null, description: content.seo[k].description || null, image: media(content.seo[k].image), noindex: content.seo[k].noindex }]));
  return {
    clinic: { code: opts.code || null, name: content.name || opts.name || 'Phòng khám', tagline: content.tagline || null, about: content.about || null,
      logo: media(content.logo), cover: media(content.cover), gallery: content.gallery.map(media).filter(Boolean),
      booking_enabled: content.booking !== false, contact_email: content.contact_email || null,
      ad_cert_no: news ? news.ad_cert_no : null, same_as: content.same_as },
    branches, services: servicesOf(db, content), people, news, seo, google_verify: content.google_verify || null,
    version: opts.version, published_at: opts.at || null,
  };
}

// Ảnh được phép tải công khai: đang được bản xuất bản dùng (ảnh nhân viên chỉ khi có đồng ý VÀ người đó còn làm việc,
// giống danh sách người hành nghề trên trang: người đã nghỉ / hết hạn tài khoản thì ảnh cũng không tải được).
// Ảnh chia sẻ của từng trang và ảnh của tin (chỉ khi khối tin đang hiện) cũng công khai.
function publicMediaIds(content, db, lim) {
  const ids = new Set([content.logo, content.cover, ...content.gallery, ...L.SEO_PAGES.map((k) => content.seo[k].image)].filter(Boolean));
  for (const p of content.people) if (p.show && p.photo && p.photo_consent && (!db || liveUser(db, p.user_id))) ids.add(p.photo);
  const n = newsOf(content, lim || L.limitsOf(null));
  if (n) for (const it of n.items) if (it.image) ids.add(it.image);
  return ids;
}

const mediaPath = (code, id) => `/api/public/site/media/${id}?clinic=${encodeURIComponent(code)}`;
const isoOf = (s) => { const t = Date.parse(s); return Number.isNaN(t) ? undefined : new Date(t).toISOString(); };
const money = (v) => (v > 0 ? String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' ₫' : 'Liên hệ');
const dateVi = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-').reverse().join('/') : '');
const paras = (t) => String(t || '').split(/\n{2,}/).filter((p) => p.trim()).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
const PAGE_TITLE = { 'dich-vu': 'Dịch vụ và bảng giá', 'bac-si': 'Người hành nghề', 'lien-he': 'Liên hệ và giờ làm việc', tin: 'Tin và ưu đãi' };
const PAGE_DESC = {
  'dich-vu': (n) => `Bảng giá dịch vụ của ${n}, theo bảng giá đang áp dụng.`,
  'bac-si': (n) => `Người khám, chữa bệnh tại ${n}: chức danh, chuyên khoa, số giấy phép hành nghề và lịch làm việc.`,
  'lien-he': (n) => `Địa chỉ, số điện thoại và giờ làm việc của ${n}.`,
  tin: (n) => `Tin và ưu đãi của ${n}.`,
};

// Bản đồ slug cũ -> slug hiện tại, chỉ cho trang còn tồn tại (slug cũ trùng slug hiện tại của mục khác thì bỏ).
function oldSlugs(content, data) {
  const out = { 'dich-vu': Object.create(null), 'bac-si': Object.create(null), tin: Object.create(null) };
  const put = (kind, list) => {
    const cur = new Set(list.map((x) => x.slug));
    for (const x of list) for (const o of x.old || []) if (!cur.has(o) && !(o in out[kind])) out[kind][o] = x.slug;
  };
  put('dich-vu', data.services.flatMap((g) => g.items).filter((s) => s.slug).map((s) => ({ slug: s.slug, old: content.services.meta[s.id]?.old })));
  put('bac-si', data.people.filter((p) => p.slug).map((p) => ({ slug: p.slug, old: content.people.find((x) => x.user_id === p.id)?.old })));
  put('tin', (data.news?.items || []).filter((i) => i.slug).map((i) => ({ slug: i.slug, old: content.news.items.find((x) => x.id === i.id)?.old })));
  return out;
}

const hasPages = (data) => ({ '': true, 'dich-vu': data.services.length > 0, 'bac-si': data.people.length > 0, 'lien-he': data.branches.length > 0, tin: !!data.news });
const flatServices = (data) => data.services.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })));

// Các trang cho sitemap: trang danh sách có nội dung + từng trang con có slug; bỏ trang noindex. -> [{ loc ('' | 'dich-vu/x'), lastmod }]
function sitemapOf(data, publishedAt) {
  const lastmod = isoOf(publishedAt), out = [], has = hasPages(data);
  const add = (loc, page) => { if (!data.seo[page].noindex) out.push({ loc, lastmod }); };
  for (const pg of L.SEO_PAGES) if (has[pg]) add(pg, pg);
  for (const s of flatServices(data)) if (s.slug) add('dich-vu/' + s.slug, 'dich-vu');
  for (const p of data.people) if (p.slug) add('bac-si/' + p.slug, 'bac-si');
  for (const i of data.news?.items || []) if (i.slug) add('tin/' + i.slug, 'tin');
  return out;
}

// ---- Nội dung dựng sẵn (cho máy tìm kiếm và người tắt JavaScript). Mọi chữ qua esc(); Markdown qua core/md.js.
const li = (inner) => `<li>${inner}</li>`;
const link = (href, label) => `<a href="${esc(href)}">${esc(label)}</a>`;
function contactHtml(data) {
  if (!data.branches.length) return '';
  return '<section><h2>Địa chỉ và giờ làm việc</h2>' + data.branches.map((b) => {
    const tel = b.phone ? String(b.phone).replace(/[^\d+]/g, '') : '';
    return `<h3>${esc(b.name)}</h3>`
      + (b.address ? `<p>${esc(b.address)}</p>` : '')
      + (b.phone ? `<p>Điện thoại: ${tel ? `<a href="tel:${esc(tel)}">${esc(b.phone)}</a>` : esc(b.phone)}</p>` : '')
      + (b.hours.length ? `<ul>${b.hours.map((h) => li(`${esc(h.label)}: ${esc(h.open)} - ${esc(h.close)}`)).join('')}</ul>` : '')
      + (b.note ? `<p>${esc(b.note)}</p>` : '');
  }).join('') + '</section>';
}
const servicesHtml = (data, base, max) => {
  let left = max || Infinity;
  return data.services.map((g) => {
    const items = g.items.slice(0, left); left -= items.length;
    if (!items.length) return '';
    return `<h3>${esc(g.label)}</h3><ul>${items.map((s) => li((s.slug ? link(`${base}/dich-vu/${s.slug}`, s.name) : esc(s.name)) + ` - ${esc(money(s.price))}`)).join('')}</ul>`;
  }).join('');
};
const peopleHtml = (data, base, max) => `<ul>${data.people.slice(0, max || data.people.length).map((p) => li(
  (p.slug ? link(`${base}/bac-si/${p.slug}`, p.full_name) : esc(p.full_name)) + (p.title || p.specialty ? ' - ' + esc([p.title, p.specialty].filter(Boolean).join(', ')) : '')
  + (p.license_no ? `. Số giấy phép hành nghề: ${esc(p.license_no)}` : '')
  + (p.hours.length ? `<ul>${p.hours.map((h) => li(esc(h))).join('')}</ul>` : ''))).join('')}</ul>`;
const newsHtml = (data, base) => data.news.items.map((i) => `<article><h3>${i.slug ? link(`${base}/tin/${i.slug}`, i.title) : esc(i.title)}</h3>`
  + (i.date ? `<p>${esc(dateVi(i.date))}</p>` : '') + (i.excerpt ? `<p>${esc(i.excerpt)}</p>` : '') + '</article>').join('')
  + `<p>Nội dung quảng cáo đã được cơ quan y tế xác nhận. Số giấy xác nhận: ${esc(data.news.ad_cert_no || 'đang cập nhật')}${data.news.ad_cert_date ? `, ngày ${esc(dateVi(data.news.ad_cert_date))}` : ''}.</p>`;

function bodyOf(data, { page, sub, entity, kind }) {
  const c = data.clinic, base = `/pk/${c.code}`, has = hasPages(data);
  const nav = [{ href: base, label: 'Trang chủ' }, ...['dich-vu', 'bac-si', 'tin', 'lien-he'].filter((k) => has[k]).map((k) => ({ href: `${base}/${k}`, label: PAGE_TITLE[k] }))];
  const crumbs = [[c.name, base]];
  if (page) crumbs.push([PAGE_TITLE[page], `${base}/${page}`]);
  let h1 = c.name, lead = '', html = '';
  if (!page) {
    lead = c.tagline || '';
    html = (c.about ? `<section><h2>Giới thiệu</h2>${paras(c.about)}</section>` : '')
      + (data.services.length ? `<section><h2>Dịch vụ và giá</h2>${servicesHtml(data, base, 12)}<p>${link(`${base}/dich-vu`, 'Xem bảng giá đầy đủ')}</p></section>` : '')
      + (data.people.length ? `<section><h2>Người hành nghề</h2>${peopleHtml(data, base, 8)}</section>` : '')
      + (data.news ? `<section><h2>Tin và ưu đãi</h2>${newsHtml(data, base)}</section>` : '');
  } else if (!sub) {
    h1 = PAGE_TITLE[page];
    if (page === 'dich-vu') html = `<section>${servicesHtml(data, base)}</section>`;
    if (page === 'bac-si') html = `<section>${peopleHtml(data, base)}</section>`;
    if (page === 'tin') html = `<section>${newsHtml(data, base)}</section>`;
  } else if (kind === 'dich-vu') {
    h1 = entity.name; lead = `${entity.group}. Giá: ${money(entity.price)}`; crumbs.push([entity.name, '']);
    html = entity.intro_html ? `<div class="sx-md">${entity.intro_html}</div>` : '';
  } else if (kind === 'bac-si') {
    h1 = entity.full_name; lead = [entity.title, entity.specialty].filter(Boolean).join(' - '); crumbs.push([entity.full_name, '']);
    html = (entity.license_no ? `<p>Số giấy phép hành nghề: ${esc(entity.license_no)}</p>` : '') + (entity.branch?.name ? `<p>Cơ sở: ${esc(entity.branch.name)}</p>` : '')
      + (entity.bio ? paras(entity.bio) : '') + (entity.hours.length ? `<h2>Lịch làm việc</h2><ul>${entity.hours.map((h) => li(esc(h))).join('')}</ul>` : '');
  } else {
    h1 = entity.title; lead = entity.date ? dateVi(entity.date) : ''; crumbs.push([entity.title, '']);
    html = `<div class="sx-md">${entity.html}</div><p>Nội dung quảng cáo đã được cơ quan y tế xác nhận. Số giấy xác nhận: ${esc(data.news.ad_cert_no || 'đang cập nhật')}.</p>`;
  }
  html += contactHtml(data);
  return ssrPage({ brand: c.name, home: base, nav, crumbs: crumbs.length > 1 ? crumbs.map(([l, h]) => [l, h || null]) : [], h1, lead, html, foot: nav });
}

// ---- JSON-LD
function clinicLd(data, origin, page) {
  const c = data.clinic, code = c.code, first = data.branches[0];
  const url = origin && code ? `${origin}/pk/${code}` : undefined;
  const image = (c.cover || c.logo) && code ? mediaPath(code, (c.cover || c.logo).id) : undefined;
  const ld = { '@context': 'https://schema.org', '@type': 'MedicalClinic', name: c.name };
  if (url) ld.url = url + (page ? '/' + page : '');
  if (image && origin) ld.image = origin + image;
  if (first?.phone) ld.telephone = first.phone;
  if (first?.address) ld.address = { '@type': 'PostalAddress', streetAddress: first.address, addressCountry: 'VN' };
  const oh = data.branches.flatMap((b) => b.hours_ld);
  if (oh.length) ld.openingHours = [...new Set(oh)];
  if (c.about || c.tagline) ld.description = clip(c.tagline || c.about, 300);
  const prices = flatServices(data).map((s) => s.price).filter((p) => p > 0);
  if (prices.length) ld.priceRange = `${Math.min(...prices)} - ${Math.max(...prices)} VND`;
  const spec = [...new Set(data.people.map((p) => p.specialty).filter(Boolean))].slice(0, 5);
  if (spec.length) ld.medicalSpecialty = spec;
  if (c.same_as?.length) ld.sameAs = c.same_as;
  return ld;
}
const orgRef = (data, origin) => ({ '@type': 'MedicalClinic', name: data.clinic.name, ...(origin ? { url: `${origin}/pk/${data.clinic.code}` } : {}) });

// Thẻ <head> + nội dung cho core/site-html.js. page: '' | 'dich-vu' | 'bac-si' | 'lien-he' | 'tin'; sub: slug trang con.
// Trả null = 404; { redirect } = 301 (slug cũ, chỉ trỏ tới trang còn tồn tại).
// opts: { page, sub, origin, old: oldSlugs(), publishedAt }
function metaOf(data, { page, sub, origin, old = {}, publishedAt }) {
  const c = data.clinic, code = c.code, base = origin && code ? `${origin}/pk/${code}` : undefined;
  const has = hasPages(data);
  if (!Object.hasOwn(has, page) || !has[page]) return null;
  if (sub && !['dich-vu', 'bac-si', 'tin'].includes(page)) return null;
  const seo = data.seo[page];
  const pageImage = seo.image || c.cover || c.logo;
  const imageOf = (m) => (m && code ? mediaPath(code, m.id) : undefined);
  const noindex = seo.noindex || undefined;
  const modified = isoOf(publishedAt);
  const crumbs = (...rest) => crumbsLd(origin, [[c.name, `/pk/${code}`], [PAGE_TITLE[page], `/pk/${code}/${page}`], ...rest.map(([n, s]) => [n, `/pk/${code}/${page}/${s}`])]);

  if (!sub) {
    const title = seo.title || (page ? `${PAGE_TITLE[page]} - ${c.name}` : c.name);
    const desc = clip(seo.description || (page ? PAGE_DESC[page](c.name) : c.tagline || c.about || `Trang thông tin của ${c.name}: dịch vụ, bảng giá, người hành nghề, giờ làm việc và địa chỉ.`), 200);
    const ld = clinicLd(data, origin, page);
    return { title, description: desc, image: imageOf(pageImage), noindex, body: bodyOf(data, { page, sub: '' }),
      jsonld: page ? [ld, crumbsLd(origin, [[c.name, `/pk/${code}`], [PAGE_TITLE[page], `/pk/${code}/${page}`]])] : ld,
      ...(!page && data.google_verify ? { verify: { google: data.google_verify } } : {}) };
  }

  const kind = page;
  const list = kind === 'dich-vu' ? flatServices(data) : kind === 'bac-si' ? data.people : data.news.items;
  const entity = list.find((x) => x.slug === sub);
  if (!entity) {
    const to = old[kind]?.[sub];
    return to ? { title: c.name, redirect: `/pk/${code}/${kind}/${to}` } : null;
  }
  const body = bodyOf(data, { page, sub, entity, kind });
  const url = base && `${base}/${kind}/${sub}`;
  if (kind === 'dich-vu') {
    const ld = { '@context': 'https://schema.org', '@type': 'Service', name: entity.name, serviceType: entity.group, provider: orgRef(data, origin) };
    if (url) ld.url = url;
    if (entity.meta_desc) ld.description = clip(entity.meta_desc, 300);
    if (entity.price > 0) ld.offers = { '@type': 'Offer', price: entity.price, priceCurrency: 'VND', ...(url ? { url } : {}) };
    return { title: entity.meta_title || `${entity.name} - ${c.name}`, description: clip(entity.meta_desc || `${entity.name}${entity.price > 0 ? `, giá ${money(entity.price)}` : ''} tại ${c.name}.`, 200),
      image: imageOf(pageImage), noindex, body, jsonld: [ld, crumbs([entity.name, sub])] };
  }
  if (kind === 'bac-si') {
    const ld = { '@context': 'https://schema.org', '@type': 'Physician', name: entity.full_name, worksFor: orgRef(data, origin) };
    if (url) ld.url = url;
    if (entity.title) ld.jobTitle = entity.title;
    if (entity.specialty) ld.medicalSpecialty = entity.specialty;
    if (entity.bio) ld.description = clip(entity.bio, 300);
    if (entity.license_no) ld.identifier = entity.license_no;
    const br = data.branches.find((b) => b.id === entity.branch?.id) || data.branches[0];
    if (br?.address) ld.address = { '@type': 'PostalAddress', streetAddress: br.address, addressCountry: 'VN' };
    const img = imageOf(entity.photo);    // chỉ có khi đã ghi nhận đồng ý (peopleOf)
    if (img && origin) ld.image = origin + img;
    return { title: entity.meta_title || `${entity.full_name}${entity.title ? ', ' + entity.title : ''} - ${c.name}`,
      description: clip(entity.meta_desc || entity.bio || `${entity.full_name}${entity.specialty ? ', ' + entity.specialty : ''} tại ${c.name}.`, 200),
      image: img || imageOf(pageImage), noindex, body, jsonld: [ld, crumbs([entity.full_name, sub])] };
  }
  const img = imageOf(entity.image);
  const ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: clip(entity.title, 110), publisher: orgRef(data, origin) };
  if (url) ld.mainEntityOfPage = url;
  if (entity.date) ld.datePublished = entity.date;
  if (modified) ld.dateModified = modified;
  if (img && origin) ld.image = [origin + img];
  return { title: entity.meta_title || `${entity.title} - ${c.name}`, description: clip(entity.meta_desc || entity.excerpt || entity.title, 200),
    image: img || imageOf(pageImage), noindex, body, jsonld: [ld, crumbs([entity.title, sub])], ogType: 'article',
    ...(entity.date ? { published: entity.date } : {}), ...(modified ? { modified } : {}) };
}

module.exports = { publicData, publicMediaIds, metaOf, oldSlugs, sitemapOf, liveUser, titleOf, hasTable };
