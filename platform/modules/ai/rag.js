'use strict';
// RAG dùng SQLite FTS5, không cần thư viện hay máy chủ vector.
// Phạm vi: global = y khoa dùng chung toàn nền tảng; clinic = riêng một phòng khám (doanh thu, nhân sự...).
const L = require('./lib');

const CATEGORIES = { medical: 'Y khoa', admin: 'Hành chính', revenue: 'Doanh thu', hr: 'Nhân sự', other: 'Khác' };
const AUDIENCES = { staff: 'Nhân viên', patient: 'Bệnh nhân', all: 'Tất cả' };
const CONTRIBUTOR_ROLES = new Set(['owner', 'admin', 'manager', 'doctor', 'pharmacist']);

function migrate(pdb) {
  pdb.exec(`
    CREATE TABLE IF NOT EXISTS ai_knowledge(
      id INTEGER PRIMARY KEY, scope TEXT NOT NULL, tenant_code TEXT, category TEXT NOT NULL DEFAULT 'medical',
      audience TEXT NOT NULL DEFAULT 'staff', title TEXT NOT NULL, body TEXT NOT NULL,
      source_url TEXT, source_name TEXT, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ai_knowledge_scope ON ai_knowledge(scope, tenant_code, category);
    CREATE VIRTUAL TABLE IF NOT EXISTS ai_knowledge_fts USING fts5(
      doc_id UNINDEXED, chunk_no UNINDEXED, title, body, search, tokenize = 'unicode61 remove_diacritics 2');
  `);
}

function indexDoc(pdb, doc) {
  pdb.run('DELETE FROM ai_knowledge_fts WHERE doc_id = ?', doc.id);
  const parts = L.chunk(`${doc.title}\n\n${doc.body}`);
  const t = new Date().toISOString();
  parts.forEach((body, i) => pdb.run('INSERT INTO ai_knowledge_fts(doc_id, chunk_no, title, body, search) VALUES (?,?,?,?,?)',
    doc.id, i, doc.title, body, L.fold(doc.title + ' ' + body)));
  pdb.run('UPDATE ai_knowledge SET updated_at = ? WHERE id = ?', t, doc.id);
  return parts.length;
}

function add(pdb, d) {
  const scope = d.scope === 'global' ? 'global' : 'clinic';
  const category = CATEGORIES[d.category] ? d.category : 'other';
  if (scope === 'global' && category !== 'medical') { const e = new Error('Tri thức dùng chung toàn nền tảng chỉ dành cho y khoa.'); e.status = 400; throw e; }
  const tenant = scope === 'clinic' ? String(d.tenant_code || '').toUpperCase().slice(0, 12) : null;
  if (scope === 'clinic' && !tenant) { const e = new Error('Thiếu phòng khám cho tri thức riêng.'); e.status = 400; throw e; }
  const title = L.oneLine(d.title, 200);
  const body = String(d.body ?? '').trim();
  if (title.length < 3) { const e = new Error('Tiêu đề quá ngắn.'); e.status = 400; throw e; }
  if (body.length < 20) { const e = new Error('Nội dung cần ít nhất 20 ký tự.'); e.status = 400; throw e; }
  const sourceUrl = String(d.source_url ?? '').trim();
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) { const e = new Error('Đường dẫn nguồn phải bắt đầu bằng http:// hoặc https://'); e.status = 400; throw e; }
  const t = new Date().toISOString();
  const id = pdb.run(`INSERT INTO ai_knowledge(scope, tenant_code, category, audience, title, body, source_url, source_name, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, scope, tenant, category, AUDIENCES[d.audience] ? d.audience : 'staff', title, body.slice(0, 200000),
    sourceUrl ? sourceUrl.slice(0, 500) : null, d.source_name ? L.oneLine(d.source_name, 120) : null,
    d.created_by ? String(d.created_by).slice(0, 80) : null, t, t).id;
  const doc = pdb.get('SELECT * FROM ai_knowledge WHERE id = ?', id);
  indexDoc(pdb, doc);
  return doc;
}

function remove(pdb, id) {
  pdb.tx(() => { pdb.run('DELETE FROM ai_knowledge_fts WHERE doc_id = ?', id); pdb.run('DELETE FROM ai_knowledge WHERE id = ?', id); });
}

function canRead(doc, { realm, roles = [], tenant }) {
  if (!doc) return false;
  if (doc.scope === 'clinic' && String(doc.tenant_code) !== String(tenant || '')) return false;
  if (realm === 'patient') return doc.audience === 'patient' || doc.audience === 'all';
  if (realm !== 'staff') return false;
  if (doc.scope === 'global') return true;
  const r = new Set(roles);
  if (doc.category === 'revenue') return ['owner', 'admin', 'manager', 'accountant'].some((x) => r.has(x));
  if (doc.category === 'hr') return ['owner', 'admin', 'manager', 'hr'].some((x) => r.has(x));
  if (doc.category === 'medical') return true;   // nhân viên y tế đều đọc tri thức y khoa; dữ liệu bệnh nhân vẫn theo quyền riêng
  return true;
}

function list(pdb, q = {}) {
  const where = [], args = [];
  if (q.scope) { where.push('scope = ?'); args.push(q.scope); }
  if (q.tenant) { where.push('(scope = \'global\' OR tenant_code = ?)'); args.push(String(q.tenant).toUpperCase()); }
  if (q.category) { where.push('category = ?'); args.push(q.category); }
  const rows = pdb.all(`SELECT * FROM ai_knowledge ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 500`, ...args);
  return rows.filter((d) => !q.realm || canRead(d, q));
}

function search(pdb, { tenant, realm, roles = [], query, limit = 6, categories = null }) {
  const terms = [...new Set(L.words(query))].filter((w) => w.length >= 2).slice(0, 12);
  if (!terms.length) return [];
  const match = terms.map((w) => '"' + w.replace(/"/g, '') + '"').join(' OR ');
  let rows;
  try {
    rows = pdb.all(`SELECT f.doc_id, f.chunk_no, f.body, bm25(ai_knowledge_fts, 0.0, 0.0, 4.0, 1.0, 2.0) AS score
      FROM ai_knowledge_fts f WHERE ai_knowledge_fts MATCH ? ORDER BY score LIMIT 80`, match);
  } catch { return []; }
  const out = [];
  for (const r of rows) {
    const doc = pdb.get('SELECT * FROM ai_knowledge WHERE id = ?', r.doc_id);
    if (!doc || !canRead(doc, { realm, roles, tenant })) continue;
    if (categories?.length && !categories.includes(doc.category)) continue;
    out.push({ id: doc.id, title: doc.title, scope: doc.scope, tenant_code: doc.tenant_code, category: doc.category,
      source_url: doc.source_url, source_name: doc.source_name, chunk_no: r.chunk_no, text: r.body, score: r.score });
    if (out.length >= limit) break;
  }
  return out;
}

module.exports = { migrate, add, remove, indexDoc, list, search, canRead, CATEGORIES, AUDIENCES, CONTRIBUTOR_ROLES };