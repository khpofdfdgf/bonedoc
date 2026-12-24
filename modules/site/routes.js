// API của module Trang web phòng khám. Quản lý: /api/site/... (quyền site.manage). Công khai: /api/public/site... (chỉ bản đã xuất bản).
const runtime = require('../../core/runtime');
const L = require('./lib');
const B = require('./build');
const { ipBucket } = require('../../core/ipbucket');

const MANAGE = ['perm:site.manage'];

module.exports = function routes(r, ctx) {
  const { services } = ctx;
  const legalNow = () => (typeof ctx.legal?.get === 'function' ? ctx.legal.get() : ctx.legal);
  const clinicName = (db) => ctx.tenant?.name || db.get("SELECT value FROM settings WHERE key = 'clinic.name'")?.value
    || db.get("SELECT value FROM settings WHERE key = 'clinic_name'")?.value || '';
  const codeOf = () => ctx.tenant?.code || null;

  // Một dòng duy nhất. Lần đầu: nháp rỗng, tên lấy từ tên phòng khám.
  function row(db) {
    let x = db.get('SELECT * FROM site_content WHERE id = 1');
    if (!x) {
      const c = L.emptyContent(); c.name = clinicName(db);
      db.run('INSERT OR IGNORE INTO site_content(id, draft, draft_version) VALUES (1, ?, 0)', JSON.stringify(c));
      x = db.get('SELECT * FROM site_content WHERE id = 1');
    }
    return x;
  }
  const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const mediaOkOf = (db) => (id) => !!db.get('SELECT 1 FROM site_media WHERE id = ?', id);
  // Đọc nội dung đã lưu qua bộ làm sạch (an toàn khi bản cũ thiếu trường hoặc tham số đổi). Ảnh đã xóa thì bỏ.
  // Đường dẫn (slug) tự sinh cho dịch vụ đang hiện / người hành nghề / tin chưa có; đường dẫn đã lưu giữ nguyên.
  const withSlugs = (db, c) => {
    const hideCat = new Set(c.services.hide_categories), hideId = new Set(c.services.hide_ids);
    const services = db.all('SELECT id, name, category FROM services WHERE active = 1 ORDER BY id').filter((s) => !hideCat.has(s.category || 'other') && !hideId.has(s.id));
    const users = new Map(c.people.map((p) => [p.user_id, db.get('SELECT full_name FROM users WHERE id = ?', p.user_id)?.full_name]).filter(([, n]) => n));
    return L.assignSlugs(c, { services, users });
  };
  const load = (db, json) => withSlugs(db, L.sanitize(parse(json) || L.emptyContent(), L.limitsOf(legalNow()), () => true));
  const usersMap = (db, c) => new Map(c.people.map((p) => [p.user_id, B.liveUser(db, p.user_id)]).filter(([, u]) => u));

  // ---- Dịch vụ cho module khác / core/site-html.js
  function publishedOf(db) {
    const x = db.get('SELECT * FROM site_content WHERE id = 1');
    if (!x || x.status !== 'published' || !x.published) return null;
    return { x, content: load(db, x.published) };
  }
  services.site = {
    // -> { title, description, image, jsonld, body, noindex, verify, redirect, ogType... } hoặc null (chưa xuất bản / tạm gỡ, hoặc trang không có)
    publicMeta({ page = '', sub = '', origin } = {}) {
      const p = publishedOf(ctx.db);
      if (!p) return null;
      const data = B.publicData(ctx.db, p.content, { code: codeOf(), name: clinicName(ctx.db), version: p.x.published_version, at: p.x.published_at, lim: L.limitsOf(legalNow()) });
      return B.metaOf(data, { page, sub, origin, old: B.oldSlugs(p.content, data), publishedAt: p.x.published_at });
    },
    // -> [{ loc: '' | 'dich-vu' | 'dich-vu/<slug>' | 'tin/<slug>' ..., lastmod }] trang có nội dung và cho máy tìm kiếm; [] khi chưa xuất bản
    sitemap() {
      const p = publishedOf(ctx.db);
      if (!p) return [];
      const data = B.publicData(ctx.db, p.content, { code: codeOf(), name: clinicName(ctx.db), version: 0, lim: L.limitsOf(legalNow()) });
      return B.sitemapOf(data, p.x.published_at);
    },
  };

  const who = (q) => ({ id: q.user.id, name: q.user.full_name });

  // ---- Giới hạn tần suất cho API công khai (theo IP)
  const limiter = new Map();
  const rlScope = runtime.scope;
  const rate = (key, max, windowMs = 10 * 60e3) => {
    if (runtime.shared) {   // nhiều tiến trình: đếm chung (core/shared.js)
      const ns = `rate|${rlScope}|site|${windowMs}`;
      if (runtime.shared.count(ns, key, windowMs) >= max) return false;
      runtime.shared.note(ns, key, windowMs); return true;
    }
    const t = Date.now(), arr = (limiter.get(key) || []).filter((x) => t - x < windowMs);
    if (arr.length >= max) { limiter.set(key, arr); return false; }
    arr.push(t); limiter.set(key, arr); return true;
  };
  setInterval(() => { const t = Date.now(); for (const [k, a] of limiter) { const f = a.filter((x) => t - x < 600e3); if (f.length) limiter.set(k, f); else limiter.delete(k); } }, 5 * 60e3).unref?.();
  // q.ip đã xử lý TRUST_PROXY ở core/app.js; IPv6 gộp /64 (rà soát Đợt 9, A-3, A-11)
  const ipOf = (q) => ipBucket(q.ip) || String(q.ip || '?');
  const guard = (q, key, max) => { if (!rate(key + ':' + ipOf(q), max)) q.fail(429, 'Bạn thao tác quá nhanh, vui lòng thử lại sau'); };

  // ================= Công khai =================
  r.get('/api/public/site', r.PUBLIC, (q) => {
    guard(q, 'site', 120);
    const p = publishedOf(q.db);
    if (!p) q.fail(404, 'Phòng khám chưa có trang web');
    return B.publicData(q.db, p.content, { code: codeOf(), name: clinicName(q.db), version: p.x.published_version, at: p.x.published_at, lim: L.limitsOf(q.legal) });
  });
  r.get('/api/public/site/media/:id', r.PUBLIC, (q) => {
    guard(q, 'media', 600);
    const p = publishedOf(q.db), id = L.intId(q.params.id);
    if (!p || !id || !B.publicMediaIds(p.content, q.db, L.limitsOf(q.legal)).has(id)) q.fail(404, 'Không thấy ảnh');
    const m = q.db.get('SELECT mime, data FROM site_media WHERE id = ?', id);
    if (!m) q.fail(404, 'Không thấy ảnh');
    // nội dung ảnh theo id không đổi (PUT chỉ đổi mô tả); cache ngắn (5 phút) để ảnh đã gỡ khỏi trang không bị giữ lâu
    return q.file(Buffer.from(m.data), m.mime, null, { cache: 'public, max-age=300' });
  });

  // ================= Quản lý =================
  // Trang web là của CẢ phòng khám (mọi chi nhánh, mọi người hành nghề): chỉ chủ phòng khám, hoặc admin / quản lý có phạm vi
  // mọi khu vực, được xem danh sách soạn và xuất bản. Phòng khám một khu vực: ai có site.manage cũng được.
  const wholeClinic = (q) => {
    if (q.user.isOwner) return;
    const n = q.db.get('SELECT COUNT(*) n FROM regions').n;
    if (n <= 1) return;
    const mine = new Set([...q.scope.adminRegions(), ...(q.user.roles.includes('manager') ? q.scope.own() : [])]);
    if (mine.size < n) q.fail(403, 'Trang web là của cả phòng khám nên chỉ chủ phòng khám, hoặc người quản trị / quản lý mọi khu vực, được soạn và xuất bản.');
  };
  const rm = Object.fromEntries(['get', 'post', 'put', 'del'].map((k) => [k, (p, roles, fn, ...rest) => r[k](p, roles, (q) => { wholeClinic(q); return fn(q); }, ...rest)]));
  const metaOf = (x) => ({
    draft: { version: x.draft_version, by: x.draft_by_name, at: x.draft_at },
    published: { version: x.published_version, by: x.published_by_name, at: x.published_at, status: x.status },
  });
  const mediaList = (db) => db.all('SELECT id, kind, name, alt, mime, size, created_at FROM site_media ORDER BY id');

  function options(db) {
    const services_ = db.all('SELECT id, name, category, price FROM services WHERE active = 1 ORDER BY category, name')
      .map((s) => ({ ...s, category_label: L.CATEGORY_VI[s.category] || 'Dịch vụ khác' }));
    const categories = [...new Map(services_.map((s) => [s.category || 'other', L.CATEGORY_VI[s.category] || 'Dịch vụ khác'])).entries()].map(([key, label]) => ({ key, label }));
    const nowIso = new Date().toISOString();
    const people = db.all(`SELECT id, full_name, roles, branch_id, practice_license_no FROM users WHERE active = 1 AND kind <> 'partner'
      AND (expires_at IS NULL OR expires_at > ?) ORDER BY full_name`, nowIso)
      .filter((u) => u.practice_license_no || L.TITLE_BY_ROLE.some(([role]) => u.roles.split(',').includes(role)))
      .map((u) => ({ user_id: u.id, full_name: u.full_name, default_title: B.titleOf(u.roles), license_no: u.practice_license_no || null, branch_id: u.branch_id }));
    const branches = db.all('SELECT id, name, address, phone FROM branches WHERE active = 1 ORDER BY id');
    return { services: services_, categories, people, branches };
  }

  rm.get('/api/site/state', MANAGE, (q) => {
    const x = row(q.db), draft = load(q.db, x.draft), lim = L.limitsOf(q.legal);
    return { ...metaOf(x), content: draft, dirty: !x.published || JSON.stringify(load(q.db, x.published)) !== JSON.stringify(draft),
      media: mediaList(q.db), options: options(q.db), review: L.review(draft, lim, { users: usersMap(q.db, draft) }),
      limits: { max_image_bytes: lim.max_image_bytes, max_media: lim.max_media, max_gallery: lim.max_gallery, max_people: lim.max_people, max_news_items: lim.max_news_items, ad_cert_required: lim.ad_cert_required, banned_phrases_block: lim.banned_phrases_block },
      public_path: codeOf() ? `/pk/${codeOf()}` : null, clinic_name: clinicName(q.db) };
  });

  rm.put('/api/site/draft', MANAGE, (q) => {
    const x = row(q.db), lim = L.limitsOf(q.legal);
    const base = q.body.base_version;
    if (base != null && Number(base) !== x.draft_version) q.fail(409, 'Bản nháp vừa được người khác sửa. Hãy tải lại trang rồi sửa tiếp.', { draft: { version: x.draft_version, by: x.draft_by_name, at: x.draft_at } });
    let c;
    try { c = L.sanitize(q.body.content, lim, mediaOkOf(q.db)); } catch (e) { if (e.status === 400) q.fail(400, e.message, { field: e.field }); throw e; }
    const prev = load(q.db, x.draft);
    L.carryOld(prev, withSlugs(q.db, c));
    const at = L.nowLocal(), v = x.draft_version + 1;
    // Đồng ý đăng ảnh (rà soát Đợt 9, A-6): máy chủ tự ghi ai bật + lúc nào (bỏ giá trị khách gửi); đang đồng ý từ trước thì giữ người / lúc cũ. Bật / tắt đều vào nhật ký.
    const prevP = new Map(prev.people.map((p) => [p.user_id, p]));
    for (const p of c.people) {
      const o = prevP.get(p.user_id), was = o?.photo_consent === true;
      if (p.photo_consent && !was) {
        p.photo_consent_by = who(q).name; p.photo_consent_at = at;
        q.audit('site.photo_consent_on', 'user', p.user_id, { has_ref: !!p.photo_consent_ref });
      } else if (p.photo_consent && was) {
        p.photo_consent_by = o.photo_consent_by; p.photo_consent_at = o.photo_consent_at;
        if (p.photo_consent_ref !== o.photo_consent_ref) q.audit('site.photo_consent_ref', 'user', p.user_id, { has_ref: !!p.photo_consent_ref });
      } else if (!p.photo_consent && was) q.audit('site.photo_consent_off', 'user', p.user_id);
    }
    for (const o of prev.people) if (o.photo_consent === true && !c.people.some((p) => p.user_id === o.user_id)) q.audit('site.photo_consent_off', 'user', o.user_id, { removed: true });
    q.db.run('UPDATE site_content SET draft = ?, draft_version = ?, draft_by = ?, draft_by_name = ?, draft_at = ? WHERE id = 1', JSON.stringify(c), v, who(q).id, who(q).name, at);
    q.audit('site.draft_save', 'site', 1, { version: v });
    return { ok: true, version: v, at, by: who(q).name, content: c, review: L.review(c, lim, { users: usersMap(q.db, c) }) };
  });

  rm.get('/api/site/preview', MANAGE, (q) => {
    const x = row(q.db), c = load(q.db, x.draft);
    return B.publicData(q.db, c, { code: codeOf(), name: clinicName(q.db), version: x.draft_version, at: null, lim: L.limitsOf(q.legal) });
  });

  rm.post('/api/site/publish', MANAGE, (q) => {
    const x = row(q.db), lim = L.limitsOf(q.legal), c = load(q.db, x.draft);   // load() đã gán đường dẫn cho mục còn thiếu: bản xuất bản giữ đường dẫn cố định
    if (q.body.version != null && Number(q.body.version) !== x.draft_version) q.fail(409, 'Bản nháp đã đổi, hãy xem lại rồi xuất bản');
    const rv = L.review(c, lim, { users: usersMap(q.db, c) });
    if (rv.banned_block) q.fail(409, 'Chưa xuất bản được: ' + rv.errors.filter((e) => e.includes('cụm cấm')).join(' '), { errors: rv.errors, warnings: rv.warnings });   // A-7: legal.site.banned_phrases_block
    if (rv.errors.length) q.fail(400, rv.errors[0], { errors: rv.errors, warnings: rv.warnings });
    const at = L.nowLocal(), v = x.published_version + 1, json = JSON.stringify(c);
    q.db.tx(() => {
      q.db.run("UPDATE site_content SET published = ?, published_version = ?, published_by = ?, published_by_name = ?, published_at = ?, status = 'published' WHERE id = 1", json, v, who(q).id, who(q).name, at);
      q.db.run('INSERT INTO site_versions(version, content, by_user, by_name, at) VALUES (?,?,?,?,?)', v, json, who(q).id, who(q).name, at);
      q.db.run('DELETE FROM site_versions WHERE id NOT IN (SELECT id FROM site_versions ORDER BY id DESC LIMIT ?)', lim.versions_kept);
    });
    q.audit('site.publish', 'site', 1, { version: v, draft_version: x.draft_version, news: c.news.enabled && c.news.items.length > 0, ad_cert_no: c.news.enabled ? c.news.ad_cert_no : null });
    return { ok: true, version: v, at, by: who(q).name, warnings: rv.warnings, public_path: codeOf() ? `/pk/${codeOf()}` : null };
  });

  rm.post('/api/site/unpublish', MANAGE, (q) => {
    const x = row(q.db);
    if (x.status !== 'published') q.fail(409, 'Trang web chưa được xuất bản');
    q.db.run("UPDATE site_content SET status = 'unpublished' WHERE id = 1");
    q.audit('site.unpublish', 'site', 1, { version: x.published_version });
    return { ok: true };
  });

  rm.get('/api/site/versions', MANAGE, (q) => q.db.all('SELECT id, version, by_name, at FROM site_versions ORDER BY id DESC'));

  // ---- Ảnh
  rm.post('/api/site/media', MANAGE, (q) => {
    const lim = L.limitsOf(q.legal), b = q.body;
    const kind = String(b.kind ?? 'other');
    if (!L.MEDIA_KINDS.includes(kind)) q.fail(400, 'Loại ảnh phải là logo, cover, photo hoặc other', { field: 'kind' });
    if (q.db.get('SELECT COUNT(*) n FROM site_media').n >= lim.max_media) q.fail(409, `Thư viện ảnh đã đủ ${lim.max_media} ảnh. Xóa bớt ảnh không dùng rồi tải lại.`);
    let dec;
    try { dec = L.decodeDataUrl(b.data_url, lim.max_image_bytes); } catch (e) { if (e.status) q.fail(e.status, e.message, { field: 'data_url' }); throw e; }
    const mime = L.sniff(dec.buf);
    if (!mime) q.fail(400, 'Nội dung không phải ảnh PNG, JPEG hoặc WebP', { field: 'data_url' });
    if (dec.declared !== mime && !(dec.declared === 'image/jpg' && mime === 'image/jpeg')) q.fail(400, 'Loại ảnh khai báo không khớp nội dung tệp', { field: 'data_url' });
    const name = L.text(b.name, 80) || 'anh', alt = L.text(b.alt, 160);
    const id = q.db.run('INSERT INTO site_media(kind, name, alt, mime, size, data, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', kind, name, alt || null, mime, dec.buf.length, dec.buf, who(q).id, L.nowLocal()).id;
    q.audit('site.media_add', 'site_media', id, { kind, mime, size: dec.buf.length });
    return { id, kind, name, alt: alt || null, mime, size: dec.buf.length };
  }, { maxBody: 1.7e6 });

  rm.put('/api/site/media/:id', MANAGE, (q) => {   // đổi mô tả (alt) và tên
    const id = L.intId(q.params.id), m = id && q.db.get('SELECT id FROM site_media WHERE id = ?', id);
    if (!m) q.fail(404, 'Không thấy ảnh');
    q.db.run('UPDATE site_media SET alt = ?, name = COALESCE(?, name) WHERE id = ?', L.text(q.body.alt, 160) || null, q.body.name == null ? null : L.text(q.body.name, 80) || 'anh', id);
    q.audit('site.media_edit', 'site_media', id);
    return { ok: true };
  });

  rm.get('/api/site/media/:id', MANAGE, (q) => {
    const id = L.intId(q.params.id), m = id && q.db.get('SELECT mime, data FROM site_media WHERE id = ?', id);
    if (!m) q.fail(404, 'Không thấy ảnh');
    return q.file(Buffer.from(m.data), m.mime);
  });

  rm.del('/api/site/media/:id', MANAGE, (q) => {
    const id = L.intId(q.params.id), m = id && q.db.get('SELECT id FROM site_media WHERE id = ?', id);
    if (!m) q.fail(404, 'Không thấy ảnh');
    const x = row(q.db);
    if (x.published && B.publicMediaIds(load(q.db, x.published), q.db, L.limitsOf(q.legal)).has(id) && x.status === 'published') q.fail(409, 'Ảnh đang hiện trên trang đã xuất bản. Xuất bản bản mới không dùng ảnh này, hoặc gỡ trang, rồi xóa.');
    const c = load(q.db, x.draft);
    const strip = c.logo === id || c.cover === id || c.gallery.includes(id) || c.people.some((p) => p.photo === id)
      || L.SEO_PAGES.some((k) => c.seo[k].image === id) || c.news.items.some((it) => it.image === id);
    q.db.tx(() => {
      if (strip) {
        if (c.logo === id) c.logo = null;
        if (c.cover === id) c.cover = null;
        c.gallery = c.gallery.filter((g) => g !== id);
        for (const p of c.people) if (p.photo === id) p.photo = null;
        for (const k of L.SEO_PAGES) if (c.seo[k].image === id) c.seo[k].image = null;
        for (const it of c.news.items) if (it.image === id) it.image = null;
        q.db.run('UPDATE site_content SET draft = ?, draft_version = draft_version + 1, draft_by = ?, draft_by_name = ?, draft_at = ? WHERE id = 1', JSON.stringify(c), who(q).id, who(q).name, L.nowLocal());
      }
      // Bản đã gỡ xuất bản vẫn có thể còn nhắc mã ảnh này: ảnh mất thì phần đó tự bỏ qua (build.js media() trả null).
      q.db.run('DELETE FROM site_media WHERE id = ?', id);
    });
    q.audit('site.media_delete', 'site_media', id);
    return { ok: true, draft_changed: strip, version: row(q.db).draft_version };
  });
};
