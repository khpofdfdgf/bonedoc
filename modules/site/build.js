// Dựng dữ liệu công khai của trang web phòng khám từ bản đã xuất bản (hoặc bản nháp khi xem trước) + dữ liệu đang dùng
// (chi nhánh, bảng giá dịch vụ, người hành nghề). Chỉ trả trường công khai: không SĐT/email cá nhân, không tên đăng nhập, không dữ liệu người bệnh.
const L = require('./lib');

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

// Bảng giá: dịch vụ đang dùng, trừ nhóm / dịch vụ bị ẩn. -> [{ key, label, items: [{ id, name, price }] }]
function servicesOf(db, content) {
  const hideCat = new Set(content.services.hide_categories), hideId = new Set(content.services.hide_ids);
  const rows = db.all('SELECT id, name, category, price FROM services WHERE active = 1 ORDER BY category, name');
  const groups = new Map();
  for (const s of rows) {
    const cat = s.category || 'other';
    if (hideCat.has(cat) || hideId.has(s.id)) continue;
    if (!groups.has(cat)) groups.set(cat, { key: cat, label: L.CATEGORY_VI[cat] || 'Dịch vụ khác', items: [] });
    groups.get(cat).items.push({ id: s.id, name: s.name, price: s.price });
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
      hours: L.scheduleLines(sched), photo: p.photo && p.photo_consent ? p.photo : null });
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
  const news = newsOf(content, lim);
  return {
    clinic: { code: opts.code || null, name: content.name || opts.name || 'Phòng khám', tagline: content.tagline || null, about: content.about || null,
      logo: media(content.logo), cover: media(content.cover), gallery: content.gallery.map(media).filter(Boolean),
      booking_enabled: content.booking !== false, contact_email: content.contact_email || null,
      ad_cert_no: news ? news.ad_cert_no : null },
    branches, services: servicesOf(db, content), people, news,
    version: opts.version, published_at: opts.at || null,
  };
}

// Ảnh được phép tải công khai: đang được bản xuất bản dùng (ảnh nhân viên chỉ khi có đồng ý VÀ người đó còn làm việc,
// giống danh sách người hành nghề trên trang: người đã nghỉ / hết hạn tài khoản thì ảnh cũng không tải được).
function publicMediaIds(content, db) {
  const ids = new Set([content.logo, content.cover, ...content.gallery].filter(Boolean));
  for (const p of content.people) if (p.show && p.photo && p.photo_consent && (!db || liveUser(db, p.user_id))) ids.add(p.photo);
  return ids;
}

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// Thẻ <head> cho core/site-html.js. page: '' | 'dich-vu' | 'bac-si' | 'lien-he'. Trả null = 404.
function metaOf(data, { page, sub, origin }) {
  if (sub) return null;
  const c = data.clinic, code = c.code;
  const has = { '': true, 'dich-vu': data.services.length > 0, 'bac-si': data.people.length > 0, 'lien-he': data.branches.length > 0 };
  if (!has[page]) return null;
  const first = data.branches[0];
  const image = (c.cover || c.logo) && code ? `/api/public/site/media/${(c.cover || c.logo).id}?clinic=${encodeURIComponent(code)}` : undefined;
  const desc = clip(c.tagline || c.about || `Trang thông tin của ${c.name}: dịch vụ, bảng giá, người hành nghề, giờ làm việc và địa chỉ.`, 200);
  const titles = { '': c.name, 'dich-vu': `Dịch vụ và bảng giá - ${c.name}`, 'bac-si': `Người hành nghề - ${c.name}`, 'lien-he': `Liên hệ và giờ làm việc - ${c.name}` };
  const url = origin && code ? `${origin}/pk/${code}` : undefined;
  const ld = { '@context': 'https://schema.org', '@type': 'MedicalClinic', name: c.name };
  if (url) ld.url = url + (page ? '/' + page : '');
  if (image && origin) ld.image = origin + image;
  if (first?.phone) ld.telephone = first.phone;
  if (first?.address) ld.address = { '@type': 'PostalAddress', streetAddress: first.address, addressCountry: 'VN' };
  const oh = data.branches.flatMap((b) => b.hours_ld);
  if (oh.length) ld.openingHours = [...new Set(oh)];
  if (c.about || c.tagline) ld.description = clip(c.tagline || c.about, 300);
  return { title: titles[page], description: desc, image, jsonld: ld };
}

module.exports = { publicData, publicMediaIds, metaOf, liveUser, titleOf, hasTable };
