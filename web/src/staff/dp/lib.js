// Phần thuần (không React) của app Đọc phim (/m, nhóm DPM): chuẩn hóa 2 nguồn (ca đối tác theo hợp đồng WAVE5_BRIEF 6.1, chỉ định nội bộ
// theo /api/clinical/imaging/*), gộp + sắp xếp, kiểm báo cáo trước khi ký. Kiểm thử bằng node: tests/m-dpm.test.js.
import { tsMs } from '../time.js';

export const PRIORITY = { stat: { label: 'Khẩn', rank: 0, tone: 'bad' }, urgent: { label: 'Ưu tiên', rank: 1, tone: 'warn' }, routine: { label: 'Thường', rank: 2, tone: 'muted' } };
export const SRC_LABEL = { ptl: 'Đối tác', in: 'Nội bộ' };
export const priorityOf = (p) => (PRIORITY[p] ? p : 'routine');
export const priorityLabel = (p) => PRIORITY[priorityOf(p)].label;

export const MODALITY = { CT: 'CT', MR: 'MRI', XR: 'X-quang', CR: 'X-quang', DX: 'X-quang', US: 'Siêu âm', MG: 'Nhũ ảnh', OT: 'Khác' };
export const modalityLabel = (m) => MODALITY[String(m || '').toUpperCase()] || (m ? String(m) : '');

// Giới hạn máy chủ: wave2.js (nội bộ) mô tả 5-4000, kết luận 3-2000. Đối tác (6.1) lỏng hơn; dùng chặt hơn để cả hai nguồn đều qua.
export const LIMITS = { description: [5, 4000], conclusion: [3, 2000], note: [5, 300] };
export const CRIT_TAG = '[NGUY KỊCH]';

// ---------- thời gian ----------
export const waitMinutes = (since, now = Date.now()) => {
  const t = tsMs(since);
  return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60000)) : null;
};
export const waitText = (m) => (m == null || !Number.isFinite(m) ? '' : m < 60 ? `${m} phút` : m < 1440 ? `${Math.floor(m / 60)} giờ ${m % 60} phút` : `${Math.floor(m / 1440)} ngày`);

// ---------- chuẩn hóa ----------
const yearOf = (dob) => (dob ? String(dob).slice(0, 4) : '');
const clean = (s) => String(s ?? '').trim();

// Dòng của GET /api/imaging/ptl/worklist (hoặc /orders): 6.1 thêm ready_images, report_state, waiting_minutes, draft_by_me, draft_by_other.
export function fromPtl(o, now = Date.now()) {
  const p = o.patient || {};
  const wait = Number.isFinite(o.waiting_minutes) ? o.waiting_minutes : waitMinutes(o.created_at, now);
  return {
    src: 'ptl', id: o.id, key: `ptl:${o.id}`, code: o.code || '', name: p.full_name || o.patient_name || '', dob: p.dob || o.patient_dob || '', year: yearOf(p.dob || o.patient_dob),
    gender: p.gender || o.patient_gender || '', patientCode: '', title: [modalityLabel(o.modality), o.body_part].filter(Boolean).join(' · ') || 'Chẩn đoán hình ảnh',
    modality: o.modality || '', priority: priorityOf(o.priority), contrast: !!o.contrast, critical: !!o.critical, wait,
    images: Number.isFinite(o.ready_images) ? o.ready_images : (Number.isFinite(o.file_count) ? o.file_count : null),
    state: o.report_state || 'none', draftMine: !!o.draft_by_me, draftOther: !!o.draft_by_other, returned: o.report_state === 'returned' || !!o.returned_at,
    status: o.status || '', readBy: o.read_by_name || '', at: o.submitted_at || o.created_at || '',
  };
}

