// Một đơn chờ phát: nhận diện 2 yếu tố, từng dòng thuốc + lô FEFO gợi ý, kiểm bằng quét, phát thuốc (cần mạng; thuốc kiểm soát: người nhận + người thứ hai).
import { useRef, useState } from 'react';
import { api, useApi, useInterval, useAction, today, dmy, toast, go, href } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Empty, Field, Input, Sheet, Icon, ask, Item } from '../ui.js';
import { PatientHead, LotRow, Notes, CtrlBadge, ScanPad, buzz, needNet, lookupCode, isCtrl } from '../ds/parts.jsx';
import { readCode, matchLine, judge } from '../ds/check.js';

export const roles = ['pharmacist', 'manager'];
export const tab = 'ds_queue';

const defQty = (i) => Math.max(0, Math.min(i.remaining, i.in_stock));

export default function DsRx({ params }) {
  const st = useApi(params.id ? `/api/m/ds/rx/${encodeURIComponent(params.id)}` : null);
  return (
    <Screen title="Phát thuốc" back="ds_queue">
      {params.id ? <Load s={st}>{(p) => <Body key={p.id} p={p} reload={st.reload} />}</Load> : <Empty icon="info" title="Thiếu mã đơn" action={<Btn onClick={() => go('ds_queue')}>Về đơn chờ phát</Btn>} />}
    </Screen>
  );
}

