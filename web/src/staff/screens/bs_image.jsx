// Bác sĩ: xem ảnh CĐHA (DICOM/JPG/PNG, ảnh đối tác) bằng DicomViewer, cử chỉ chạm (vuốt dọc đổi ảnh, hai ngón phóng/kéo, chạm đúp đặt lại).
// Ảnh chỉ nằm trong bộ nhớ trình duyệt; không lưu ra máy. Trên ảnh không có tên bệnh nhân (tên + năm sinh + mã nằm ở dòng trên).
import { useEffect, useState } from 'react';
import { api, useApi, clinic } from '../lib.js';
import { Screen, Load, Empty, Spinner, ErrorView } from '../ui.js';
import DicomViewer from '../../ui/dicom/DicomViewer.jsx';
import { PatientHead } from '../bs/common.jsx';

export const roles = ['doctor'];
export const tab = 'bs_results';

const NONE = [];
async function loadBuffer(url) {
  const h = { 'X-Requested-With': 'clinic' };
  const c = clinic();
  if (c) h['X-Clinic'] = c;
  const r = await fetch(url, { credentials: 'same-origin', headers: h });
  if (!r.ok) throw new Error(`Không tải được ảnh (${r.status})`);
  return r.arrayBuffer();
}

// Gom các bộ ảnh: tệp đính kèm của phòng khám (1 tệp = 1 loạt) + ca đối tác (máy chủ trả sẵn series).
async function seriesOf(studies) {
  const out = [];
  let n = 0;
  for (const s of studies) {
    if (!s.viewer_url) continue;
    if (s.kind === 'partner') {
      const r = await api(s.viewer_url, 'GET', undefined, { quiet: true });
      for (const x of r.series || []) out.push({ ...x, key: `p${s.id}-${x.key ?? out.length}` });
    } else {
      n += 1;
      out.push({ key: `a${s.id}`, label: `${s.modality || 'Ảnh'} ${n}`, modality: s.modality || undefined, files: [{ url: s.viewer_url, name: `Ảnh ${n}` }] });
    }
  }
  return out;
}

function Viewer({ studies }) {
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    let live = true;
    seriesOf(studies).then((series) => { if (live) setSt({ series }); }, (error) => { if (live) setSt({ error }); });
    return () => { live = false; };
  }, [studies]);
  if (st.loading) return <Spinner label="Đang tải ảnh..." />;
  if (st.error) return <ErrorView error={st.error} />;
  if (!st.series.length) return <Empty icon="camera" title="Chưa có ảnh" text="Chỉ định này chưa có ảnh liên kết." />;
  const h = Math.max(320, Math.min(720, (typeof window !== 'undefined' ? window.innerHeight : 800) - 230));
  return <div className="bs-imgbox" data-role="bs-image"><DicomViewer series={st.series} load={loadBuffer} height={h} /></div>;
}

export default function BsImage({ params }) {
  const id = Number(params.id);
  const rep = useApi(id ? `/api/clinical/imaging/${id}/report` : null);
  const lab = useApi(id ? `/api/clinical/lab/${id}` : null);
  return (
    <Screen title="Xem ảnh" back={`bs_result?id=${id}`}>
      <div className="pa-stack">
        {lab.data ? <PatientHead name={lab.data.full_name} birthYear={lab.data.birth_year} gender={lab.data.gender} code={lab.data.patient_code} /> : null}
        <Load s={rep}>{(r) => <Viewer studies={r.studies || NONE} />}</Load>
      </div>
    </Screen>
  );
}