// Dòng của GET /api/clinical/imaging/reports: { id (= visit_service_id), service_name, patient_code, full_name, birth_year, gender, accession, created_at, report_status, studies }.
export function fromInternal(r, now = Date.now()) {
  return {
    src: 'in', id: r.id, key: `in:${r.id}`, code: r.accession || '', name: r.full_name || '', dob: '', year: r.birth_year ? String(r.birth_year) : '', gender: r.gender || '',
    patientCode: r.patient_code || '', title: r.service_name || 'Chẩn đoán hình ảnh', modality: guessModality(r.service_name), priority: 'routine', contrast: false, critical: false,
    wait: waitMinutes(r.created_at, now), images: Number.isFinite(r.studies) ? r.studies : null,
    state: r.report_status === 'approved' ? 'signed' : r.report_status === 'draft' ? 'draft' : 'none', draftMine: r.report_status === 'draft', draftOther: false, returned: false,
    status: r.report_status || '', readBy: '', at: r.created_at || '', visitServiceId: r.id,
  };
}

// Loại chụp đoán từ tên dịch vụ nội bộ (mẫu báo cáo nội bộ dùng CR/US/CT/MR); cùng cách đoán với modules/imaging.js.
export function guessModality(name) {
  const s = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /\bmri\b|cong huong|\bmr\b/.test(s) ? 'MR' : /\bct\b|cat lop|\bscan/.test(s) ? 'CT' : /nhu anh|mammo/.test(s) ? 'MG' : /sieu am/.test(s) ? 'US' : /x-?quang|xquang|\bxq\b|chup phim/.test(s) ? 'CR' : 'OT';
}

// Nội bộ: bỏ chỉ định đã gửi đối tác (visit_service_id có trong /api/imaging/orders, trừ ca đã hủy), đã ký, và chưa có ảnh (trừ nháp).
export function internalOpen(reports, sentVisitServiceIds, now = Date.now()) {
  const sent = new Set((sentVisitServiceIds || []).map(Number));
  return (reports || []).filter((r) => !sent.has(Number(r.id)) && r.report_status !== 'approved' && (r.studies > 0 || r.report_status === 'draft')).map((r) => fromInternal(r, now));
}
export const sentIds = (orders) => (orders || []).filter((o) => o && o.status !== 'cancelled').map((o) => Number(o.visit_service_id)).filter(Number.isFinite);

// ---------- gộp, sắp xếp ----------
// Khẩn -> Ưu tiên -> Thường; trong cùng mức: chờ lâu hơn trước; hòa: nguồn đối tác trước rồi mã nhỏ trước.
export function sortItems(items) {
  return [...items].sort((a, b) => PRIORITY[a.priority].rank - PRIORITY[b.priority].rank
    || (b.wait ?? -1) - (a.wait ?? -1)
    || (a.src === b.src ? 0 : a.src === 'ptl' ? -1 : 1)
    || a.id - b.id);
}
export const mergeItems = (...lists) => sortItems(lists.flat());
export const filterSrc = (items, src) => (src === 'ptl' || src === 'in' ? items.filter((x) => x.src === src) : items);
export const countBy = (items) => ({ all: items.length, ptl: items.filter((x) => x.src === 'ptl').length, in: items.filter((x) => x.src === 'in').length, urgent: items.filter((x) => x.priority !== 'routine').length });

// Mô tả phụ của một dòng danh sách (không có chẩn đoán/kết quả).
export const rowSub = (x) => [x.year ? `Sinh ${x.year}` : '', x.title, x.contrast ? 'cản quang' : '', x.images != null ? `${x.images} ảnh` : '', x.wait != null ? `chờ ${waitText(x.wait)}` : ''].filter(Boolean).join(' · ');

// ---------- đã đọc ----------
// Ca đối tác đã ký của tôi: report_state 'signed' (6.1) và read_by_name trùng tên tài khoản (thiếu thì coi là của đối tác, hiển thị hết).
export const isMineSigned = (o, myName) => o.report_state === 'signed' && (!o.read_by_name || clean(o.read_by_name) === clean(myName));
export const sortRecent = (rows) => [...rows].sort((a, b) => (tsMs(b.signedAt) || 0) - (tsMs(a.signedAt) || 0) || b.id - a.id);
// Mã băm/chữ ký rút gọn để hiển thị: 8 ký tự đầu + … + 4 ký tự cuối.
export const shortHash = (h) => { const s = clean(h); return s.length > 14 ? `${s.slice(0, 8)}…${s.slice(-4)}` : s; };

