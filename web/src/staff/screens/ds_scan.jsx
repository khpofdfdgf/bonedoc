// Kiểm thuốc bằng quét: một hộp -> thuốc, lô, hạn dùng, tồn. Mã chưa gán -> gán cho thuốc (ds_drug).
import { useState } from 'react';
import { today, toast, href } from '../lib.js';
import { Screen, Section, Item, Badge, Empty } from '../ui.js';
import { ScanPad, LotRow, Notes, CtrlBadge, buzz, lookupCode } from '../ds/parts.jsx';
import { readCode, boxNotes } from '../ds/check.js';

export const roles = ['pharmacist', 'manager'];

export default function DsScan() {
  const [res, setRes] = useState(null);       // kết quả quét gần nhất
  const [hist, setHist] = useState([]);       // vài mã quét gần đây (chỉ trong phiên màn hình này, không lưu)
  const [busy, setBusy] = useState(false);
  const onScan = async (text) => {
    if (busy) return;
    const info = readCode(text);
    if (info.code.length < 3) { toast('Mã quá ngắn', true); return; }
    setBusy(true);
    try {
      const found = await lookupCode(info.code);
      const b = found ? boxNotes(info, found, today()) : null;
      if (!found || b.notes.some((n) => n.tone === 'bad')) buzz();
      const r = { info, found, notes: b?.notes || [], stockBatch: b?.stockBatch || null };
      setRes(r);
      setHist((h) => [{ code: info.code, name: found?.drug.name || null }, ...h.filter((x) => x.code !== info.code)].slice(0, 5));
    } catch (e) { toast(e.message || 'Không tra được mã', true); } finally { setBusy(false); }
  };
  const d = res?.found?.drug;
  return (
    <Screen title="Kiểm thuốc">
      <Section><ScanPad onResult={onScan} label="Quét mã vạch trên hộp thuốc" /></Section>
      {res ? (
        <Section title="Kết quả">
          {d ? (
            <div className={'ds-result ' + (res.notes.some((n) => n.tone === 'bad') ? 'bad' : res.notes.length ? 'warn' : 'ok')} data-scan-result="found">
              <h3>{d.name}</h3>
              <div>{[d.dosage_form, d.active_ingredient, `đơn vị ${d.unit}`].filter(Boolean).join(' · ')}</div>
              <div className="pa-row"><CtrlBadge c={d.control_class} />{!d.active ? <Badge tone="bad">Đã ngừng dùng</Badge> : null}<Badge tone={res.found.in_stock > 0 ? 'ok' : 'bad'}>Tồn bán được: {res.found.in_stock} {d.unit}</Badge></div>
              {res.info.batch || res.info.expiry ? <div className="pa-muted">Trên hộp: {res.info.batch ? `lô ${res.info.batch}` : ''}{res.info.expiry ? ` · HSD ${res.info.expiry.split('-').reverse().join('/')}` : ''}</div> : <div className="pa-muted">Mã trên hộp không có lô/hạn dùng (chỉ nhận ra thuốc).</div>}
              <Notes notes={res.notes} />
              <div className="ds-lots">
                {res.found.batches.length ? res.found.batches.map((b, k) => <LotRow key={b.id} b={b} first={k === res.found.batches.findIndex((x) => x.state === 'ok')} />) : <Empty icon="package" title="Không có tồn ở chi nhánh này" />}
              </div>
              <Item icon="package" title="Thông tin thuốc và mã vạch đã gán" href={href('ds_drug', { id: d.id })} />
            </div>
          ) : (
            <div className="ds-result bad" data-scan-result="unknown">
              <h3>Mã {res.info.code}</h3>
              <Notes notes={[{ tone: 'bad', text: 'Mã này chưa gán cho thuốc nào' }]} />
              <Item icon="link" title="Gán mã này cho thuốc..." href={href('ds_drug', { code: res.info.code })} />
            </div>
          )}
        </Section>
      ) : <Empty icon="scan" title="Quét một hộp thuốc" text="Dùng camera hoặc gõ mã vạch vào ô trên. Mã GS1 trên hộp cho biết cả lô và hạn dùng." />}
      {hist.length > 1 ? (
        <Section title="Vừa quét">
          <div className="pa-list">{hist.map((h) => <Item key={h.code} icon="scan" title={h.name || 'Chưa gán'} sub={h.code} />)}</div>
        </Section>
      ) : null}
    </Screen>
  );
}
