// Đơn thuốc: các đơn đã kê + soạn đơn mới (tìm thuốc, đơn mẫu, kê lại, liều mg/kg cho trẻ em, cảnh báo dị ứng / tương tác /
// trùng hoạt chất / QUÁ LIỀU). Cảnh báo "chặn" bắt buộc nhập lý do (override_reasons) mới kê được; máy chủ kiểm lại.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { Button, Card, Icon, Tag, promptBox, toast } from '../../ui/index.js';
import { A, rxItem, rxQty, rxReady, rxRowOf, useSearch } from './common.js';
import s from './exam.module.css';

const RX_ST = { issued: 'Đã kê', dispensed: 'Đã phát', partially_dispensed: 'Phát một phần', cancelled: 'Đã hủy' };
const RX_TYPE = { narcotic: 'Gây nghiện', psychotropic: 'Hướng thần' };
const WARN_CLASS = { contraindicated: 'bad', severe: 'bad', moderate: 'warn', minor: 'warn' };
const WARN_KIND = { allergy: 'DỊ ỨNG', interaction: 'TƯƠNG TÁC', duplicate: 'TRÙNG HOẠT CHẤT', max_dose: 'QUÁ LIỀU' };
const numIn = (v) => { const m = String(v || '').match(/[\d]+(?:[.,]\d+)?/); return m ? Number(m[0].replace(',', '.')) : ''; };

const LT_HINT = 'Đơn của người dùng thuốc dài ngày: hệ thống nhắc người bệnh tái khám, lấy thuốc trước khi hết thuốc (tin nhắc không ghi tên thuốc).';

function RxOld({ rows, lock, refresh }) {
  const [marked, setMarked] = useState(() => new Set());
  const ids = rows.filter((r) => r.status !== 'cancelled').map((r) => r.id).join(',');
  useEffect(() => {
    if (!ids) { setMarked(new Set()); return undefined; }
    let live = true;
    api(`${A}/refills/marks?ids=${ids}`, 'GET', undefined, { quiet: true }).then((r) => { if (live) setMarked(new Set(r.ids)); }).catch(() => {});
    return () => { live = false; };
  }, [ids]);
  const toggleLT = async (r, on) => {
    try {
      await api(`${A}/prescriptions/${r.id}/long-term`, 'POST', { on });
      setMarked((m) => { const n = new Set(m); if (on) n.add(r.id); else n.delete(r.id); return n; });
      toast(on ? 'Đã đánh dấu đơn dài ngày: sẽ nhắc người bệnh trước khi hết thuốc' : 'Đã bỏ đánh dấu đơn dài ngày');
    } catch { /* toast */ }
  };
  const cancel = async (r) => {
    const reason = await promptBox('Lý do hủy đơn:', { required: true });
    if (!reason) return;
    try { await api(`${A}/prescriptions/${r.id}/cancel`, 'POST', { reason }); toast('Đã hủy đơn'); refresh(); } catch { /* toast */ }
  };
  if (!rows.length) return <p className="muted" style={{ margin: '0 0 8px' }}>Chưa có đơn thuốc.</p>;
  return rows.map((r) => (
    <div key={r.id} className={`card ${s.rxCard}`}>
      <div className="toolbar" style={{ margin: 0 }}>
        <b>{r.code}</b>
        <Tag tone={r.status === 'cancelled' ? 'bad' : 'ok'}>{RX_ST[r.status] || r.status}</Tag>
        {r.rx_type !== 'normal' && <Tag tone="warn">{RX_TYPE[r.rx_type] || r.rx_type}</Tag>}
        {r.national_rx_code && <Tag tone="ok" title="Mã liên thông đơn thuốc quốc gia (mô phỏng)">{r.national_rx_code}</Tag>}
        <span className="grow" />
        <a href={`${A}/prescriptions/${r.id}/print`} target="_blank" rel="noopener"><Icon name="printer" /> In đơn</a>
        {!lock && r.status === 'issued' && <Button variant="ghost" icon="x" iconSize={14} onClick={() => cancel(r)}>Hủy đơn</Button>}
      </div>
      <div className="muted">{r.items.map((i) => `${i.active_ingredient} ${i.strength} × ${i.quantity} ${i.unit} (${i.dose}, ${i.frequency}, ${i.days} ngày)`).join(' · ')}</div>
      {r.advice && <div className="muted">Lời dặn: {r.advice}</div>}
      {!lock && r.status !== 'cancelled' && (
        <label className={s.inline} title={LT_HINT}>
          <input type="checkbox" checked={marked.has(r.id)} onChange={(ev) => toggleLT(r, ev.target.checked)} /> Đơn dài ngày (nhắc tái khám khi sắp hết thuốc)
        </label>
      )}
      {r.delivery && <div><Tag tone="ok"><Icon name="truck" size={14} /> Giao tận nơi</Tag> {r.delivery.recipient_name}, {r.delivery.phone}, {r.delivery.address}</div>}
    </div>
  ));
}

