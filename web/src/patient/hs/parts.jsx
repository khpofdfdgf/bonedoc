// Thành phần dùng chung của các màn hình kết quả/hồ sơ (nhóm HS).
import { useEffect, useState } from 'react';
import DicomViewer from '../../ui/dicom/DicomViewer.jsx';
import { Badge, Btn, Empty, Section, Spinner } from '../ui.jsx';
import { cx, dmy, openFile } from '../lib.js';
import './hs.css';

export const FINE = 'Kết quả cần được bác sĩ giải thích. Không tự chẩn đoán hoặc tự điều trị dựa trên kết quả này.';
export const dateOf = (s) => (s ? dmy(String(s).slice(0, 10)) : '');
export const KIND_ICON = { lab: 'flask', ext_lab: 'flask', imaging: 'scan', ext_imaging: 'scan' };
export const STATUS_VI = { waiting: 'Đang chờ khám', examining: 'Đang khám', done: 'Đã khám xong' };

// Dữ liệu từ phòng khám có thể lỗi: hiện cảnh báo nhỏ, không làm hỏng cả trang.
export function ErrorsNote({ errors }) {
  if (!errors?.length) return null;
  return <p className="hs-fine" role="status">Chưa lấy được dữ liệu từ: {errors.map((e) => e.tenant_name || e.tenant_code).join(', ')}. Vui lòng thử lại sau.</p>;
}

const FLAG_TONE = { L: 'warn', H: 'warn', A: 'warn', LL: 'bad', HH: 'bad' };
const num = (n) => (n == null ? null : String(n).replace('.', ','));
export function Values({ values }) {
  if (!values?.length) return null;
  return (
    <div className="hs-vals" role="table" aria-label="Bảng chỉ số xét nghiệm">
      {values.map((v, i) => {
        const f = v.flag && v.flag !== 'N' ? v.flag : null;
        const ref = v.ref_low != null || v.ref_high != null ? `Tham chiếu: ${v.ref_low != null ? num(v.ref_low) : '…'} - ${v.ref_high != null ? num(v.ref_high) : '…'}${v.unit ? ' ' + v.unit : ''}` : null;
        return (
          <div key={i} className={cx('hs-val', f && 'f-' + f)} role="row">
            <span className="hs-val-name" role="cell">{v.name}</span>
            <span className="hs-val-res" role="cell">
              {f ? <Badge tone={FLAG_TONE[f] || 'warn'}>{v.flag_label || f}</Badge> : null}
              <span>{v.value}{v.unit ? <small> {v.unit}</small> : null}</span>
            </span>
            {ref ? <span className="hs-val-ref" role="cell">{ref}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

const loadBuf = (url) => fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'clinic' } })
  .then((r) => { if (!r.ok) throw new Error('Không tải được ảnh'); return r.arrayBuffer(); });

// Ảnh JPG/PNG: tải qua API có cookie, hiện bằng <img> từ blob. Bấm để phóng to.
function Photo({ file, big, onToggle }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true, url = null;
    fetch(file.url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'clinic' } })
      .then((r) => { if (!r.ok) throw new Error('lỗi'); return r.blob(); })
      .then((b) => { if (!live) return; url = URL.createObjectURL(b); setSrc(url); })
      .catch(() => { if (live) setErr(true); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [file.url]);
  return (
    <button type="button" className={cx('hs-img', big && 'big')} onClick={onToggle} aria-label={big ? 'Thu nhỏ ảnh' : 'Phóng to ảnh'}>
      {src ? <img src={src} alt={file.name || 'Ảnh kết quả'} /> : <span className="hs-img-ph">{err ? 'Không tải được ảnh' : 'Đang tải...'}</span>}
    </button>
  );
}

// Ảnh của kết quả: DICOM bằng DicomViewer (load gọi API bệnh nhân), JPG/PNG bằng <img>.
export function Imagery({ series }) {
  const [big, setBig] = useState(null);
  const dicom = (series || []).filter((s) => s.files?.some((f) => f.kind === 'dicom'));
  const photos = (series || []).flatMap((s) => (s.files || []).filter((f) => f.kind === 'image'));
  if (!dicom.length && !photos.length) return null;
  return (
    <Section title="Hình ảnh">
      {dicom.length ? <div className="hs-viewer"><DicomViewer series={dicom} load={loadBuf} height={420} /></div> : null}
      {photos.length ? (
        <div className="hs-img-grid">
          {photos.map((f) => <Photo key={f.id} file={f} big={big === f.id} onToggle={() => setBig(big === f.id ? null : f.id)} />)}
        </div>
      ) : null}
    </Section>
  );
}

export function Docs({ documents }) {
  if (!documents?.length) return null;
  return (
    <Section title="Tệp kết quả">
      <div className="hs-docs">
        {documents.map((d) => <Btn key={d.id} kind="secondary" icon="download" block onClick={() => openFile(d.url, d.name || 'ket-qua.pdf')}>Mở / tải {d.name || 'tệp PDF'}</Btn>)}
      </div>
    </Section>
  );
}

export const Loading = Spinner;
export const NoProfile = () => <Empty icon="user" title="Chưa có hồ sơ" text="Hoàn tất thông tin cá nhân để xem hồ sơ." />;
