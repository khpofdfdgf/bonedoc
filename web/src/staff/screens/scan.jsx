// "Kiểm tra camera, quét mã": thử máy quét trên chính điện thoại này (camera, quyền, đèn, bộ đọc nào đang dùng), đọc thử QR / mã vạch,
// xem nội dung và cách hiểu theo chuẩn GS1 (hộp thuốc). Khung hình chỉ xử lý trên máy, không gửi đi đâu.
import { useEffect, useState } from 'react';
import { Screen, Section, Card, Item, Badge, Chips, Btn } from '../ui.js';
import Scanner from '../../ui/scan/Scanner.jsx';
import { parseGs1 } from '../../ui/scan/gs1.js';

export const tab = 'me';

const MODES = {
  qr: { label: 'Mã QR', formats: ['qr_code'] },
  bar: { label: 'Mã vạch', formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'] },
  all: { label: 'Tất cả', formats: ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'code_128'] },
};
const FORMAT_NAME = { qr_code: 'QR', ean_13: 'EAN-13', ean_8: 'EAN-8', upc_a: 'UPC-A', code_128: 'Code 128', data_matrix: 'DataMatrix', manual: 'Gõ tay' };

function useDeviceInfo(formats) {
  const [info, setInfo] = useState({ secure: true, api: true, cams: null, native: '...' });
  useEffect(() => {
    let live = true;
    const base = { secure: window.isSecureContext !== false, api: !!navigator.mediaDevices?.getUserMedia };
    setInfo({ ...base, cams: null, native: '...' });
    (async () => {
      let cams = null, native = 'Không có (dùng bộ giải mã JS)';
      try { cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length; } catch { /* chưa có quyền */ }
      try {
        if (typeof window.BarcodeDetector === 'function') {
          const sup = await window.BarcodeDetector.getSupportedFormats();
          native = formats.every((f) => sup.includes(f)) ? 'Có (BarcodeDetector của trình duyệt)' : 'Có nhưng thiếu loại mã cần đọc (dùng bộ giải mã JS)';
        }
      } catch { /* bỏ qua */ }
      if (live) setInfo({ ...base, cams, native });
    })();
    return () => { live = false; };
  }, [formats.join(',')]);
  return info;
}

export default function Scan() {
  const [mode, setMode] = useState('all');
  const [hist, setHist] = useState([]);
  const m = MODES[mode], info = useDeviceInfo(m.formats);
  const last = hist[0];
  const gs1 = last ? parseGs1(last.text) : null;
  const onResult = (text, format) => setHist((h) => [{ text, format, at: new Date() }, ...h].slice(0, 6));
  return (
    <Screen title="Kiểm tra camera, quét mã" back="me">
      <Section title="Quét thử">
        <Chips label="Loại mã" value={mode} onChange={setMode} options={Object.entries(MODES).map(([value, x]) => ({ value, label: x.label }))} />
        <Scanner key={mode} onResult={onResult} formats={m.formats} label="Bật camera quét" placeholder="Hoặc gõ mã" once />
      </Section>
      {last ? (
        <Section title="Kết quả vừa đọc">
          <Card className="qr-result" data-qr-result={last.format}>
            <div className="pa-row-between"><Badge tone="ok">{FORMAT_NAME[last.format] || last.format}</Badge><span className="pa-muted">{last.at.toLocaleTimeString('vi-VN')}</span></div>
            <p className="qr-text" data-qr-text style={{ wordBreak: 'break-all', fontFamily: 'monospace', margin: '8px 0 0' }}>{last.text}</p>
            {gs1 ? (
              <dl className="pa-kv" data-qr-gs1>
                {gs1.gtin ? <><dt>GTIN</dt><dd>{gs1.gtin}</dd></> : null}
                {gs1.expiry ? <><dt>Hạn dùng</dt><dd>{gs1.expiry}</dd></> : null}
                {gs1.batch ? <><dt>Số lô</dt><dd>{gs1.batch}</dd></> : null}
                {gs1.serial ? <><dt>Số sê-ri</dt><dd>{gs1.serial}</dd></> : null}
              </dl>
            ) : null}
          </Card>
          {hist.length > 1 ? (
            <div className="pa-list">
              {hist.slice(1).map((h, i) => <Item key={i} icon="scan" title={h.text.length > 48 ? h.text.slice(0, 48) + '…' : h.text} sub={`${FORMAT_NAME[h.format] || h.format} · ${h.at.toLocaleTimeString('vi-VN')}`} />)}
            </div>
          ) : null}
          <Btn kind="ghost" icon="trash" onClick={() => setHist([])}>Xóa kết quả</Btn>
        </Section>
      ) : null}
      <Section title="Máy này">
        <div className="pa-list">
          <Item icon="lock" title="Kết nối an toàn (HTTPS)" right={<Badge tone={info.secure ? 'ok' : 'bad'}>{info.secure ? 'Có' : 'Không'}</Badge>} sub={info.secure ? undefined : 'Camera chỉ chạy khi mở trang bằng HTTPS'} />
          <Item icon="camera" title="Truy cập camera" right={<Badge tone={info.api ? 'ok' : 'bad'}>{info.api ? 'Có' : 'Không'}</Badge>} />
          <Item icon="eye" title="Số camera" right={<Badge tone="muted">{info.cams == null ? '?' : info.cams}</Badge>} sub={info.cams == null ? 'Chưa biết cho tới khi cho phép camera' : undefined} />
          <Item icon="scan" title="Bộ đọc mã sẵn của trình duyệt" sub={info.native} />
        </div>
      </Section>
    </Screen>
  );
}