function Warnings({ warnings, reasons, setReasons }) {
  if (!warnings.length) return null;
  return (
    <div className={`card ${s.warnBox}`} role="alert">
      <h3 className="inline"><Icon name="alert-triangle" /> Cảnh báo kê đơn</h3>
      {warnings.map((w) => (
        <div key={w.key} style={{ marginBottom: 8 }}>
          <Tag tone={WARN_CLASS[w.severity] || 'warn'}>{WARN_KIND[w.kind] || w.kind}</Tag> <b>{w.message}</b>
          {w.blocking && (
            <input value={reasons[w.key] || ''} onChange={(ev) => setReasons({ ...reasons, [w.key]: ev.target.value })} data-reason={w.key}
              aria-label={`Lý do vẫn kê: ${w.message}`} placeholder="Lý do vẫn kê (bắt buộc, được ghi lại)" style={{ width: '100%', marginTop: 4 }} />
          )}
        </div>
      ))}
    </div>
  );
}

function RxRows({ rows, setRow, del, calc }) {
  if (!rows.length) return null;
  const inp = (i, k, w, extra = {}) => <input value={rows[i][k]} style={{ width: w }} onChange={(ev) => setRow(i, k, ev.target.value)} aria-label={`${k} ${rows[i].name}`} {...extra} />;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Thuốc</th><th className="num">Liều/lần</th><th className="num">Lần/ngày</th><th className="num">Ngày</th><th className="num">SL</th><th>Đường</th><th>Cách dùng</th><th className="num">mg/kg</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${i}-${r.drug_id}`} className={s.rxRow}>
              <td>
                <b>{r.name}</b><br /><span className="muted">{r.ai} {r.strength}</span>
                {r.inactive ? <><br /><Tag tone="bad">ngừng sử dụng: cần thay thế</Tag></>
                  : r.out_of_stock ? <><br /><Tag tone="warn">hết hàng</Tag></>
                    : r.stock != null ? <><br /><Tag tone="ok">tồn {r.stock}</Tag></> : null}
              </td>
              <td className="num">{inp(i, 'per_dose', 70, { type: 'number', step: 'any', min: 0 })}</td>
              <td className="num">{inp(i, 'times_per_day', 60, { type: 'number', min: 1 })}</td>
              <td className="num">{inp(i, 'days', 60, { type: 'number', min: 1 })}</td>
              <td className="num"><b>{rxQty(r)}</b> {r.unit || ''}</td>
              <td>{inp(i, 'route', 80)}</td>
              <td>{inp(i, 'instructions', 130, { placeholder: 'vd: sau ăn' })}</td>
              <td className="num">
                {inp(i, 'mg_per_kg', 70, { type: 'number', step: 'any', min: 0, title: 'Liều mg/kg mỗi lần (trẻ em): bấm Tính để quy đổi theo cân nặng' })}{' '}
                <Button variant="ghost" icon="refresh" iconSize={14} iconOnly title="Tính liều theo cân nặng" onClick={() => calc(i)} />
              </td>
              <td><Button variant="ghost" icon="trash" iconSize={14} iconOnly title={`Bỏ thuốc ${r.name}`} onClick={() => del(i)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RxEditor({ encId, patient, allergy, dx, followupDate, saveAll, refresh, lists }) {
  const [rows, setRows] = useState([]);
  const [advice, setAdvice] = useState('');
  const [reasons, setReasons] = useState({});
  const [warnings, setWarnings] = useState([]);
  const [dlv, setDlv] = useState({ on: false, name: patient?.full_name || '', phone: patient?.phone || '', addr: patient?.address || '', note: '' });
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [prev, setPrev] = useState(null);
  const [prevSel, setPrevSel] = useState('');
  const [busy, setBusy] = useState(false);
  const [longTerm, setLongTerm] = useState(false);
  const [rxTpls, setRxTpls] = useState(lists.rxTpls);

  const setRow = (i, k, v) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const del = (i) => setRows((x) => x.filter((_, j) => j !== i));

  // Kiểm tra dị ứng / tương tác / trùng / liều tối đa mỗi khi đơn đủ thông tin hoặc dị ứng thay đổi
  const ready = rows.filter(rxReady);
  const sig = JSON.stringify(ready.map(rxItem)) + (ready.length === rows.filter((r) => !r.inactive).length ? '+' : '-') + allergy;
  useEffect(() => {
    if (!ready.length || ready.length !== rows.filter((r) => !r.inactive).length) { setWarnings([]); return undefined; }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await api(`${A}/encounters/${encId}/check-rx`, 'POST', { items: ready.map(rxItem) }, { quiet: true });
        if (live) setWarnings(r.warnings || []);
      } catch { /* giữ nguyên cảnh báo cũ; máy chủ kiểm lại khi kê */ }
    }, 500);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, encId]);

  useSearch(q.trim(), async (t) => {
    if (!t) { setFound(null); return; }
    try { setFound(await api(`${A}/drugs?q=${encodeURIComponent(t)}`, 'GET', undefined, { quiet: true })); } catch { setFound(null); }
  });

  const addDrug = (x) => {
    if (rows.some((r) => r.drug_id === x.id)) { toast('Thuốc đã có trong đơn', true); return; }
    setRows([...rows, rxRowOf(x)]);
    setQ(''); setFound(null);
  };
  const applyTpl = async (id) => {
    if (!id) return;
    try {
      const r = await api(`${A}/templates/${id}/expand`);
      setRows((x) => [...x, ...r.items.map((it) => rxRowOf(it, { per_dose: it.per_dose ?? '', times_per_day: it.times_per_day ?? '', days: it.days ?? '', route: it.route || 'uống', instructions: it.instructions || '' }))]);
      if (r.advice) setAdvice(r.advice);
    } catch { /* toast */ }
  };
  const loadPrev = async () => {
    try {
      const r = await api(`${A}/records/${patient.id}`);
      const list = r.encounters.flatMap((x) => x.prescriptions.filter((p) => p.status !== 'cancelled').map((p) => ({ ...p, at: x.registered_at })));
      setPrev(list); setPrevSel(list[0] ? String(list[0].id) : '');
    } catch { /* toast */ }
  };
  const reuse = async () => {
    try {
      const x = await api(`${A}/prescriptions/${prevSel}/expand`);
      setRows((o) => [...o, ...x.items.map((it) => rxRowOf(it, { per_dose: numIn(it.dose), times_per_day: numIn(it.frequency), days: it.days, route: it.route, instructions: it.instructions || '' }))]);
      if (x.advice) setAdvice(x.advice);
      setPrev(null);
    } catch { /* toast */ }
  };
  const saveTpl = async () => {
    if (!rows.length) { toast('Chưa có thuốc trong đơn', true); return; }
    const name = await promptBox('Tên đơn mẫu:', { required: true });
    if (!name) return;
    try {
      await api(`${A}/templates`, 'POST', { name, advice: advice || null, items: rows.map(rxItem) });
      toast('Đã lưu đơn mẫu');
      setRxTpls(await api(`${A}/templates`));
    } catch { /* toast */ }
  };
  const calc = async (i) => {
    const r = rows[i];
    if (!(Number(r.mg_per_kg) > 0) || !(Number(r.times_per_day) > 0)) { toast('Nhập mg/kg mỗi lần và số lần/ngày', true); return; }
    try {
      const c = await api(`${A}/encounters/${encId}/dose-calc`, 'POST', { drug_id: r.drug_id, mg_per_kg: Number(r.mg_per_kg), times_per_day: Number(r.times_per_day), days: Number(r.days) || 1 });
      setRow(i, 'per_dose', c.per_dose_units);
      toast(`Cân nặng ${c.weight} kg: ${c.per_dose_mg} mg/lần = ${c.per_dose_units} ${r.unit || 'đơn vị'}`);
    } catch { /* toast */ }
  };

  const prescribe = async () => {
    if (!rows.length) { toast('Chưa có thuốc trong đơn', true); return; }
    const inactive = rows.filter((r) => r.inactive);
    if (inactive.length) { toast(`Thuốc ngừng sử dụng: ${inactive.map((r) => r.name).join(', ')}. Hãy thay thế hoặc bỏ khỏi đơn`, true); return; }
    if (!rows.every(rxReady)) { toast('Mỗi thuốc cần liều, số lần/ngày và số ngày', true); return; }
    if (!dx.icd) { toast('Cần chọn chẩn đoán chính (ICD-10) trước khi kê đơn', true); return; }
    const clean = {};
    for (const [k, v] of Object.entries(reasons)) if (String(v).trim()) clean[k] = String(v).trim();
    // CHẶN: cảnh báo nặng (dị ứng, tương tác nặng, quá liều) chưa có lý do thì không gửi đi
    if (warnings.some((w) => w.blocking && !clean[w.key])) {
      toast('Cần nhập lý do cho các cảnh báo trước khi kê đơn', true);
      document.querySelector('[data-reason]')?.focus();
      return;
    }
    setBusy(true);
    try {
      await saveAll(true);
      const body = { items: rows.map(rxItem), advice: advice || undefined, followup_date: followupDate || undefined, override_reasons: clean };
      if (dlv.on) body.delivery = { requested: true, recipient_name: dlv.name, phone: dlv.phone, address: dlv.addr, note: dlv.note };
      const r = await api(`${A}/encounters/${encId}/prescribe`, 'POST', body);
      if (r.needs_confirmation) {
        if (r.warnings) setWarnings(r.warnings);
        toast('Cần nhập lý do cho các cảnh báo trước khi kê đơn', true);
        return;
      }
      if (r.ok) {
        let note = '';
        if (longTerm) {
          const res = await Promise.all((r.prescriptions || []).map((p) => api(`${A}/prescriptions/${p.id}/long-term`, 'POST', { on: true }, { quiet: true }).then(() => true, () => false)));
          note = res.every(Boolean) ? '. Đã đánh dấu đơn dài ngày' : '. Chưa đánh dấu được đơn dài ngày, hãy tích lại ở đơn vừa kê';
        }
        toast('Đã kê đơn' + note); setRows([]); setLongTerm(false); refresh();
      }
    } catch { /* api đã hiện toast */ } finally { setBusy(false); }
  };

  const D = (k) => (ev) => setDlv({ ...dlv, [k]: ev.target.value });
  return (
    <>
      <h3 style={{ fontSize: 14 }}>Kê đơn mới</h3>
      <div className="toolbar">
        <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Tìm thuốc theo tên hoặc hoạt chất" style={{ minWidth: 260 }} autoComplete="off" aria-label="Tìm thuốc" />
        <select value="" onChange={(ev) => applyTpl(ev.target.value)} aria-label="Áp dụng đơn mẫu">
          <option value="">Áp dụng đơn mẫu…</option>
          {rxTpls.map((t) => <option key={t.id} value={t.id}>{t.name}{t.shared ? ' (chung)' : ''}</option>)}
        </select>
        <Button variant="ghost" icon="repeat" onClick={loadPrev}>Kê lại đơn cũ</Button>
      </div>
      {found && (found.length ? (
        <div style={{ marginBottom: 8 }}>
          {found.slice(0, 8).map((x) => (
            <div key={x.id} className="toolbar" style={{ margin: 0 }}>
              <span className="grow">
                <b>{x.name}</b> <span className="muted">{x.active_ingredient} {x.strength} · {x.dosage_form || ''}</span>
                {x.stock != null && <> <Tag tone={x.stock > 0 ? 'ok' : 'bad'}>tồn {x.stock}</Tag></>}
                {x.control_class && x.control_class !== 'normal' && <> <Tag tone="warn">{x.control_class}</Tag></>}
              </span>
              <Button icon="plus" iconSize={14} onClick={() => addDrug(x)}>Thêm</Button>
            </div>
          ))}
        </div>
      ) : <p className="muted">Không thấy thuốc</p>)}
      {prev && (prev.length ? (
        <div className="toolbar">
          <select value={prevSel} onChange={(ev) => setPrevSel(ev.target.value)} aria-label="Đơn cũ">
            {prev.map((p) => <option key={p.id} value={p.id}>{p.code} — {date(p.at)}</option>)}
          </select>
          <Button variant="pri" onClick={reuse}>Dùng lại</Button>
        </div>
      ) : <p className="muted">Chưa có đơn cũ.</p>)}
      <RxRows rows={rows} setRow={setRow} del={del} calc={calc} />
      <Warnings warnings={warnings} reasons={reasons} setReasons={setReasons} />
      <label style={{ display: 'block' }}>Lời dặn dùng thuốc
        <textarea rows={2} value={advice} onChange={(ev) => setAdvice(ev.target.value)} placeholder="Lời dặn in trên đơn" />
      </label>
      <label className={s.inline} title={LT_HINT} style={{ display: 'block', margin: '6px 0' }}>
        <input type="checkbox" checked={longTerm} onChange={(ev) => setLongTerm(ev.target.checked)} /> <Icon name="repeat" size={16} /> Đơn dài ngày (nhắc tái khám khi sắp hết thuốc)
      </label>
      <fieldset className="card" style={{ margin: '8px 0' }}>
        <legend style={{ padding: '0 6px' }}>
          <label className={s.inline}><input type="checkbox" checked={dlv.on} onChange={(ev) => setDlv({ ...dlv, on: ev.target.checked })} /> <Icon name="truck" size={16} /> Giao thuốc tận nơi</label>
        </legend>
        <p className="muted" style={{ margin: '0 0 6px' }}>Không áp dụng cho đơn có thuốc gây nghiện, hướng thần, tiền chất hoặc nhóm kiểm soát đặc biệt khác. Dược sĩ sẽ đóng gói và giao sau khi khám xong.</p>
        {dlv.on && (
          <div className="form-grid">
            <label>Người nhận<input maxLength={120} value={dlv.name} onChange={D('name')} /></label>
            <label>Số điện thoại<input inputMode="tel" maxLength={16} value={dlv.phone} onChange={D('phone')} /></label>
            <label>Địa chỉ giao<input maxLength={300} value={dlv.addr} onChange={D('addr')} /></label>
            <label>Ghi chú giao hàng<input maxLength={300} placeholder="Ví dụ: gọi trước khi đến" value={dlv.note} onChange={D('note')} /></label>
          </div>
        )}
      </fieldset>
      <div className="toolbar" style={{ marginTop: 6 }}>
        {lists.advice.slice(0, 10).map((a) => (
          <button key={a.text} type="button" className={`ghost ${s.advice}`} onClick={() => setAdvice((t) => (t ? `${t}\n${a.text}` : a.text))}>{a.text}</button>
        ))}
      </div>
      <div className="toolbar">
        <Button variant="pri" icon="pill" busy={busy} onClick={prescribe}>Kê đơn</Button>
        <Button icon="save" onClick={saveTpl}>Lưu thành đơn mẫu</Button>
      </div>
    </>
  );
}

export default function PrescriptionCard({ lock, d, lists, ...rest }) {
  return (
    <Card title="Đơn thuốc" icon="pill">
      <RxOld rows={d.prescriptions} lock={lock} refresh={rest.refresh} />
      {!lock && <RxEditor encId={d.encounter.id} patient={d.patient} lists={lists} {...rest} />}
    </Card>
  );
}
