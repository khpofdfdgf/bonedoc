// Xem ảnh toàn màn hình của một ca (DicomViewer, cử chỉ chạm). API: GET /api/imaging/ptl/orders/:id/series. Không đưa tên người bệnh vào nhãn loạt.
import { useApi } from '../lib.js';
import { Btn, Empty, Load } from '../ui.js';
import DicomViewer from '../../ui/dicom/DicomViewer.jsx';
import './cd.css';

export default function Viewer({ orderId, code, onClose }) {
  const st = useApi(`/api/imaging/ptl/orders/${orderId}/series`);
  const h = Math.max(260, (typeof window === 'undefined' ? 700 : window.innerHeight) - 64);
  return (
    <div className="cd-viewer" role="dialog" aria-modal="true" aria-label={`Xem ảnh ca ${code}`} data-cd="viewer">
      <div className="cd-viewer-bar"><b>Ảnh ca {code}</b><Btn kind="secondary" icon="x" onClick={onClose} data-cd="viewer-close">Đóng</Btn></div>
      <div className="cd-viewer-body">
        <Load s={st}>
          {(d) => (d.series?.length
            ? <DicomViewer series={d.series} height={h} />
            : <Empty icon="camera" title="Chưa có ảnh" text="Chưa có ảnh nào sẵn sàng để xem." />)}
        </Load>
      </div>
    </div>
  );
}