// ---------- báo cáo ----------
// Nội bộ không có trường nguy kịch riêng: ghi vào dòng đầu của kết luận "[NGUY KỊCH] Đã báo cho: ..." để nằm trong văn bản được ký.
export function packCritical(conclusion, critical, note) {
  const c = clean(conclusion);
  return critical ? `${CRIT_TAG} Đã báo cho: ${clean(note).replace(/\s*[\r\n]+\s*/g, ' ')}\n${c}` : c;
}
export function unpackCritical(conclusion) {
  const m = /^\[NGUY KỊCH\] Đã báo cho: ([^\r\n]*)\r?\n([\s\S]*)$/.exec(String(conclusion || ''));
  return m ? { critical: true, note: m[1], conclusion: m[2] } : { critical: false, note: '', conclusion: String(conclusion || '') };
}

// Kiểm báo cáo trước khi ký/lưu: trả { ok, errors: { description?, conclusion?, critical_note?, identity? } }.
export function checkReport(r, { forSign = false, identityOk = true, licenseNo = '' } = {}) {
  const e = {};
  const d = clean(r.description), c = clean(r.conclusion), n = clean(r.critical_note);
  if (d.length < LIMITS.description[0]) e.description = `Cần nhập mô tả hình ảnh (tối thiểu ${LIMITS.description[0]} ký tự)`;
  else if (d.length > LIMITS.description[1]) e.description = `Mô tả quá dài (tối đa ${LIMITS.description[1]} ký tự)`;
  const packed = r.critical ? packCritical(c, true, n) : c;
  if (c.length < LIMITS.conclusion[0]) e.conclusion = `Cần nhập kết luận (tối thiểu ${LIMITS.conclusion[0]} ký tự)`;
  else if (packed.length > LIMITS.conclusion[1]) e.conclusion = `Kết luận quá dài (tối đa ${LIMITS.conclusion[1]} ký tự)`;
  if (r.critical && n.length < LIMITS.note[0]) e.critical_note = 'Kết quả nguy kịch: ghi đã báo cho ai, lúc nào (tối thiểu 5 ký tự)';
  if (forSign) {
    if (!clean(licenseNo)) e.license = 'Tài khoản chưa có số chứng chỉ hành nghề, không ký được';
    if (!identityOk) e.identity = 'Cần đối chiếu họ tên, năm sinh và mã với phiếu chỉ định trước khi ký';
  }
  return { ok: Object.keys(e).length === 0, errors: e };
}

// Mẫu báo cáo: chuẩn hóa 2 nguồn { key, label, modality, description, conclusion }; lọc theo loại chụp (CR~XR~DX là X-quang).
const MOD_GROUP = { CR: 'XR', DX: 'XR', XR: 'XR' };
const grp = (m) => { const u = String(m || '').toUpperCase(); return MOD_GROUP[u] || u; };
export const normTemplates = (list) => (Array.isArray(list) ? list : []).map((t) => ({ key: t.key, label: t.label || t.name || t.key, modality: t.modality || '', description: t.description || '', conclusion: t.conclusion || '' }));
export function templatesFor(list, modality) {
  const all = normTemplates(list), g = grp(modality);
  const hit = g && g !== 'OT' ? all.filter((t) => !t.modality || grp(t.modality) === g) : all;
  return hit.length ? hit : all;
}

export const isSigned = (x) => x.state === 'signed' || x.state === 'pdf';

