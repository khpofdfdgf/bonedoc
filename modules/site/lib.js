// Hàm thuần của module Trang web phòng khám (site): giới hạn, làm sạch nội dung, kiểm tra ảnh, giờ làm.
// Mọi giá trị pháp lý đọc qua q.legal.site?.* và có mặc định ở đây (khớp docs/legal-keys/wave6_site.json).

const DEFAULTS = {
  max_image_bytes: 1024 * 1024,   // ảnh tối đa 1 MB
  max_media: 30,                  // tổng số ảnh của phòng khám
  max_gallery: 8,
  max_people: 60,
  max_news_items: 20,
  ad_cert_required: true,         // khối tin / ưu đãi chỉ xuất bản khi có số + ngày giấy xác nhận nội dung quảng cáo
  versions_kept: 20,              // số bản xuất bản giữ lại để xem lại
  banned_phrases_block: false,    // false = cụm từ cấm chỉ cảnh báo; true = chặn xuất bản (409). Khóa legal.site.banned_phrases_block, chờ luật sư (rà soát Đợt 9, A-7)
  banned_phrases: ['tốt nhất', 'số 1', 'số một', 'hàng đầu', 'duy nhất', 'cam kết khỏi', 'khỏi bệnh 100%', 'không tái phát', 'hiệu quả tuyệt đối', 'đảm bảo khỏi'],
};
const limitsOf = (legal) => {
  const s = (legal && legal.site) || {};
  const num = (k) => (Number.isFinite(Number(s[k])) && Number(s[k]) > 0 ? Math.floor(Number(s[k])) : DEFAULTS[k]);
  return {
    max_image_bytes: Math.min(num('max_image_bytes'), 1024 * 1024),
    max_media: num('max_media'), max_gallery: num('max_gallery'), max_people: num('max_people'), max_news_items: num('max_news_items'),
    versions_kept: num('versions_kept'),
    ad_cert_required: s.ad_cert_required === undefined ? DEFAULTS.ad_cert_required : !!s.ad_cert_required,
    banned_phrases_block: s.banned_phrases_block === true,   // chỉ đúng boolean true mới chặn
    banned_phrases: Array.isArray(s.banned_phrases) && s.banned_phrases.length ? s.banned_phrases.map(String) : DEFAULTS.banned_phrases,
  };
};

const md = require('../../core/md');
const MEDIA_KINDS = ['logo', 'cover', 'photo', 'other'];
const DAY_VI = { 1: 'Thứ 2', 2: 'Thứ 3', 3: 'Thứ 4', 4: 'Thứ 5', 5: 'Thứ 6', 6: 'Thứ 7', 7: 'Chủ nhật' };
const DAY_LD = { 1: 'Mo', 2: 'Tu', 3: 'We', 4: 'Th', 5: 'Fr', 6: 'Sa', 7: 'Su' };
const CATEGORY_VI = { exam: 'Khám bệnh', lab: 'Xét nghiệm', imaging: 'Chẩn đoán hình ảnh', procedure: 'Thủ thuật', package: 'Gói dịch vụ' };
const TITLE_BY_ROLE = [['doctor', 'Bác sĩ'], ['pharmacist', 'Dược sĩ'], ['nurse', 'Điều dưỡng'], ['technician', 'Kỹ thuật viên']];

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const todayLocal = () => new Date().toLocaleDateString('sv-SE');
const nowLocal = () => new Date().toLocaleString('sv-SE').replace(' ', 'T');

