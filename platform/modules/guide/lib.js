'use strict';
// Kho bài hướng dẫn (Đợt 9, nhóm HD): đọc docs/guide/<nhóm>/<bài>.md, kiểm front matter, dựng mục lục, tìm không dấu, chọn bài cho nút "?".
// Không giữ trạng thái ngoài bộ nhớ: bài thêm / sửa trong thư mục được đọc lại khi tệp đổi (kiểm tối đa mỗi 5 giây).
// Nội dung bài KHÔNG được tin: mọi HTML qua core/md.js; ảnh chỉ tệp hợp lệ trong <thư mục>/img.
const fs = require('node:fs');
const path = require('node:path');
const md = require('../../../core/md');

const SLUG = /^[a-z0-9-]{1,60}$/;
const IMG_NAME = /^[a-z0-9][a-z0-9._-]{0,80}\.(png|jpe?g|webp)$/;
const CODE = /^[A-Za-z0-9_.:-]{1,60}$/;
const MAX_IMG = 150 * 1024;
const MAX_SRC = 200000;
const RECHECK_MS = 5000;

// Nhóm có trong kế hoạch: thứ tự và tên hiển thị. Nhóm khác (tên hợp lệ) vẫn hiện, xếp sau, tên lấy từ mã.
const GROUPS = [
  ['bat-dau', 'Bắt đầu'], ['tiep-don', 'Tiếp đón'], ['kham-benh', 'Khám bệnh'], ['can-lam-sang', 'Cận lâm sàng'], ['nha-thuoc', 'Nhà thuốc'],
  ['giao-thuoc', 'Giao thuốc'], ['tai-chinh', 'Tài chính'], ['nhan-su', 'Nhân sự'], ['cham-soc-khach-hang', 'Chăm sóc khách hàng'], ['quan-tri', 'Quản trị phòng khám'],
  ['trang-web', 'Trang web phòng khám'], ['app-dien-thoai', 'App điện thoại cho nhân viên'], ['doi-tac', 'Đối tác'], ['app-nguoi-benh', 'App người bệnh'],
  ['quan-tri-he-thong', 'Quản trị hệ thống'], ['van-hanh', 'Vận hành và cài đặt'],
];
const GROUP_ORDER = new Map(GROUPS.map(([k], i) => [k, i]));
const GROUP_LABEL = new Map(GROUPS);
// Nhóm nội bộ (rà soát Đợt 9, A-4): KHÔNG có trên /huong-dan công khai (trang, API, tìm kiếm, sitemap); chỉ sysadmin đọc trong /platform.
const INTERNAL_GROUPS = new Set(['van-hanh', 'quan-tri-he-thong']);
const isInternal = (group) => INTERNAL_GROUPS.has(group);

// Vai trò: core/accounts.js (ROLES của core/app.js) + vai trò ngoài phòng khám. Tên cố định phòng khi không nạp được core/app.js.
const EXTRA_ROLES = { patient: 'Người bệnh', partner: 'Đối tác', sysadmin: 'Quản trị hệ thống', operator: 'Người vận hành' };
function roleLabels() {
  let base = {};
  try { base = require('../../../core/app').ROLES || {}; } catch { /* dùng EXTRA_ROLES */ }
  return { ...base, ...EXTRA_ROLES };
}

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