// ---------- chi tiết một ca (màn hình đọc) ----------
// Gom 2 nguồn về một dạng: { src, id, head, title, modality, clinical, safety, note, report, signed, canSign, returned, templates, studies }.
// canSign chỉ để ẩn/hiện nút; máy chủ kiểm quyền lại.
export function ptlDetail(d, templates) {
  const p = d.patient || {}, r = d.report || {};
  const critical = !!(r.critical ?? d.critical), signed = !!(r.sign_hash || r.signature) || d.report_state === 'signed' || ['submitted', 'completed'].includes(d.status);
  return {
    src: 'ptl', id: d.id, head: { name: p.full_name || '', dob: p.dob || '', year: yearOf(p.dob), gender: p.gender || '', code: d.code || '', patientCode: '' },
    title: [modalityLabel(d.modality), d.body_part, d.contrast ? 'có cản quang' : ''].filter(Boolean).join(' · ') || 'Chẩn đoán hình ảnh', modality: d.modality || '',
    priority: priorityOf(d.priority), clinical: clean(d.clinical_info), safety: clean(d.safety_note), note: clean(d.note),
    report: { description: r.description ?? d.description ?? '', conclusion: r.conclusion ?? d.conclusion ?? '', critical, critical_note: r.critical_note ?? '', template_key: r.template_key ?? '' },
    signed, signHash: r.sign_hash || '', signature: r.signature || '', signerName: r.radiologist_name || d.radiologist_name || r.read_by_name || '', signerLicense: r.radiologist_license || d.radiologist_license || '', signedAt: r.read_at || d.submitted_at || '',
    canSign: !signed && (d.can_sign ?? d.editable !== false), draftOther: !!d.draft_by_other, returned: r.return_reason || '', returnedAt: r.returned_at || '',
    templates: normTemplates(templates), studies: null,
  };
}
export function internalDetail(d, row = {}) {
  // Nguy kịch: trường riêng của máy chủ (đợt 5); nháp cũ ghi trong kết luận ('[NGUY KỊCH] Đã báo cho: ...') vẫn đọc được
  const o = d.order || {}, r = d.report || {}, signed = d.report_status === 'approved';
  const un = r.critical ? { critical: true, note: r.critical_note || '', conclusion: r.conclusion || '' } : unpackCritical(r.conclusion);
  return {
    src: 'in', id: Number(row.id ?? o.id), head: { name: o.full_name || row.name || '', dob: o.dob || '', year: o.birth_year || row.year || '', gender: o.gender || row.gender || '', code: o.accession || '', patientCode: o.patient_code || '' },
    title: o.service_name || 'Chẩn đoán hình ảnh', modality: guessModality(o.service_name), priority: 'routine', clinical: clean(o.dx_hint), safety: '', note: clean(o.order_note),
    report: { description: r.description || '', conclusion: un.conclusion, critical: un.critical, critical_note: un.note, template_key: r.template_key || '' },
    signed, signHash: r.hash || '', signature: r.signature || '', signerName: r.approved_by || '', signerLicense: '', signedAt: r.approved_at || '',
    canSign: !signed && d.can_report !== false, draftOther: false, returned: '', returnedAt: '', templates: normTemplates(d.templates), studies: d.studies || [],
  };
}

// Nhóm ảnh cho DicomViewer từ tệp đính kèm nội bộ (1 tệp = 1 loạt); PACS chỉ là liên kết ngoài.
export function internalSeries(studies) {
  const out = []; let n = 0;
  for (const s of studies || []) {
    if (!s.viewer_url || s.kind === 'partner') continue;
    n += 1;
    out.push({ key: `a${s.id}`, label: `${s.modality || 'Ảnh'} ${n}`, modality: s.modality || undefined, files: [{ url: s.viewer_url, name: `Ảnh ${n}` }] });
  }
  return out;
}
export const pacsLinks = (studies) => (studies || []).filter((s) => s.kind === 'pacs' && s.open_url).map((s, i) => ({ url: s.open_url, label: `Mở PACS ${i + 1}` }));