// Chuỗi một dòng hoặc nhiều dòng, bỏ ký tự điều khiển, cắt độ dài.
const text = (v, max, multi = false) => {
  let s = typeof v === 'string' ? v : v == null ? '' : String(v);
  s = s.replace(/\r\n?/g, '\n').replace(multi ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, ' ');
  s = multi ? s.replace(/\n{3,}/g, '\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
};
const intId = (v) => (['number', 'string'].includes(typeof v) && v !== '' && Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

// Trang có ô SEO riêng: '' (trang chủ), danh sách dịch vụ, người hành nghề, liên hệ, tin. Trang con (dịch vụ / người / tin) theo trang danh sách của nó.
const SEO_PAGES = ['', 'dich-vu', 'bac-si', 'lien-he', 'tin'];
const SLUG_MAX = 60;
const slugOf = (v) => md.slugify(text(v, 80), SLUG_MAX);
const emptySeo = () => Object.fromEntries(SEO_PAGES.map((k) => [k, { title: '', description: '', image: null, noindex: false }]));

function emptyContent() {
  return { name: '', tagline: '', about: '', logo: null, cover: null, gallery: [], booking: true, contact_email: '',
    google_verify: '', same_as: [], seo: emptySeo(),
    branches: [], services: { hide_categories: [], hide_ids: [], meta: {} }, people: [], news: { enabled: false, ad_cert_no: '', ad_cert_date: '', items: [] } };
}

// Làm sạch nội dung nháp do người dùng gửi: bỏ trường lạ, cắt độ dài, kiểm kiểu. Ném { field, message } khi sai.
// mediaOk(id) cho biết ảnh có trong bảng ảnh. Không nhận địa chỉ web nào (chỉ chữ), nên không chèn được liên kết hay mã.
function sanitize(raw, lim, mediaOk) {
  const bad = (field, message) => { const e = new Error(message); e.field = field; e.status = 400; throw e; };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('content', 'Nội dung phải là một đối tượng');
  const c = emptyContent();
  c.name = text(raw.name, 80);
  c.tagline = text(raw.tagline, 160);
  c.about = text(raw.about, 3000, true);
  const media = (v, field) => { const id = v == null || v === '' ? null : intId(v); if (v != null && v !== '' && !id) bad(field, 'Mã ảnh không hợp lệ'); if (id && !mediaOk(id)) bad(field, 'Ảnh không có trong thư viện ảnh'); return id; };
  c.logo = media(raw.logo, 'logo'); c.cover = media(raw.cover, 'cover');
  if (raw.gallery != null && !Array.isArray(raw.gallery)) bad('gallery', 'Danh sách ảnh không hợp lệ');
  c.gallery = [...new Set((raw.gallery || []).map((x) => media(x, 'gallery')).filter(Boolean))].slice(0, lim.max_gallery);
  c.booking = raw.booking !== false;
  const email = text(raw.contact_email, 120);
  // chỉ chữ, số, . _ + - trước @: liên kết mailto: trên trang công khai không mang sẵn tiêu đề / nội dung thư (?subject=&body=)
  if (email && !/^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/.test(email)) bad('contact_email', 'Email phòng khám không hợp lệ');
  c.contact_email = email;

  // Mã xác minh Google Search Console: nhận cả cả thẻ <meta ... content="mã"> dán nguyên; chỉ giữ mã.
  let gv = text(raw.google_verify, 300);
  const gm = /content\s*=\s*["']([^"']+)["']/.exec(gv); if (gm) gv = gm[1].trim();
  if (gv && !/^[A-Za-z0-9_-]{10,100}$/.test(gv)) bad('google_verify', 'Mã xác minh Google không hợp lệ (10 đến 100 ký tự: chữ, số, gạch nối hoặc gạch dưới)');
  c.google_verify = gv;
  if (raw.same_as != null && !Array.isArray(raw.same_as)) bad('same_as', 'Danh sách trang mạng xã hội không hợp lệ');
  c.same_as = [...new Set((raw.same_as || []).map((x) => text(x, 200)).filter(Boolean))].slice(0, 5);
  for (const u of c.same_as) if (!/^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s<>"'\\]*)?$/.test(u)) bad('same_as', 'Liên kết mạng xã hội phải bắt đầu bằng https://');
  const rs = raw.seo && typeof raw.seo === 'object' && !Array.isArray(raw.seo) ? raw.seo : {};
  for (const k of SEO_PAGES) {
    const s = rs[k] && typeof rs[k] === 'object' ? rs[k] : {};
    c.seo[k] = { title: text(s.title, 70), description: text(s.description, 160), image: media(s.image, 'seo'), noindex: s.noindex === true };
  }
  // Đường dẫn (slug) trong một loại phải khác nhau; slug cũ giữ lại để chuyển hướng 301.
  const slugOnce = (seen, slug, field, what) => {
    if (!slug) return slug;
    if (seen.has(slug)) bad(field, `Đường dẫn "${slug}" của ${what} bị trùng, hãy đổi một trong hai`);
    seen.add(slug); return slug;
  };
  const oldOf = (v, cur) => [...new Set((Array.isArray(v) ? v : []).map(slugOf).filter((s) => s && s !== cur))].slice(-10);

  if (raw.branches != null && !Array.isArray(raw.branches)) bad('branches', 'Danh sách chi nhánh không hợp lệ');
  const seenB = new Set();
  for (const b of (raw.branches || []).slice(0, 50)) {
    const id = intId(b?.id); if (!id || seenB.has(id)) continue; seenB.add(id);
    const hours = [];
    for (const h of (Array.isArray(b.hours) ? b.hours : []).slice(0, 14)) {
      const d1 = Number(h?.from_day), d2 = Number(h?.to_day);
      if (!(d1 >= 1 && d1 <= 7 && d2 >= d1 && d2 <= 7 && Number.isInteger(d1) && Number.isInteger(d2))) bad('branches', 'Ngày làm việc không hợp lệ (từ ngày đến ngày, Thứ 2 đến Chủ nhật)');
      if (!isTime(h.open) || !isTime(h.close) || h.close <= h.open) bad('branches', 'Giờ mở cửa phải trước giờ đóng cửa (dạng 07:30)');
      hours.push({ from_day: d1, to_day: d2, open: h.open, close: h.close });
    }
    c.branches.push({ id, show: b.show !== false, hours, note: text(b.note, 200) });
  }

  const sv = raw.services && typeof raw.services === 'object' ? raw.services : {};
  c.services.hide_categories = [...new Set((Array.isArray(sv.hide_categories) ? sv.hide_categories : []).map((x) => text(x, 30)).filter(Boolean))].slice(0, 30);
  c.services.hide_ids = [...new Set((Array.isArray(sv.hide_ids) ? sv.hide_ids : []).map(intId).filter(Boolean))].slice(0, 2000);
  const seenS = new Set(), sm = sv.meta && typeof sv.meta === 'object' && !Array.isArray(sv.meta) ? sv.meta : {};
  for (const [k, m] of Object.entries(sm).slice(0, 2000)) {
    const id = intId(k); if (!id || !m || typeof m !== 'object') continue;
    const slug = slugOnce(seenS, slugOf(m.slug), 'services', 'hai dịch vụ');
    c.services.meta[id] = { slug, old: oldOf(m.old, slug), meta_title: text(m.meta_title, 70), meta_desc: text(m.meta_desc, 160), intro: text(m.intro, 1500, true) };
  }

  if (raw.people != null && !Array.isArray(raw.people)) bad('people', 'Danh sách người hành nghề không hợp lệ');
  const seenP = new Set(), slugP = new Set();
  for (const p of (raw.people || [])) {
    const id = intId(p?.user_id); if (!id || seenP.has(id)) continue; seenP.add(id);
    if (c.people.length >= lim.max_people) bad('people', `Tối đa ${lim.max_people} người hành nghề`);
    const slug = slugOnce(slugP, slugOf(p.slug), 'people', 'hai người hành nghề');
    c.people.push({ user_id: id, show: p.show !== false, title: text(p.title, 60), specialty: text(p.specialty, 80), bio: text(p.bio, 500, true),
      photo: media(p.photo, 'people'), photo_consent: p.photo_consent === true, ...consentOf(p),
      slug, old: oldOf(p.old, slug), meta_title: text(p.meta_title, 70), meta_desc: text(p.meta_desc, 160) });
  }

  const n = raw.news && typeof raw.news === 'object' ? raw.news : {};
  const certDate = text(n.ad_cert_date, 10);
  if (certDate && !isDate(certDate)) bad('news', 'Ngày giấy xác nhận quảng cáo không hợp lệ (dạng 2026-12-31)');
  c.news = { enabled: n.enabled === true, ad_cert_no: text(n.ad_cert_no, 60), ad_cert_date: certDate, items: [] };
  if (n.items != null && !Array.isArray(n.items)) bad('news', 'Danh sách tin không hợp lệ');
  const slugN = new Set(), idN = new Set();
  for (const it of (n.items || []).slice(0, lim.max_news_items)) {
    const date = text(it?.date, 10);
    if (date && !isDate(date)) bad('news', 'Ngày của tin không hợp lệ (dạng 2026-12-31)');
    const title = text(it?.title, 120), body = text(it?.body, 5000, true);   // body: Markdown (core/md.js khi dựng trang)
    if (!title && !body) continue;
    const slug = slugOnce(slugN, slugOf(it.slug), 'news', 'hai tin');
    let id = intId(it.id); if (id && idN.has(id)) id = null; if (id) idN.add(id);
    c.news.items.push({ id, title, body, date, image: media(it.image, 'news'), slug, old: oldOf(it.old, slug), meta_title: text(it.meta_title, 70), meta_desc: text(it.meta_desc, 160) });
  }
  let nextId = Math.max(0, ...idN) + 1;
  for (const it of c.news.items) if (!it.id) it.id = nextId++;
  return c;
}

// Dấu vết đồng ý đăng ảnh người hành nghề (rà soát Đợt 9, A-6): ai bật, lúc nào, số / ghi chú văn bản đồng ý. Chỉ giữ khi đang đồng ý.
// by / at do MÁY CHỦ ghi (routes.js PUT /api/site/draft ghi đè giá trị khách gửi); ở đây chỉ làm sạch để đọc lại bản đã lưu.
const consentOf = (p) => (p?.photo_consent === true
  ? { photo_consent_ref: text(p.photo_consent_ref, 120), photo_consent_by: text(p.photo_consent_by, 120), photo_consent_at: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(String(p.photo_consent_at)) ? String(p.photo_consent_at) : '' }
  : { photo_consent_ref: '', photo_consent_by: '', photo_consent_at: '' });

// Điều kiện xuất bản. -> { errors: [chuỗi] chặn xuất bản, warnings: [chuỗi] chỉ nhắc }
function review(c, lim, extra = {}) {
  const errors = [], warnings = [];
  if (!c.name) errors.push('Chưa nhập tên hiển thị của phòng khám');
  if (c.news.enabled && c.news.items.length) {
    if (lim.ad_cert_required) {
      if (!c.news.ad_cert_no) errors.push('Khối tin / ưu đãi cần số giấy xác nhận nội dung quảng cáo trước khi xuất bản');
      if (!c.news.ad_cert_date) errors.push('Khối tin / ưu đãi cần ngày giấy xác nhận nội dung quảng cáo trước khi xuất bản');
      else if (c.news.ad_cert_date > todayLocal()) errors.push('Ngày giấy xác nhận quảng cáo không được ở tương lai');
    }
  }
  const scan = [['Giới thiệu', c.about], ['Câu giới thiệu ngắn', c.tagline]];
  for (const it of c.news.items) scan.push(['Tin / ưu đãi', it.title + ' ' + it.body + ' ' + it.meta_desc]);
  const intros = Object.values(c.services.meta).filter((m) => m.intro);
  for (const m of intros) scan.push(['Giới thiệu dịch vụ', m.intro + ' ' + m.meta_desc]);
  for (const k of SEO_PAGES) scan.push(['Mô tả cho máy tìm kiếm', c.seo[k].title + ' ' + c.seo[k].description]);
  if (intros.length) warnings.push('Phần giới thiệu từng dịch vụ có thể được xem là quảng cáo dịch vụ khám chữa bệnh. Chỉ nêu thông tin trung thực, kiểm tra quy định về xác nhận nội dung quảng cáo trước khi xuất bản.');
  for (const p of c.people) scan.push(['Giới thiệu người hành nghề', p.bio + ' ' + p.title]);
  const seen = new Set(); let nBanned = 0;
  for (const [where, t] of scan) {
    const low = t.toLowerCase();
    for (const w of lim.banned_phrases) if (low.includes(w.toLowerCase()) && !seen.has(where + w)) {
      seen.add(where + w); nBanned++;
      // legal.site.banned_phrases_block = true: chặn xuất bản; mặc định chỉ cảnh báo (rà soát Đợt 9, A-7).
      if (lim.banned_phrases_block) errors.push(`${where}: có cụm cấm "${w}". Hãy bỏ cụm này rồi xuất bản lại (quy định quảng cáo khám chữa bệnh).`);
      else warnings.push(`${where}: có cụm "${w}". Nên bỏ, vì dễ bị coi là quảng cáo không đúng quy định.`);
    }
  }
  for (const p of c.people.filter((x) => x.show)) {
    const u = extra.users?.get(p.user_id);
    if (!u) warnings.push(`Người hành nghề mã ${p.user_id} không còn hoạt động, sẽ không hiện`);
    else if (!u.practice_license_no) warnings.push(`${u.full_name}: chưa có số giấy phép hành nghề, nên bổ sung trước khi công khai`);
    if (p.photo && !p.photo_consent) warnings.push(`${u?.full_name || 'Người hành nghề ' + p.user_id}: có ảnh nhưng chưa ghi nhận đồng ý, ảnh sẽ không hiện`);
  }
  if (c.news.enabled && !c.news.items.length) warnings.push('Khối tin / ưu đãi đang bật nhưng chưa có tin nào');
  return { errors, warnings, banned_block: !!lim.banned_phrases_block && nBanned > 0 };
}

// ---- Ảnh: kiểm chữ ký đầu tệp (magic bytes), không tin loại do người dùng khai
function sniff(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
// data URL -> Buffer (kiểm kích thước giải mã). Trả { buf, declared }.
function decodeDataUrl(s, maxBytes) {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(String(s ?? ''));
  if (!m) { const e = new Error('Ảnh phải gửi dạng data URL base64 (PNG, JPEG hoặc WebP)'); e.status = 400; throw e; }
  const approx = Math.floor(m[2].length * 3 / 4);
  if (approx > maxBytes + 3) { const e = new Error(`Ảnh quá lớn (tối đa ${Math.round(maxBytes / 1024)} KB)`); e.status = 413; throw e; }
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > maxBytes) { const e = new Error(`Ảnh quá lớn (tối đa ${Math.round(maxBytes / 1024)} KB)`); e.status = 413; throw e; }
  return { buf, declared: m[1].toLowerCase() };
}

// ---- Giờ làm việc
const hoursLabel = (h) => (h.from_day === h.to_day ? DAY_VI[h.from_day] : `${DAY_VI[h.from_day]} - ${DAY_VI[h.to_day]}`);
const hoursOut = (list) => (list || []).map((h) => ({ label: hoursLabel(h), open: h.open, close: h.close }));
const hoursLd = (list) => (list || []).map((h) => `${DAY_LD[h.from_day]}${h.from_day === h.to_day ? '' : '-' + DAY_LD[h.to_day]} ${h.open}-${h.close}`);
// Ca khám của người hành nghề (doctor_schedules: weekday 0 = Chủ nhật) -> ["Thứ 2: 07:30-11:30, 13:30-17:00"]
function scheduleLines(rows) {
  const by = new Map();
  for (const r of rows) { const d = r.weekday === 0 ? 7 : r.weekday; (by.get(d) || by.set(d, []).get(d)).push(`${r.start_time}-${r.end_time}`); }
  return [...by.keys()].sort((a, b) => a - b).map((d) => `${DAY_VI[d]}: ${by.get(d).join(', ')}`);
}

// Gán đường dẫn tự sinh (md.slugify) cho dịch vụ đang hiện, người hành nghề và tin chưa có; không đụng đường dẫn đã có.
// ctx: { services: [{ id, name }] (dịch vụ đang hiện), users: Map(user_id -> họ tên) }. Gọi trên nội dung đã qua sanitize().
function assignSlugs(c, ctx) {
  const fill = (rows, used, fallback) => {
    for (const { o, name, k } of rows) {
      if (o.slug) continue;
      const base = md.slugify(name, SLUG_MAX) || fallback(k);
      let s = base, n = 2;
      while (used.has(s)) { const suf = '-' + n++; s = base.slice(0, SLUG_MAX - suf.length) + suf; }
      o.slug = s; used.add(s);
    }
  };
  const blank = () => ({ slug: '', old: [], meta_title: '', meta_desc: '', intro: '' });
  for (const s of ctx.services || []) if (!c.services.meta[s.id]) c.services.meta[s.id] = blank();
  const sv = (ctx.services || []).map((s) => ({ o: c.services.meta[s.id], name: s.name, k: s.id }));
  fill(sv, new Set(Object.values(c.services.meta).map((m) => m.slug).filter(Boolean)), (id) => 'dich-vu-' + id);
  fill(c.people.map((p) => ({ o: p, name: ctx.users?.get(p.user_id) || '', k: p.user_id })), new Set(c.people.map((p) => p.slug).filter(Boolean)), (id) => 'nguoi-' + id);
  fill(c.news.items.map((it) => ({ o: it, name: it.title, k: it.id })), new Set(c.news.items.map((it) => it.slug).filter(Boolean)), (id) => 'tin-' + id);
  return c;
}

// Đổi đường dẫn so với bản đã lưu trước: giữ đường dẫn cũ trong `old` để máy chủ chuyển hướng 301 (tối đa 10 slug cũ mỗi mục).
function carryOld(prev, next) {
  const link = (p, n) => { if (p && n && p.slug && n.slug && p.slug !== n.slug) n.old = [...new Set([...(n.old || []), ...(p.old || []), p.slug])].filter((s) => s !== n.slug).slice(-10); };
  for (const [id, n] of Object.entries(next.services.meta)) link(prev.services.meta[id], n);
  const pp = new Map(prev.people.map((p) => [p.user_id, p]));
  for (const n of next.people) link(pp.get(n.user_id), n);
  const pn = new Map(prev.news.items.map((it) => [it.id, it]));
  for (const n of next.news.items) link(pn.get(n.id), n);
  return next;
}

module.exports = { consentOf, SEO_PAGES, assignSlugs, carryOld, DEFAULTS, limitsOf, MEDIA_KINDS, CATEGORY_VI, TITLE_BY_ROLE, DAY_VI, emptyContent, sanitize, review, sniff, decodeDataUrl,
  hoursOut, hoursLd, scheduleLines, isDate, todayLocal, nowLocal, text, intId };
