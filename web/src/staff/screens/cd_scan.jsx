// Quét phiếu hẹn (QR "CDHA:<mã ca>") hoặc gõ mã ca -> tra mã (chỉ ca của đối tác này) -> mở ca. Camera chỉ xử lý trên máy (Scanner), luôn có ô gõ tay.
// API: GET /api/imaging/ptl/lookup?code=
import { useState } from 'react';
import { api, go } from '../lib.js';
import { Btn, Card, Screen } from '../ui.js';
import Scanner from '../../ui/scan/Scanner.jsx';
import { parseCode } from '../cd/lib.js';
import '../cd/cd.css';

export const tab = 'cd_scan';

export default function CdScan() {
  const [msg, setMsg] = useState(null);   // { tone, text }
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0);          // đổi key để Scanner dựng lại sau khi báo lỗi

  const onResult = async (text) => {
    const raw = String(text || '').trim();
    if (!raw || busy) return;
    const code = parseCode(raw);
    if (!code) { setMsg({ tone: 'bad', text: `"${raw.slice(0, 40)}" không phải mã ca chụp. Mã ca có dạng CD-XXXXXXXX (in trên phiếu hẹn).` }); setN((v) => v + 1); return; }
    setBusy(true); setMsg(null);
    try {
      const o = await api(`/api/imaging/ptl/lookup?code=${encodeURIComponent(code)}`, 'GET', undefined, { quiet: true });
      go('cd_case', { id: o.id });
    } catch (e) {
      setMsg({ tone: 'bad', text: e?.status === 404 ? `Không thấy ca ${code} của đơn vị bạn. Mã sai, hoặc ca này do phòng khám gửi cho đơn vị khác.` : e?.status ? e.message : 'Không tra cứu được (mất mạng?). Thử lại khi có mạng.' });
      setN((v) => v + 1);
    } finally { setBusy(false); }
  };

  return (
    <Screen title="Quét phiếu hẹn">
      <div className="pa-stack">
        <Card>
          <Scanner key={n} onResult={onResult} formats={['qr_code']} label="Quét mã QR trên phiếu hẹn" placeholder="Hoặc gõ mã ca (CD-XXXXXXXX)" once />
        </Card>
        {busy ? <p className="cd-note">Đang tìm ca...</p> : null}
        {msg ? <p className={'cd-note ' + msg.tone} role="alert" data-cd="scan-msg">{msg.text}</p> : null}
        <Btn kind="ghost" icon="clipboard-list" onClick={() => go('cd_cases')}>Về danh sách ca</Btn>
      </div>
    </Screen>
  );
}
