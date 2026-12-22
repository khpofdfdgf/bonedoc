// Mô-đun nền tảng "blog" (Đợt 9, nhóm PM): bài viết trên trang phần mềm /phan-mem/bai-viet. Admin hệ thống soạn ở /platform mục "Bài viết"
// (nháp, xuất bản, gỡ), API công khai chỉ trả bài đã xuất bản. Trang HTML dựng sẵn do marketing.js lo (qua pctx.services.blog). Xem docs/modules/blog.md.
// Bảng ở data/platform.db, tiền tố blog_. Markdown qua core/md.js; ảnh trong bài chỉ là ảnh đã tải lên cho CHÍNH bài đó.
const md = require('../../core/md');
const legalFile = require('../../core/legal');
const LG = (k, d) => { try { const v = legalFile.get().platform?.[k]; return v === undefined || v === null ? d : v; } catch { return d; } };

const STATUSES = { draft: 'Nháp', published: 'Đã xuất bản', unpublished: 'Đã gỡ' };
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX = { title: 150, seo_title: 70, description: 200, body: 100000, slug: 60, image: 1048576, media: 20 };
const MEDIA_URL = '/api/platform/public/posts/media/';
const AD_NOTICE = 'Quảng cáo dịch vụ khám bệnh, chữa bệnh có quy định riêng (Luật Khám bệnh, chữa bệnh 15/2023/QH15). Cần xác nhận nội dung với luật sư trước khi đăng.';

// Địa chỉ từ tiêu đề: tối đa 60 ký tự, cắt ở ranh giới từ khi được
function slugOf(title) {
  const full = md.slugify(title, 200);
  let s = full.slice(0, MAX.slug);
  if (full.length > MAX.slug && full[MAX.slug] !== '-' && s.lastIndexOf('-') >= 20) s = s.slice(0, s.lastIndexOf('-'));
  return s.replace(/^-+|-+$/g, '');
}