function Body({ p, reload }) {
  const open = p.status === 'issued' || p.status === 'partially_dispensed';
  const lines = p.items.filter((i) => i.remaining > 0);
  const ctrl = lines.some((i) => isCtrl(i.control_class));
  const [qty, setQty] = useState({});
  const [ticks, setTicks] = useState({});     // { [item_id]: { ok, batch_no, batch_id, manual, scans } }
  const [last, setLast] = useState(null);     // kết quả quét gần nhất
  const [bad, setBad] = useState(0);          // số lần quét báo sai trong lần phát này
  const [sw, setSw] = useState(null);         // { line, box }: đổi sang lô trên hộp (cần lý do)
  const [reason, setReason] = useState('');
  const [rc, setRc] = useState({ name: '', id_doc: '', address: '' });
  const [su, setSu] = useState({ username: '', password: '' });
  const [done, setDone] = useState(null);
  const [scanning, setScanning] = useState(false);
  const log = useRef([]);                     // nhật ký từng lần quét (chỉ mã dòng + kết quả + số lô)
  useInterval(() => { if (document.visibilityState === 'visible' && open && !done && !sw) reload(); }, 30000);
  const q = (i) => (qty[i.id] !== undefined ? qty[i.id] : String(defQty(i)));
  const chosen = lines.map((i) => ({ i, n: Number(String(q(i)).replace(',', '.')) })).filter((x) => x.n > 0);
  const okCount = chosen.filter((x) => ticks[x.i.id]?.ok).length;

  const onScan = async (text) => {
    if (scanning) return;
    const info = readCode(text);
    if (info.code.length < 3) { toast('Mã quá ngắn', true); return; }
    setScanning(true);
    try {
      const found = await lookupCode(info.code);
      const line = matchLine(lines, found, ticks);
      const r = judge(info, found, line, today());
      setLast({ ...r, info, found, line });
      log.current.push({ item_id: line?.id ?? 0, ok: r.ok, batch_no: r.batch_no });
      if (r.ok && line) {
        setTicks((t) => ({ ...t, [line.id]: { ok: true, batch_no: r.batch_no, batch_id: null, manual: null, scans: (t[line.id]?.scans || 0) + 1 } }));
      } else { setBad((n) => n + 1); buzz(); }
      if (r.tone === 'bad') buzz();
    } catch (e) { toast(e.message || 'Không tra được mã', true); } finally { setScanning(false); }
  };

  const confirmSwitch = () => {
    if (reason.trim().length < 3) { toast('Nhập lý do đổi lô (ít nhất 3 ký tự)', true); return; }
    setTicks((t) => ({ ...t, [sw.line.id]: { ok: true, batch_no: sw.box.batch_no, batch_id: sw.box.id, manual: reason.trim(), scans: (t[sw.line.id]?.scans || 0) + 1 } }));
    setLast((l) => (l ? { ...l, ok: true, tone: 'warn', notes: [{ tone: 'warn', text: `Đã chọn lô ${sw.box.batch_no} theo hộp (đổi lô thủ công, có lý do)` }], switchTo: null } : l));
    setSw(null); setReason('');
  };

  const [dispense, busy] = useAction(async () => {
    if (!needNet('Phát thuốc')) return undefined;
    if (!chosen.length) { toast('Nhập số lượng phát cho ít nhất một thuốc', true); return undefined; }
    if (ctrl) {
      if (!rc.name.trim() || !rc.id_doc.trim() || !rc.address.trim()) { toast('Nhập đủ họ tên, giấy tờ, địa chỉ người nhận thuốc kiểm soát', true); return undefined; }
      if (!su.username.trim() || !su.password) { toast('Cần người thứ hai xác nhận (tài khoản + mật khẩu)', true); return undefined; }
    }
    const unchecked = chosen.length - okCount;
    const yob = String(p.patient.dob || '').slice(0, 4);
    const text = `Phát ${chosen.length} thuốc cho ${p.patient.name}${yob ? ` (sinh ${yob})` : ''}, mã ${p.patient.code || '—'}?`
      + (unchecked ? ` Còn ${unchecked} thuốc chưa quét kiểm.` : ' Đã quét kiểm đủ.');
    if (!(await ask(text, { title: 'Xác nhận phát thuốc', ok: 'Phát thuốc' }))) return undefined;
    const body = { prescription_id: p.id, items: chosen.map(({ i, n }) => {
      const t = ticks[i.id];
      return { item_id: i.id, qty: n, ...(t?.manual ? { batch_id: t.batch_id, reason: t.manual } : {}) };
    }) };
    if (ctrl) { body.recipient = { name: rc.name.trim(), id_doc: rc.id_doc.trim(), address: rc.address.trim() }; body.second_user = { username: su.username.trim(), password: su.password }; }
    const res = await api('/api/ph/dispense', 'POST', body);
    setSu({ username: '', password: '' });   // không giữ mật khẩu người thứ hai
    // Nhật ký quét kiểm: bằng chứng bổ sung, lỗi ghi nhật ký không làm hỏng việc đã phát
    try {
      await api('/api/m/ds/scan-checks', 'POST', { prescription_id: p.id, lines_total: chosen.length, lines_ok: okCount, mismatches: bad,
        detail: chosen.map(({ i }) => ({ item_id: i.id, ok: !!ticks[i.id]?.ok, batch_no: ticks[i.id]?.batch_no ?? null })) }, { quiet: true });
    } catch { /* bỏ qua */ }
    return res;
  }, { after: (r) => { if (r) { setDone(r); reload(); } } });

  return (
    <>
      <PatientHead p={p.patient}>
        <Badge tone={p.status === 'issued' ? 'warn' : p.status === 'dispensed' ? 'ok' : 'info'}>{{ issued: 'Chờ phát', partially_dispensed: 'Đã phát một phần', dispensed: 'Đã phát đủ', cancelled: 'Đã hủy' }[p.status] || p.status}</Badge>
        {ctrl ? <Badge tone="bad">Có thuốc kiểm soát đặc biệt</Badge> : null}
        {p.expired ? <Badge tone="bad">Đơn quá hạn ({p.age_days} ngày)</Badge> : null}
      </PatientHead>
      <p className="pa-muted">Đơn {p.code} · BS {p.doctor_name} · kê {dmy(p.issued_at)}</p>

      {done ? (
        <Section title="Kết quả phát">
          <div className={'ds-result ' + (done.shortages?.length ? 'warn' : 'ok')} data-done>
            <h3>{done.shortages?.length ? 'Đã phát một phần' : 'Đã phát đủ'} · phiếu {done.code}</h3>
            {done.dispensed.map((d, k) => <div key={k} className="ds-lot"><span>{d.drug}</span><span>Lô {d.batch_no} · HSD {dmy(d.expiry_date)} · SL {d.qty}</span></div>)}
            {done.shortages?.map((s, k) => <div key={k} className="ds-note warn"><Icon name="alert-triangle" size={18} /><span>{s.drug}: thiếu {s.missing} (chờ phát phần còn lại)</span></div>)}
          </div>
          <Btn block onClick={() => go('ds_queue')}>Về đơn chờ phát</Btn>
        </Section>
      ) : null}

      {open && !done && !p.expired ? (
        <Section title="Kiểm bằng quét">
          <ScanPad onResult={onScan} />
          <div className="ds-prog">Đã quét kiểm <b>{okCount}</b>/{chosen.length} thuốc{bad ? <> · quét sai <b>{bad}</b> lần</> : null}</div>
          {last ? (
            <div className={'ds-result ' + last.tone} role="status" data-scan-result={last.kind}>
              {last.found ? <h3>{last.found.drug.name}</h3> : <h3>Mã {last.info.code}</h3>}
              <Notes notes={last.ok ? [{ tone: 'ok', text: `Đúng thuốc, đã tích kiểm${last.batch_no ? `, lô ${last.batch_no}` : ''}` }, ...last.notes] : last.notes} />
              {last.switchTo ? <Btn kind="secondary" onClick={() => setSw({ line: last.line, box: last.switchTo })}>Phát theo lô trên hộp ({last.switchTo.batch_no})</Btn> : null}
              {last.kind === 'unknown' ? <Item icon="link" title="Gán mã này cho thuốc" sub={last.info.code} href={href('ds_drug', { code: last.info.code })} /> : null}
            </div>
          ) : null}
        </Section>
      ) : null}

      <Section title={`Thuốc trong đơn (${p.items.length})`}>
        {p.items.map((i) => {
          const t = ticks[i.id], n = Number(String(q(i)).replace(',', '.')) || 0;
          const short = i.remaining > 0 && i.in_stock < i.remaining;
          return (
            <div key={i.id} className={'ds-line' + (t?.ok ? ' ok' : '')} data-line={i.id}>
              <div className="ds-line-head">
                <div className="ds-drug">{i.drug_name}<small>{[i.strength, i.dosage_form].filter(Boolean).join(' · ')}</small></div>
                <span className="pa-row"><CtrlBadge c={i.control_class} />{t?.ok ? <Badge tone="ok">Đã kiểm</Badge> : null}</span>
              </div>
              <div>Kê <b>{i.quantity} {i.drug_unit}</b> · đã phát {i.dispensed_qty} · còn <b>{i.remaining}</b></div>
              {[i.dose, i.frequency, i.days ? `${i.days} ngày` : null, i.route, i.instructions].filter(Boolean).length
                ? <div className="ds-use">{[i.dose, i.frequency, i.days ? `${i.days} ngày` : null, i.route, i.instructions].filter(Boolean).join(' · ')}</div> : null}
              {i.remaining > 0 ? (
                <>
                  <div className="ds-lots">
                    {i.batches.length ? i.batches.slice(0, 3).map((b, k) => <LotRow key={b.id} b={b} first={k === 0} />) : <div className="ds-note bad"><Icon name="alert-triangle" size={18} /><span>Hết tồn bán được (lô còn hạn, không khóa)</span></div>}
                  </div>
                  {short && i.in_stock > 0 ? <div className="ds-note warn"><Icon name="alert-triangle" size={18} /><span>Thiếu tồn: chỉ còn {i.in_stock} {i.drug_unit}, sẽ phát một phần</span></div> : null}
                  {t?.manual ? <div className="ds-note warn"><Icon name="info" size={18} /><span>Đổi lô thủ công: lô {t.batch_no} ({t.manual})</span></div> : null}
                  {open && !done ? (
                    <label className="ds-qty"><span>Phát lần này</span>
                      <input className="pa-input" inputMode="decimal" value={q(i)} aria-label={`Số lượng phát ${i.drug_name}`}
                        onChange={(e) => setQty((o) => ({ ...o, [i.id]: e.target.value.replace(/[^\d.,]/g, '') }))} />
                      <span>{i.drug_unit}</span>
                      {n > i.remaining ? <Badge tone="bad">Quá số còn lại</Badge> : null}
                    </label>
                  ) : null}
                </>
              ) : <Badge tone="ok">Đã phát đủ</Badge>}
            </div>
          );
        })}
      </Section>

      {open && !done && ctrl ? (
        <Section title="Thuốc kiểm soát đặc biệt">
          <div className="ds-ctrl">
            <div className="ds-note bad"><Icon name="lock" size={18} /><span>Cần người nhận và một người thứ hai (bác sĩ hoặc dược sĩ khác) xác nhận bằng mật khẩu.</span></div>
            <Field label="Họ tên người nhận"><Input value={rc.name} onChange={(e) => setRc({ ...rc, name: e.target.value })} autoComplete="off" /></Field>
            <Field label="Giấy tờ tùy thân (số CCCD/hộ chiếu)"><Input value={rc.id_doc} onChange={(e) => setRc({ ...rc, id_doc: e.target.value })} autoComplete="off" /></Field>
            <Field label="Địa chỉ người nhận"><Input value={rc.address} onChange={(e) => setRc({ ...rc, address: e.target.value })} autoComplete="off" /></Field>
            <Field label="Người xác nhận thứ hai: tên đăng nhập"><Input value={su.username} onChange={(e) => setSu({ ...su, username: e.target.value })} autoComplete="off" autoCapitalize="none" /></Field>
            <Field label="Mật khẩu người xác nhận"><Input type="password" value={su.password} onChange={(e) => setSu({ ...su, password: e.target.value })} autoComplete="new-password" /></Field>
          </div>
        </Section>
      ) : null}

      {open && !done ? (
        <div className="pa-sticky-foot">
          <Btn busy={busy} icon="pill" disabled={p.expired || !lines.length} onClick={dispense}>{p.expired ? 'Đơn quá hạn' : 'Phát thuốc'}</Btn>
        </div>
      ) : null}

      <Sheet open={!!sw} title="Đổi sang lô trên hộp" onClose={() => { setSw(null); setReason(''); }}
        footer={<><Btn kind="secondary" onClick={() => { setSw(null); setReason(''); }}>Không đổi</Btn><Btn onClick={confirmSwitch}>Dùng lô này</Btn></>}>
        {sw ? <p>Lô FEFO gợi ý là <b>{sw.line.batches[0]?.batch_no}</b> nhưng hộp trên tay là lô <b>{sw.box.batch_no}</b> (HSD {dmy(sw.box.expiry_date)}). Đổi lô thủ công phải có lý do và được ghi lại.</p> : null}
        <Field label="Lý do đổi lô"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: lô gợi ý rách bao bì" /></Field>
      </Sheet>
    </>
  );
}