// Front matter đơn giản (đủ cho định dạng bài): `khóa: giá trị`, danh sách `[a, b]`, chú thích ` # ...`. -> { meta, body } | { error }
function parseFront(src) {
  const m = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { error: 'thiếu front matter (--- ... ---) ở đầu bài' };
  const meta = {};
  for (const raw of m[1].split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const kv = /^([A-Za-z_]+):[ \t]*(.*)$/.exec(raw);
    if (!kv) return { error: `dòng front matter không hiểu: "${raw.slice(0, 40)}"` };
    let v = kv[2].replace(/\s+#.*$/, '').trim();
    if (v.startsWith('[')) {
      if (!v.endsWith(']')) return { error: `danh sách "${kv[1]}" thiếu dấu ]` };
      v = v.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    } else v = v.replace(/^["']|["']$/g, '');
    meta[kv[1]] = v;
  }
  return { meta, body: src.slice(m[0].length) };
}

function create({ dir, log = () => {}, now = Date.now } = {}) {
  const warned = new Set();
  const warn = (key, msg) => { if (!warned.has(key + msg)) { warned.add(key + msg); log('[hướng dẫn] ' + msg); } };
  const imgDir = path.join(dir, 'img');
  const empty = () => ({ pages: [], byKey: new Map(), groups: [] });
  // pages / byKey / groups: mọi bài; pub: chỉ bài công khai; int: chỉ bài nội bộ.
  let state = { sig: null, checked: 0, ...empty(), pub: empty(), int: empty() };

  // Danh sách tệp bài: [{ group, slug, file, mtime, size }]; nhóm / bài tên sai bị bỏ (báo một lần).
  function scan() {
    const out = [];
    let dirs = [];
    try { dirs = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      if (d.name === 'img') continue;
      if (!SLUG.test(d.name)) { warn(d.name, `bỏ thư mục "${d.name}": tên nhóm chỉ gồm chữ thường không dấu, số, gạch nối`); continue; }
      let files = [];
      try { files = fs.readdirSync(path.join(dir, d.name), { withFileTypes: true }); } catch { continue; }
      for (const f of files) {
        if (!f.isFile() || !f.name.endsWith('.md')) continue;
        const slug = f.name.slice(0, -3);
        const file = path.join(dir, d.name, f.name);
        if (!SLUG.test(slug)) { warn(file, `bỏ bài "${d.name}/${f.name}": tên tệp chỉ gồm chữ thường không dấu, số, gạch nối`); continue; }
        let st; try { st = fs.statSync(file); } catch { continue; }
        out.push({ group: d.name, slug, file, mtime: st.mtimeMs, size: st.size });
      }
    }
    return out;
  }

  function load(e) {
    if (e.size > MAX_SRC) { warn(e.file, `bỏ bài "${e.group}/${e.slug}": quá ${MAX_SRC / 1000} KB`); return null; }
    let src; try { src = fs.readFileSync(e.file, 'utf8'); } catch { return null; }
    const fm = parseFront(src);
    const bad = (why) => { warn(e.file, `bỏ bài "${e.group}/${e.slug}": ${why}`); return null; };
    if (fm.error) return bad(fm.error);
    const { meta } = fm;
    if (typeof meta.title !== 'string' || !meta.title) return bad('thiếu title');
    if (meta.title.length > 70) return bad('title dài quá 70 ký tự');
    if (typeof meta.description !== 'string' || !meta.description) return bad('thiếu description');
    if (meta.description.length > 160) return bad('description dài quá 160 ký tự');
    let order = 100;
    if (meta.order !== undefined) { order = Number(meta.order); if (!Number.isFinite(order)) return bad('order không phải số'); }
    const list = (k, ok, what) => {
      const v = meta[k] === undefined ? [] : [].concat(meta[k]);
      const good = [...new Set(v.filter((x) => typeof x === 'string' && ok(x)))];
      if (good.length < v.length) warn(e.file, `bài "${e.group}/${e.slug}": bỏ ${what} không hợp lệ trong "${k}"`);
      return good;
    };
    const R = roleLabels();
    return { group: e.group, slug: e.slug, internal: isInternal(e.group), title: meta.title, description: meta.description, order, mtime: e.mtime,
      roles: list('roles', (x) => Object.prototype.hasOwnProperty.call(R, x), 'vai trò'),
      menus: list('menus', (x) => CODE.test(x), 'mã menu'), apps: list('apps', (x) => CODE.test(x), 'mã app'),
      src: fm.body, rendered: null };
  }

  function rebuild(files) {
    const pages = files.map(load).filter(Boolean);
    const gOrder = (g) => (GROUP_ORDER.has(g) ? GROUP_ORDER.get(g) : 1000);
    pages.sort((a, b) => gOrder(a.group) - gOrder(b.group) || a.group.localeCompare(b.group) || a.order - b.order || a.title.localeCompare(b.title, 'vi'));
    const assemble = (list) => {
      const byKey = new Map(list.map((p) => [p.group + '/' + p.slug, p]));
      const groups = [];
      for (const p of list) {
        let g = groups[groups.length - 1];
        if (!g || g.slug !== p.group) { g = { slug: p.group, label: GROUP_LABEL.get(p.group) || p.group.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), pages: [] }; groups.push(g); }
        g.pages.push(p);
      }
      return { pages: list, byKey, groups };
    };
    return { ...assemble(pages), pub: assemble(pages.filter((p) => !p.internal)), int: assemble(pages.filter((p) => p.internal)) };
  }

  // Đọc lại khi tệp đổi. Kiểm tối đa mỗi 5 giây (force: bỏ giới hạn, dùng khi khởi động).
  function fresh(force = false) {
    const t = now();
    if (!force && state.sig !== null && t - state.checked < RECHECK_MS) return state;
    const files = scan();
    const sig = files.map((f) => `${f.group}/${f.slug}:${f.mtime}:${f.size}`).sort().join('|');
    if (sig !== state.sig) state = { ...rebuild(files), sig, checked: t };
    else state.checked = t;
    return state;
  }

  // scope: 'pub' (mặc định, trang công khai) hoặc 'int' (nhóm nội bộ, chỉ cho sysadmin). Bài nội bộ không bao giờ lộ qua 'pub'.
  const pageOf = (group, slug, scope = 'pub') => fresh()[scope === 'int' ? 'int' : 'pub'].byKey.get(String(group) + '/' + String(slug)) || null;

  // Ảnh: tên đúng dạng, tệp thường (không liên kết tượng trưng), ≤ 150 KB, chữ ký tệp khớp đuôi. -> { type, body } | null
  function asset(name) {
    if (typeof name !== 'string' || !IMG_NAME.test(name) || name.includes('..')) return null;
    const f = path.join(imgDir, name);
    try {
      const st = fs.lstatSync(f);
      if (!st.isFile() || st.size === 0 || st.size > MAX_IMG) return null;
      const body = fs.readFileSync(f);
      const ext = path.extname(name).toLowerCase();
      const png = body.length > 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const jpg = body.length > 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
      const webp = body.length > 12 && body.toString('latin1', 0, 4) === 'RIFF' && body.toString('latin1', 8, 12) === 'WEBP';
      if (ext === '.png' && png) return { type: 'image/png', body };
      if ((ext === '.jpg' || ext === '.jpeg') && jpg) return { type: 'image/jpeg', body };
      if (ext === '.webp' && webp) return { type: 'image/webp', body };
    } catch { /* không có tệp */ }
    return null;
  }

  // Bài đã dựng HTML (giữ theo mtime). Ảnh: chỉ /huong-dan/img/<tệp hợp lệ>; tối đa 2 ảnh mỗi bài.
  function render(p) {
    if (p.rendered) return p.rendered;
    const imageOk = (src) => { const m = /^\/huong-dan\/img\/([^/?#]+)$/.exec(src); return !!m && !!asset(m[1]); };
    p.rendered = md.render(p.src, { imageOk, maxImages: 2, idPrefix: '' });
    return p.rendered;
  }

  const brief = (p) => ({ group: p.group, slug: p.slug, title: p.title, description: p.description });
  const urlOf = (p) => `/huong-dan/${p.group}/${p.slug}`;
  // Địa chỉ mở bài: bài nội bộ mở trong cổng /platform (#guide/<nhóm>/<bài>), bài công khai ở /huong-dan.
  const urlFor = (p) => (p.internal ? `/platform#guide/${p.group}/${p.slug}` : urlOf(p));

  function index(scope = 'pub') {
    const s = fresh()[scope === 'int' ? 'int' : 'pub'], R = roleLabels();
    const roles = Object.keys(R).map((code) => ({ code, label: R[code], articles: s.pages.filter((p) => p.roles.includes(code)).map(brief) })).filter((r) => r.articles.length);
    return { total: s.pages.length, groups: s.groups.map((g) => ({ slug: g.slug, label: g.label, articles: g.pages.map((p) => ({ ...brief(p), roles: p.roles })) })), roles };
  }

  function page(group, slug, scope = 'pub') {
    const p = pageOf(group, slug, scope);
    if (!p) return null;
    const s = fresh()[scope === 'int' ? 'int' : 'pub'], g = s.groups.find((x) => x.slug === p.group), i = g.pages.indexOf(p), R = roleLabels(), r = render(p);
    return { title: p.title, description: p.description, group: { slug: g.slug, label: g.label }, html: r.html, toc: r.toc, roles: p.roles, role_labels: p.roles.map((c) => R[c]),
      updated: new Date(p.mtime).toISOString().slice(0, 10), prev: i > 0 ? brief(g.pages[i - 1]) : null, next: i < g.pages.length - 1 ? brief(g.pages[i + 1]) : null };
  }

  // Tìm không dấu: mọi từ khóa phải có (tiêu đề 6 điểm, mô tả 3, nội dung 1). Tối đa 20 kết quả, kèm đoạn trích quanh từ khóa đầu tiên.
  function search(q) {
    const terms = fold(String(q ?? '').slice(0, 100)).split(' ').filter((t) => t.length >= 2).slice(0, 6);
    if (!terms.length) return [];
    const out = [];
    for (const p of fresh().pub.pages) {
      const title = fold(p.title), desc = fold(p.description), text = render(p).text, body = fold(text);
      let score = 0, ok = true;
      for (const t of terms) {
        const sc = (title.includes(t) ? 6 : 0) + (desc.includes(t) ? 3 : 0) + (body.includes(t) ? 1 : 0);
        if (!sc) { ok = false; break; }
        score += sc;
      }
      if (!ok) continue;
      // fold giữ nguyên độ dài chuỗi trừ khoảng trắng gộp; tìm vị trí trên bản đã gộp khoảng trắng của text rồi cắt cùng vị trí
      const flat = String(text).replace(/\s+/g, ' ').trim();
      const at = fold(flat).indexOf(terms.find((t) => body.includes(t)) || terms[0]);
      const snippet = at < 0 ? md.excerpt(p.description, 140) : md.excerpt(flat.slice(Math.max(0, at - 50)), 140);
      out.push({ score, ...brief(p), url: urlOf(p), snippet });
    }
    out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'vi'));
    return out.slice(0, 20).map(({ score, ...r }) => r);
  }

  // Nút "?": bài phù hợp nhất cho menu / app / màn hình. Nhóm đứng trước (theo kế hoạch), rồi order. Không có -> null.
  function find({ menu, app, screen } = {}) {
    const s = fresh();
    const pick = (field, v) => (typeof v === 'string' && CODE.test(v) ? s.pages.find((p) => p[field].includes(v)) || null : null);
    const p = pick('menus', menu) || pick('apps', app) || ((screen === 'patient' || screen === 'platform') ? pick('apps', screen) : null);
    return p ? urlFor(p) : null;
  }

  // Khi nào bài mới nhất được sửa (cho sitemap trang chủ / nhóm).
  const newest = (pages) => pages.reduce((m, p) => Math.max(m, p.mtime), 0);

  fresh(true);
  // groups() / pages(): MỌI bài (kể cả nội bộ; dùng cho kiểm phủ và kiểm liên kết). Trang công khai dùng pubGroups() / pubPages().
  return { fresh, groups: () => fresh().groups, pages: () => fresh().pages, pubGroups: () => fresh().pub.groups, pubPages: () => fresh().pub.pages,
    pageOf, render, index, page, search, find, asset, urlOf, urlFor, newest, labels: roleLabels, GROUPS, INTERNAL_GROUPS };
}

module.exports = { create, parseFront, fold, GROUPS, EXTRA_ROLES, INTERNAL_GROUPS, isInternal };
