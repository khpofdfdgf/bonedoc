// Thành phần dùng chung của app Dược sĩ (thư mục con: không tự đăng ký màn hình).
import './ds.css';
import { api, ageGender, dmy, toast } from '../lib.js';
import { Badge, Icon } from '../ui.js';
import Scanner from '../../ui/scan/Scanner.jsx';

export const CTRL = ['narcotic', 'psychotropic', 'precursor'];
export const CTRL_LABEL = { narcotic: 'Gây nghiện', psychotropic: 'Hướng thần', precursor: 'Tiền chất' };
export const isCtrl = (c) => CTRL.includes(c);

// Rung điện thoại khi sai (nếu máy hỗ trợ).
export const buzz = () => { try { navigator.vibrate?.([120, 60, 120]); } catch { /* không hỗ trợ */ } };

// Phát thuốc, đóng gói cần mạng (không xếp hàng khi mất mạng).
export function needNet(what = 'Thao tác này') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { toast(`Cần có mạng: ${what} không lưu tạm trên máy được`, true); return false; }
  return true;
}

// Tra mã vạch -> { drug, batches, in_stock } hoặc null khi mã chưa gán (404). Lỗi khác: ném ra.
export async function lookupCode(code) {
  try { return await api(`/api/m/ds/barcodes/${encodeURIComponent(code)}`, 'GET', undefined, { quiet: true }); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

// Nhận diện người bệnh 2 yếu tố: họ tên + năm sinh (tuổi) + mã bệnh nhân, cỡ chữ lớn.
export function PatientHead({ p, children }) {
  const yob = p?.dob ? String(p.dob).slice(0, 4) : null;
  return (
    <div className="ds-ident" data-ident>
      <div className="ds-name">{p?.name || p?.patient_name || '(không rõ họ tên)'}</div>
      <div className="ds-sub">{yob ? <>Năm sinh <b>{yob}</b> · {ageGender(p.dob, p.gender)}</> : 'Chưa có ngày sinh'}</div>
      <div className="ds-meta">Mã bệnh nhân: <b>{p?.code || p?.patient_code || '—'}</b></div>
      {children ? <div className="ds-flags">{children}</div> : null}
    </div>
  );
}

export const LotRow = ({ b, first }) => (
  <div className={'ds-lot' + (first ? ' first' : '') + (b.state && b.state !== 'ok' ? ' bad' : '')}>
    <span>Lô {b.batch_no}{first ? ' (FEFO)' : ''}</span>
    <span>HSD {dmy(b.expiry_date)} · tồn {b.qty_on_hand}{b.state === 'expired' ? ' · hết hạn' : b.state === 'locked' ? ' · khóa' : ''}</span>
  </div>
);

export const Notes = ({ notes }) => (
  <>{notes.map((n, i) => <div key={i} className={'ds-note ' + n.tone}><Icon name={n.tone === 'ok' ? 'circle-check' : 'alert-triangle'} size={18} /><span>{n.text}</span></div>)}</>
);

export const CtrlBadge = ({ c }) => (isCtrl(c) ? <Badge tone="bad">{CTRL_LABEL[c] || 'Kiểm soát'}</Badge> : null);

// Ô quét: camera (nếu có) hoặc gõ tay. once=false: quét liên tục nhiều hộp.
export function ScanPad({ onResult, label = 'Quét mã vạch hộp thuốc' }) {
  return (
    <Scanner onResult={onResult} formats={['ean_13', 'ean_8', 'upc_a', 'code_128', 'data_matrix', 'qr_code']} label={label}
      placeholder="Hoặc gõ mã vạch" autoStart={false} once={false} />
  );
}