// Loại ảnh theo chữ ký tệp (không tin tên tệp hay loại do trình duyệt báo). SVG không nhận.
function imageType(b) {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function migrate(pdb) {
  pdb.exec(`
  CREATE TABLE IF NOT EXISTS blog_posts(
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, seo_title TEXT, description TEXT, body TEXT NOT NULL DEFAULT '',
    cover_media_id INTEGER, status TEXT NOT NULL DEFAULT 'draft', published_at TEXT, modified_at TEXT,
    created_by TEXT, updated_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS blog_posts_status ON blog_posts(status, published_at);
  CREATE TABLE IF NOT EXISTS blog_slugs(slug TEXT PRIMARY KEY, post_id INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS blog_slugs_post ON blog_slugs(post_id);
  CREATE TABLE IF NOT EXISTS blog_media(id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS blog_media_post ON blog_media(post_id);
  CREATE TABLE IF NOT EXISTS blog_log(id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL, at TEXT NOT NULL, admin TEXT, action TEXT NOT NULL, detail TEXT);
  CREATE INDEX IF NOT EXISTS blog_log_post ON blog_log(post_id, id);
  `);
}

function routes(pr, pctx) {
  const { pdb, fail, audit } = pctx;
  const iso = () => new Date().toISOString();
  const postOf = (id) => pdb.get('SELECT * FROM blog_posts WHERE id = ?', Number(id)) || fail(404, 'Không thấy bài viết');
  const log = (q, post, action, detail) => {
    pdb.run('INSERT INTO blog_log(post_id, at, admin, action, detail) VALUES (?,?,?,?,?)', post.id, iso(), q.admin.username, action, detail ? JSON.stringify(detail) : null);
    audit(q.admin, q.ip, 'post_' + action, null, { id: post.id, slug: post.slug, ...(detail || {}) });
  };
  const coverUrl = (p) => (p.cover_media_id ? MEDIA_URL + p.cover_media_id : null);

  // ---------- Slug ----------
  // Địa chỉ đã bị bài khác dùng (hiện tại hoặc là địa chỉ cũ đang chuyển hướng)?
  const slugTaken = (slug, selfId) => !!(pdb.get('SELECT 1 FROM blog_posts WHERE slug = ? AND id <> ?', slug, selfId || 0)
    || pdb.get('SELECT 1 FROM blog_slugs WHERE slug = ? AND post_id <> ?', slug, selfId || 0));
  function freeSlug(title, selfId) {
    const base = slugOf(title) || 'bai-viet';
    let s = base;
    for (let n = 2; slugTaken(s, selfId); n++) s = base.slice(0, MAX.slug - String(n).length - 1).replace(/-+$/, '') + '-' + n;
    return s;
  }
  const checkSlug = (v, selfId) => {
    const s = String(v ?? '').trim();
    if (!SLUG_RE.test(s) || s.length > MAX.slug) fail(400, 'Địa chỉ chỉ gồm chữ thường không dấu, số và gạch nối (tối đa 60 ký tự), ví dụ huong-dan-dat-lich.', { field: 'slug' });
    if (slugTaken(s, selfId)) fail(409, 'Địa chỉ này đã được bài khác dùng (hoặc là địa chỉ cũ của bài khác).', { field: 'slug' });
    return s;
  };

  // ---------- Kiểm đầu vào ----------
  const str = (v, field, label, max, { required = false } = {}) => {
    if (v != null && typeof v !== 'string') fail(400, `${label} không hợp lệ`, { field });
    const s = String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    if (required && !s) fail(400, `Vui lòng nhập ${label.toLowerCase()}`, { field });
    if (s.length > max) fail(400, `${label} quá dài (tối đa ${max} ký tự)`, { field });
    return s;
  };
  const bodyStr = (v) => {
    if (v != null && typeof v !== 'string') fail(400, 'Nội dung không hợp lệ', { field: 'body' });
    const s = String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    if (s.length > MAX.body) fail(400, `Nội dung quá dài (tối đa ${MAX.body} ký tự)`, { field: 'body' });
    return s;
  };

  // ---------- Hiển thị Markdown ----------
  // Ảnh trong bài: chỉ địa chỉ ảnh công khai của CHÍNH bài này (đã tải lên bài này).
  const imageOkFor = (postId) => (src) => {
    const m = /^\/api\/platform\/public\/posts\/media\/(\d{1,9})$/.exec(String(src));
    return !!(m && postId && pdb.get('SELECT 1 FROM blog_media WHERE id = ? AND post_id = ?', Number(m[1]), postId)) && src;
  };
  const renderBody = (body, postId) => md.render(body, { imageOk: imageOkFor(postId), idPrefix: 'b', maxImages: 12 });

  // ---------- API admin hệ thống ----------
  const outRow = (p) => ({ id: p.id, slug: p.slug, title: p.title, status: p.status, status_label: STATUSES[p.status] || p.status, published_at: p.published_at, modified_at: p.modified_at,
    updated_at: p.updated_at, updated_by: p.updated_by, url: p.status === 'published' ? '/phan-mem/bai-viet/' + p.slug : null });
  const outFull = (p) => ({ ...outRow(p), seo_title: p.seo_title || '', description: p.description || '', body: p.body, cover_media_id: p.cover_media_id, cover_url: coverUrl(p),
    created_by: p.created_by, created_at: p.created_at,
    media: pdb.all('SELECT id, mime, size, created_at FROM blog_media WHERE post_id = ? ORDER BY id', p.id).map((m) => ({ ...m, url: MEDIA_URL + m.id })),
    old_slugs: pdb.all('SELECT slug FROM blog_slugs WHERE post_id = ? ORDER BY slug', p.id).map((r) => r.slug),
    log: pdb.all('SELECT at, admin, action, detail FROM blog_log WHERE post_id = ? ORDER BY id DESC LIMIT 50', p.id).map((l) => ({ at: l.at, admin: l.admin, action: l.action, detail: l.detail ? JSON.parse(l.detail) : null })) });

  pr.get('/api/platform/posts', 'sysadmin', (q) => {
    const st = q.query.status;
    if (st && !STATUSES[st]) fail(400, 'Trạng thái không hợp lệ', { field: 'status' });
    const rows = pdb.all(`SELECT * FROM blog_posts ${st ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 500`, ...(st ? [st] : []));
    const counts = Object.fromEntries(Object.keys(STATUSES).map((k) => [k, 0]));
    for (const c of pdb.all('SELECT status, COUNT(*) n FROM blog_posts GROUP BY status')) counts[c.status] = c.n;
    return { items: rows.map(outRow), counts, statuses: STATUSES, notice: String(LG('blog_ad_notice', AD_NOTICE)), limits: MAX };
  });
  pr.get('/api/platform/posts/:id', 'sysadmin', (q) => outFull(postOf(q.params.id)));

  pr.post('/api/platform/posts', 'sysadmin', (q) => {
    const b = q.body;
    const title = str(b.title, 'title', 'Tiêu đề', MAX.title, { required: true });
    const slug = b.slug ? checkSlug(b.slug, 0) : freeSlug(title, 0);
    const t = iso();
    const id = pdb.run(`INSERT INTO blog_posts(slug, title, seo_title, description, body, status, created_by, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,'draft',?,?,?,?)`,
      slug, title, str(b.seo_title, 'seo_title', 'Tiêu đề SEO', MAX.seo_title) || null, str(b.description, 'description', 'Mô tả', MAX.description) || null, bodyStr(b.body), q.admin.username, q.admin.username, t, t).id;
    const p = postOf(id);
    log(q, p, 'create', { title });
    return outFull(p);
  });

  pr.put('/api/platform/posts/:id', 'sysadmin', (q) => {
    const p = postOf(q.params.id), b = q.body, set = {};
    if (b.title !== undefined) set.title = str(b.title, 'title', 'Tiêu đề', MAX.title, { required: true });
    if (b.seo_title !== undefined) set.seo_title = str(b.seo_title, 'seo_title', 'Tiêu đề SEO', MAX.seo_title) || null;
    if (b.description !== undefined) set.description = str(b.description, 'description', 'Mô tả', MAX.description) || null;
    if (b.body !== undefined) set.body = bodyStr(b.body);
    if (b.cover_media_id !== undefined) {
      if (b.cover_media_id === null || b.cover_media_id === '') set.cover_media_id = null;
      else {
        const m = pdb.get('SELECT id FROM blog_media WHERE id = ? AND post_id = ?', Number(b.cover_media_id), p.id);
        if (!m) fail(400, 'Ảnh bìa phải là ảnh đã tải lên cho bài này', { field: 'cover_media_id' });
        set.cover_media_id = m.id;
      }
    }
    let oldSlug = null;
    if (b.slug !== undefined && String(b.slug).trim() !== p.slug) { set.slug = checkSlug(b.slug, p.id); oldSlug = p.slug; }
    const ks = Object.keys(set);
    if (!ks.length) fail(400, 'Không có gì để cập nhật');
    const t = iso();
    if (p.published_at) set.modified_at = t;   // bài đã từng xuất bản: ghi lại ngày sửa
    pdb.tx(() => {
      const cols = Object.keys(set);
      pdb.run(`UPDATE blog_posts SET ${cols.map((k) => k + ' = ?').join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`, ...cols.map((k) => set[k]), q.admin.username, t, p.id);
      if (oldSlug) {
        // Địa chỉ cũ chỉ cần chuyển hướng khi bài đã từng công khai; địa chỉ mới bỏ khỏi danh sách cũ của chính bài này
        if (p.published_at) pdb.run('INSERT OR REPLACE INTO blog_slugs(slug, post_id) VALUES (?,?)', oldSlug, p.id);
        pdb.run('DELETE FROM blog_slugs WHERE slug = ?', set.slug);
      }
    });
    log(q, p, 'update', { fields: ks, ...(oldSlug ? { slug_from: oldSlug, slug_to: set.slug } : {}) });
    return outFull(postOf(p.id));
  });

  pr.post('/api/platform/posts/:id/publish', 'sysadmin', (q) => {
    const p = postOf(q.params.id);
    if (p.status === 'published') fail(409, 'Bài đã xuất bản');
    if (!p.title.trim() || !String(p.description || '').trim() || !p.body.trim()) fail(400, 'Cần có tiêu đề, mô tả (cho máy tìm kiếm) và nội dung trước khi xuất bản.');
    const t = iso();
    pdb.run("UPDATE blog_posts SET status = 'published', published_at = COALESCE(published_at, ?), modified_at = ?, updated_by = ?, updated_at = ? WHERE id = ?", t, t, q.admin.username, t, p.id);
    log(q, p, 'publish', null);
    return outFull(postOf(p.id));
  });
  pr.post('/api/platform/posts/:id/unpublish', 'sysadmin', (q) => {
    const p = postOf(q.params.id);
    if (p.status !== 'published') fail(409, 'Bài chưa xuất bản');
    pdb.run("UPDATE blog_posts SET status = 'unpublished', updated_by = ?, updated_at = ? WHERE id = ?", q.admin.username, iso(), p.id);
    log(q, p, 'unpublish', null);
    return outFull(postOf(p.id));
  });
  pr.del('/api/platform/posts/:id', 'sysadmin', (q) => {
    const p = postOf(q.params.id);
    if (p.status === 'published') fail(409, 'Hãy gỡ bài trước khi xóa');
    pdb.tx(() => {
      for (const t of ['blog_media', 'blog_slugs', 'blog_log']) pdb.run(`DELETE FROM ${t} WHERE post_id = ?`, p.id);
      pdb.run('DELETE FROM blog_posts WHERE id = ?', p.id);
    });
    audit(q.admin, q.ip, 'post_delete', null, { id: p.id, slug: p.slug, status: p.status });
    return { ok: true };
  });

  // Xem trước Markdown (cùng bộ dựng với trang công khai). post_id để ảnh của bài hiện đúng.
  pr.post('/api/platform/posts/preview', 'sysadmin', (q) => {
    const postId = q.body.post_id == null ? 0 : Number(q.body.post_id);
    const r = renderBody(bodyStr(q.body.body), Number.isInteger(postId) ? postId : 0);
    return { html: r.html, toc: r.toc };
  });

  // Tải ảnh lên bài: { data: <base64 hoặc data URL> }. Chữ ký PNG / JPEG / WebP, tối đa 1 MB.
  pr.post('/api/platform/posts/:id/media', 'sysadmin', (q) => {
    const p = postOf(q.params.id);
    let s = q.body.data;
    if (typeof s !== 'string' || !s) fail(400, 'Thiếu dữ liệu ảnh', { field: 'data' });
    s = s.replace(/^data:[^;,]{1,60};base64,/, '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s)) fail(400, 'Dữ liệu ảnh không đúng định dạng base64', { field: 'data' });
    const buf = Buffer.from(s, 'base64');
    if (buf.length > MAX.image) fail(400, 'Ảnh quá lớn (tối đa 1 MB)', { field: 'data' });
    const mime = imageType(buf);
    if (!mime) fail(400, 'Chỉ nhận ảnh PNG, JPEG hoặc WebP', { field: 'data' });
    if (pdb.get('SELECT COUNT(*) n FROM blog_media WHERE post_id = ?', p.id).n >= MAX.media) fail(400, `Mỗi bài tối đa ${MAX.media} ảnh`);
    const id = pdb.run('INSERT INTO blog_media(post_id, mime, size, data, created_at) VALUES (?,?,?,?,?)', p.id, mime, buf.length, buf, iso()).id;
    log(q, p, 'media_add', { media_id: id, mime, size: buf.length });
    return { id, url: MEDIA_URL + id, mime, size: buf.length };
  }, { maxBody: 2e6 });
  // Xem ảnh của bài nháp trong trình soạn (công khai chỉ có ảnh của bài đã xuất bản)
  pr.get('/api/platform/posts/:id/media/:mid', 'sysadmin', (q) => {
    const m = pdb.get('SELECT mime, data FROM blog_media WHERE id = ? AND post_id = ?', Number(q.params.mid), postOf(q.params.id).id) || fail(404, 'Không thấy ảnh');
    return q.file(Buffer.from(m.data), m.mime, undefined, { inline: true });
  });
  pr.del('/api/platform/posts/:id/media/:mid', 'sysadmin', (q) => {
    const p = postOf(q.params.id);
    const m = pdb.get('SELECT id FROM blog_media WHERE id = ? AND post_id = ?', Number(q.params.mid), p.id) || fail(404, 'Không thấy ảnh');
    pdb.tx(() => {
      if (p.cover_media_id === m.id) pdb.run('UPDATE blog_posts SET cover_media_id = NULL WHERE id = ?', p.id);
      pdb.run('DELETE FROM blog_media WHERE id = ?', m.id);
    });
    log(q, p, 'media_delete', { media_id: m.id });
    return { ok: true };
  });

  // ---------- API công khai ----------
  const pubRow = (p) => ({ slug: p.slug, title: p.title, description: p.description || '', cover_url: coverUrl(p), published_at: p.published_at, modified_at: p.modified_at || p.published_at });
  const intIn = (v, d, lo, hi) => { const n = Number(v); return Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : d; };

  pr.get('/api/platform/public/posts', pr.PUBLIC, (q) => {
    const size = intIn(q.query.size, 10, 1, 20);
    const total = pdb.get("SELECT COUNT(*) n FROM blog_posts WHERE status = 'published'").n;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = intIn(q.query.page, 1, 1, pages);
    const rows = pdb.all("SELECT * FROM blog_posts WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT ? OFFSET ?", size, (page - 1) * size);
    return { items: rows.map(pubRow), page, pages, total, size };
  });

  // Tra bài theo địa chỉ: { post } | { redirect: <địa chỉ mới> } | null. Chỉ bài đã xuất bản (nháp, đã gỡ: không có).
  function resolve(slug) {
    const s = String(slug ?? '');
    if (!SLUG_RE.test(s) || s.length > MAX.slug) return null;
    let p = pdb.get("SELECT * FROM blog_posts WHERE slug = ? AND status = 'published'", s);
    if (p) return { post: p };
    p = pdb.get("SELECT p.* FROM blog_slugs s JOIN blog_posts p ON p.id = s.post_id WHERE s.slug = ? AND p.status = 'published'", s);
    return p ? { redirect: p.slug } : null;
  }
  const withHtml = (p) => { const r = renderBody(p.body, p.id); return { ...pubRow(p), seo_title: p.seo_title || '', html: r.html, toc: r.toc, text: r.text }; };

  pr.get('/api/platform/public/posts/media/:id', pr.PUBLIC, (q) => {
    const m = pdb.get("SELECT m.mime, m.data FROM blog_media m JOIN blog_posts p ON p.id = m.post_id WHERE m.id = ? AND p.status = 'published'", Number(q.params.id));
    if (!m) fail(404, 'Không thấy ảnh');
    // cache: tiêu đề Cache-Control (json() của nền tảng đọc khi có; xem docs/modules/blog.md)
    // 5 phút như ảnh trang phòng khám: gỡ bài thì ảnh hết trong bộ đệm nhanh (rà soát Đợt 9, A-8).
    return { ...q.file(Buffer.from(m.data), m.mime, undefined, { inline: true }), cache: 'public, max-age=300' };
  });
  pr.get('/api/platform/public/posts/:slug', pr.PUBLIC, (q) => {
    const r = resolve(q.params.slug);
    if (!r) fail(404, 'Không thấy bài viết');
    if (r.redirect) return { redirect: '/phan-mem/bai-viet/' + r.redirect };
    const { text, ...out } = withHtml(r.post);
    return out;
  });

  // Dịch vụ cho trang HTML dựng sẵn (marketing.js): không đi qua HTTP.
  pctx.services.blog = {
    resolve: (slug) => { const r = resolve(slug); return r && (r.redirect ? r : { post: withHtml(r.post) }); },
    list: (limit = 30) => pdb.all("SELECT * FROM blog_posts WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT ?", limit).map(pubRow),
    sitemap: () => pdb.all("SELECT slug, published_at, modified_at FROM blog_posts WHERE status = 'published' ORDER BY id").map((p) => ({ slug: p.slug, lastmod: p.modified_at || p.published_at })),
  };
}

module.exports = { name: 'blog', migrate, routes, imageType, slugOf };
