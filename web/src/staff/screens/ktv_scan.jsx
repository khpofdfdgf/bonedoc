// KTV: quét mã mẫu (sample_code) hoặc mã phiếu chỉ định -> mở đúng phiếu. Camera chỉ xử lý trên máy (Scanner), luôn có ô gõ tay.
import { useState } from 'react';
import { api, go } from '../lib.js';
import { Btn, Card, Screen } from '../ui.js';
import Scanner from '../../ui/scan/Scanner.jsx';
import { matchCode } from '../ktv/lab.js';
import '../ktv/ktv.css';

export const roles = ['technician'];
export const tab = 'ktv_scan';

export default function KtvScan() {
  const [msg, setMsg] = useState(null);   // { tone, text }
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0);          // đổi key để Scanner dựng lại sau khi báo không thấy

  const onResult = async (text) => {
    const code = String(text || '').trim();
    if (!code || busy) return;
    setBusy(true); setMsg(null);
    try {
      const list = await api('/api/clinical/lab/worklist', 'GET', undefined, { quiet: true });
      const hit = matchCode(list, code);
      if (!hit) { setMsg({ tone: 'bad', text: `Không thấy phiếu nào có mã "${code.slice(0, 40)}" ở chi nhánh này. Kiểm tra lại nhãn mẫu hoặc phiếu chỉ định.` }); setN((v) => v + 1); return; }
      go('ktv_order', { id: hit.id });
    } catch (e) {
      setMsg({ tone: 'bad', text: e?.status ? e.message : 'Không tra cứu được (mất mạng?). Thử lại khi có mạng.' });
    } finally { setBusy(false); }
  };

  return (
    <Screen title="Quét mã mẫu">
      <div className="pa-stack">
        <Card>
          <Scanner key={n} onResult={onResult} formats={['code_128', 'qr_code', 'ean_13']} label="Quét mã mẫu hoặc phiếu chỉ định" placeholder="Hoặc gõ mã mẫu (vd. MS20261221-0001)" once />
        </Card>
        {busy ? <p className="ktv-msg">Đang tìm phiếu...</p> : null}
        {msg ? <p className={'ktv-msg ' + msg.tone} role="alert" data-ktv="scan-msg">{msg.text}</p> : null}
        <Btn kind="ghost" icon="clipboard-list" onClick={() => go('ktv_work')}>Về danh sách việc</Btn>
      </div>
    </Screen>
  );
}
