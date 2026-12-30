// Chi tiết study: cảnh báo lệch/không rõ hồ sơ, tải nhiều tệp/thư mục, mở DicomViewer theo hợp đồng series hiện có.
import { useState } from 'react';
import { useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Table, Tag } from '../../ui/index.js';
import DicomViewer from '../../ui/dicom/DicomViewer.jsx';
import { fmtSize, loadBuffer, MODALITIES, stamp } from '../imaging/common.js';
import Uploader from '../imaging/Uploader.jsx';
import s from '../imaging/imaging.module.css';
import { A, filesOf, matchNotice, patientOf, studyOf, studyWarnings } from './contract.js';
import { LIBRARY_ACCEPT, libraryClientKey, libraryUrls } from './upload-config.js';

export default function StudyDetail({ id, onBack }) {
  const st = useApi(`${A}/studies/${id}`);
  return (
    <>
      <div className="toolbar">
        <Button variant="ghost" icon="arrow-left" onClick={onBack}>Danh sách study</Button>
        <Button icon="refresh" onClick={st.reload}>Tải lại</Button>
      </div>
      <Async state={st}>{(d) => <StudyBody id={id} d={d} reload={st.reload} />}</Async>
    </>
  );
}

function StudyBody({ id, d, reload }) {
  const study = studyOf(d);
  const files = filesOf(d);
  const patient = patientOf(d);
  const warnings = studyWarnings(d);
  const [view, setView] = useState(false);
  const vs = useApi(view ? `${A}/studies/${id}/series` : null);
  const urls = libraryUrls(id);
  const bad = warnings.some((w) => w.notice.key === 'mismatch');
  return (
    <>
      <Card title={`Study ${study.code || id}`} icon="scan">
        <p>
          <b>{patient?.full_name || ''}</b> <span className="muted">{patient?.code || ''}</span>
        </p>
        <p className="muted">
          {MODALITIES[study.modality] || study.modality || ''} {study.body_part ? `· ${study.body_part}` : ''} {study.study_date ? `· ${study.study_date}` : ''}
          {study.created_at ? ` · tạo ${stamp(study.created_at)}` : ''}
        </p>
        {study.note && <p>{study.note}</p>}
        {warnings.length > 0 && (
          <div className={`${s.alert} ${bad ? s.bad : ''}`} role="alert" data-role="img-match-warning">
            <b>{bad ? 'Cảnh báo lệch hồ sơ' : 'Cảnh báo chưa đối chiếu'}</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
              {warnings.map((w, i) => <li key={`${w.file?.id ?? 'study'}-${i}`}>{w.file?.name ? `${w.file.name}: ` : ''}{w.notice.message}</li>)}
            </ul>
          </div>
        )}
        <p className="muted">Chỉ xem tham khảo, không dùng để kết luận chẩn đoán. Cảnh báo lệch/không rõ bệnh nhân không tự đổi bệnh nhân.</p>
      </Card>

      <Card title="Tải ảnh lên" icon="upload">
        <Uploader
          key={id}
          orderId={id}
          initUrl={urls.init}
          partUrl={urls.part}
          completeUrl={urls.complete}
          allowPdf={false}
          acceptExt={LIBRARY_ACCEPT}
          clientKey={libraryClientKey(id)}
          onChange={reload}
        />
      </Card>

      <Card title="Tệp trong study" icon="file-medical">
        <Table rows={files} empty={<Empty text="Chưa có tệp nào" icon="camera" />} columns={[
          { key: 'name', label: 'Tên tệp' },
          { key: 'kind', label: 'Loại', render: (x) => (x.kind === 'image' ? 'JPG/PNG' : 'DICOM') },
          { key: 'size', label: 'Kích thước', num: true, render: (x) => fmtSize(x.size || 0) },
          { key: 'instance_no', label: 'Ảnh số', num: true },
          {
            key: 'patient_match', label: 'Đối chiếu', render: (x) => {
              const n = matchNotice(x);
              if (n) return <Tag tone={n.tone}>{n.text}</Tag>;
              if (x.kind === 'image') return <span className="muted">—</span>;
              if (!x.patient_match) return <Tag tone="warn">Chưa đối chiếu</Tag>;
              return <Tag tone="ok">Khớp hồ sơ</Tag>;
            },
          },
        ]} />
      </Card>

      <Card
        title="Xem ảnh"
        icon="scan"
        actions={!view && <Button variant="pri" icon="eye" onClick={() => setView(true)} data-role="img-viewer-open">Mở trình xem</Button>}
      >
        {!view && <p className="muted">Mở để xem series: zoom, kéo, cuộn ảnh, window/level, xoay (khi trình xem đã có).</p>}
        {view && (
          <Async state={vs}>
            {(data) => (data.series?.length
              ? <div data-role="img-viewer"><DicomViewer series={data.series} load={loadBuffer} height={480} /></div>
              : <Empty text="Chưa có ảnh nào được tải lên" icon="camera" />)}
          </Async>
        )}
      </Card>
    </>
  );
}