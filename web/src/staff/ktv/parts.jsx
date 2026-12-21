// Thành phần dùng chung trong app Kỹ thuật viên (thư mục con: không tự đăng ký màn hình).
import { useEffect, useState } from 'react';
import { Badge, Svg } from '../ui.js';
import { stageLabel, stageTone } from './lab.js';
import './ktv.css';

export const StageBadge = ({ stage }) => <Badge tone={stageTone(stage)}>{stageLabel(stage)}</Badge>;

// Nhận diện người bệnh 2 yếu tố: họ tên + năm sinh + mã bệnh nhân, cỡ chữ lớn (WAVE4_BRIEF mục 2.3).
export function Who({ x }) {
  const g = x.gender === 'male' || x.gender === 'M' ? 'Nam' : x.gender === 'female' || x.gender === 'F' ? 'Nữ' : '';
  return (
    <div className="ktv-who" data-ktv="who">
      <div className="ktv-who-name">{x.full_name}</div>
      <div className="ktv-who-meta">
        <span>Sinh <b>{x.birth_year || '—'}</b></span>
        {g ? <span>{g}</span> : null}
        <span>Mã BN <b>{x.patient_code}</b></span>
      </div>
    </div>
  );
}

// Nhập động mã vạch Code 128 của nhóm QR (web/src/ui/scan/code128.js). Chưa có tệp hoặc lỗi -> chỉ hiện chữ.
// import.meta.glob không làm hỏng bản dựng khi tệp chưa tồn tại.
const loaders = import.meta.glob('../../ui/scan/code128.js');
export function SampleBarcode({ code }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let live = true;
    setSvg('');
    const load = Object.values(loaders)[0];
    if (!load || !code) return undefined;
    load().then((m) => { if (live && typeof m.code128Svg === 'function') setSvg(String(m.code128Svg(code, { height: 70, text: false }) || '')); }, () => {});
    return () => { live = false; };
  }, [code]);
  return (
    <div className="ktv-sample" data-ktv="sample">
      {svg ? <Svg html={svg} className="ktv-bar" label={'Mã vạch ' + code} /> : null}
      <div className="ktv-sample-code">{code}</div>
    </div>
  );
}
