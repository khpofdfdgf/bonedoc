// Hợp đồng /api/imaging-local cho trang img_library (rà mục 4): chỉ ID trong URL, không PII.
export const A = '/api/imaging-local';

export const MATCH = {
  ok: { tone: 'ok', text: 'Khớp hồ sơ' },
  mismatch: {
    tone: 'bad',
    text: 'LỆCH hồ sơ',
    message: 'Tên/ngày sinh trong DICOM không khớp bệnh nhân đã chọn. Không tự đổi bệnh nhân; kiểm tra lại và xóa/tải lên đúng bệnh nhân nếu cần.',
  },
  unknown: {
    tone: 'warn',
    text: 'Chưa đối chiếu',
    message: 'Tệp DICOM thiếu tên/ngày sinh nên chưa đối chiếu được. Hãy kiểm tra đúng bệnh nhân trước khi đóng.',
  },
};

export const studyOf = (d) => d?.study || d || {};
export const filesOf = (d) => d?.files || d?.study?.files || [];
export const patientOf = (d) => d?.patient || d?.study?.patient || null;

export function matchOf(x) {
  const m = x?.patient_match ?? x?.match ?? (x?.mismatch || x?.has_mismatch || x?.mismatch_count > 0 ? 'mismatch' : null);
  return MATCH[m] ? m : null;
}

export function matchNotice(x) {
  const m = matchOf(x);
  return m && m !== 'ok' ? { key: m, ...MATCH[m] } : null;
}

export function patientLine(p) {
  if (!p) return '';
  return [p.full_name, p.code || p.patient_code].filter(Boolean).join(' · ');
}

export function studyWarnings(d) {
  const files = filesOf(d);
  const list = files.map((f) => ({ file: f, notice: matchNotice(f) })).filter((x) => x.notice);
  const top = matchNotice(d) || matchNotice(studyOf(d));
  if (top && !list.some((x) => x.notice.key === top.key)) list.unshift({ file: null, notice: top });
  return list;
}

export function studyBody(patientId, v) {
  const body = { patient_id: patientId, modality: v.modality };
  if (v.body_part?.trim()) body.body_part = v.body_part.trim();
  if (v.study_date) body.study_date = v.study_date;
  if (v.note?.trim()) body.note = v.note.trim();
  return body;
}