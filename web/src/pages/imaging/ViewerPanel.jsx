// Xem ảnh của một ca chụp bằng DicomViewer (dùng ở cổng đối tác và trang phòng khám). url = API trả { series, report_pdf }.
import { useApi } from '../../lib/hooks.js';
import { downloadUrl } from '../../lib/download.js';
import { Async, Button, Empty } from '../../ui/index.js';
import DicomViewer from '../../ui/dicom/DicomViewer.jsx';
import { loadBuffer } from './common.js';
import s from './imaging.module.css';

export default function ViewerPanel({ url, height = 420 }) {
  const st = useApi(url);
  return (
    <Async state={st}>
      {(d) => (
        <div className={s.viewer} data-role="img-viewer">
          {d.series.length
            ? <DicomViewer series={d.series} load={loadBuffer} height={height} />
            : <Empty text="Chưa có ảnh nào được tải lên" icon="camera" />}
          {d.report_pdf && <p><Button icon="download" onClick={() => downloadUrl(d.report_pdf.url, d.report_pdf.name)}>Tải PDF kết quả ({d.report_pdf.name})</Button></p>}
        </div>
      )}
    </Async>
  );
}
