// Ngoại tuyến & đồng bộ (KB-30): tải gói bệnh án đang mở về máy tính bảng, nhập sinh hiệu/bệnh án nháp khi mất mạng, đồng bộ khi có mạng,
// xung đột thì người dùng chọn bản giữ. Dữ liệu cục bộ mã hóa AES-GCM (khóa chỉ nằm trong sessionStorage của tab) và bị xóa sau khi đồng bộ hoặc khi đăng xuất
// (xem pages/clinical/offlineStore.js). Giới hạn: trang chỉ chạy offline nếu đã được tải trước (chưa có service worker/PWA cache vì cần sửa khung ứng dụng).
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Button, Card, Empty, FormGrid, Field, Icon, Loading, Tag, confirmBox } from '../ui/index.js';
import { A } from './clinical/common.js';
import { emptyState, loadState, newOpId, saveState, wipe } from './clinical/offlineStore.js';

const VITALS = [['temp', 'Nhiệt độ (°C)'], ['pulse', 'Mạch'], ['bp_sys', 'HA tâm thu'], ['bp_dia', 'HA tâm trương'], ['spo2', 'SpO2 (%)'], ['weight', 'Cân nặng (kg)']];

export default function ClinOffline() {
  const { user } = useSession();
  const uid = user?.id;
  const [S, setS] = useState(null);            // null = đang đọc kho cục bộ
  const [msg, setMsg] = useState([]);          // các dòng thông báo
  const [online, setOnline] = useState(navigator.onLine);
  const [editing, setEditing] = useState(null);
  const ref = useRef(null);
  ref.current = S;

  useEffect(() => { loadState(uid).then(setS); }, [uid]);
  useEffect(() => {
    const on = () => { setOnline(true); setMsg(['Đã có mạng trở lại.']); };
    const off = () => { setOnline(false); setMsg(['Mất mạng: thay đổi được lưu cục bộ.']); };
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const commit = async (next, notes) => { setS(next); await saveState(uid, next); if (notes) setMsg(notes); };

  const [download, downloading] = useAction(async () => {
    const r = await api(`${A}/offline/pack`);
    await commit({ ...S, pack: r.items }, [`Đã tải ${r.items.length} bệnh án.`]);
  });

  const clear = async () => {
    if (S.ops.length && !(await confirmBox('Còn thay đổi chưa đồng bộ sẽ mất. Xóa?', { danger: true, okText: 'Xóa' }))) return;
    wipe(uid); setS(emptyState()); setEditing(null); setMsg(['Đã xóa dữ liệu cục bộ.']);
  };

  const [sync, syncing] = useAction(async () => {
    const sent = S.ops.slice();
    const r = await api(`${A}/sync`, 'POST', { ops: sent.map(({ title, ...o }) => o) });
    const by = Object.fromEntries(r.results.map((x) => [x.client_id, x]));
    const keep = [], notes = [], conflicts = [...S.conflicts];
    for (const o of sent) {
      const x = by[o.client_id];
      if (!x) { keep.push(o); continue; }
      if (x.status === 'applied') continue;
      if (x.status === 'conflict') { conflicts.push({ client_id: o.client_id, title: o.title, fields: x.fields, server: x.server, data: o.data }); continue; }
      if (x.status === 'needs_review') { keep.push({ ...o, data: { ...o.data, confirm: true } }); notes.push(`${o.title}: chỉ số bất thường (${(x.issues || []).join('; ')}). Bấm đồng bộ lại để xác nhận.`); continue; }
      notes.push(`${o.title}: ${x.error || x.status}`);   // lỗi vĩnh viễn (bệnh án khóa, không đủ quyền): báo người dùng, bỏ khỏi hàng chờ
    }
    if (!keep.length && !conflicts.length) {
      wipe(uid); setS(emptyState()); setEditing(null);
      notes.push('Đã đồng bộ đủ, dữ liệu cục bộ đã được xóa.');
      setMsg(notes);
    } else await commit({ ...S, pack: S.pack, ops: keep, conflicts }, notes.length ? notes : ['Đã đồng bộ.']);
  });

  const [resolve] = useAction(async (c, keepWhich) => {
    const r = await api(`${A}/sync/resolve`, 'POST', { client_id: c.client_id, keep: keepWhich });
    await commit({ ...S, conflicts: S.conflicts.filter((x) => x !== c) }, [r.ok ? 'Đã xử lý xung đột.' : `Chưa áp dụng được: ${r.status}`]);
  });

  const saveLocal = async (p, e) => {
    const f = formData(e.currentTarget), at = new Date().toISOString();
    const vit = {};
    for (const [k] of VITALS) { const v = f['v_' + k]; if (v !== '' && v != null && String(v) !== String(p.vitals[k] ?? '')) vit[k] = Number(String(v).replace(',', '.')); }
    const dr = {};
    for (const k of ['history', 'exam']) if (f['d_' + k] != null && f['d_' + k] !== (p.draft[k] ?? '')) dr[k] = f['d_' + k];
    const ops = [...S.ops];
    if (Object.keys(vit).length) ops.push({ client_id: newOpId(), type: 'vitals', encounter_id: p.encounter_id, base_rev: p.base_rev, data: vit, client_at: at, title: `${p.patient.full_name} - sinh hiệu` });
    if (Object.keys(dr).length) ops.push({ client_id: newOpId(), type: 'draft', encounter_id: p.encounter_id, base_rev: p.base_rev, data: dr, client_at: at, title: `${p.patient.full_name} - bệnh án nháp` });
    await commit({ ...S, ops }, ['Đã lưu cục bộ, chờ đồng bộ.']);
    setEditing(null);
  };

  if (!S) return <Loading />;
  const p = editing != null ? S.pack[editing] : null;
  return (
    <div data-page="clin_offline">
      <div className="toolbar">
        <Tag tone={online ? 'ok' : 'warn'}>{online ? 'Có mạng' : 'Đang ngoại tuyến'}</Tag>
        <Button icon="download" iconSize={14} disabled={!online} busy={downloading} onClick={download}>Tải gói bệnh án đang mở</Button>
        <Button variant="pri" icon="refresh" iconSize={14} disabled={!online || !S.ops.length} busy={syncing} onClick={sync}>Đồng bộ ({S.ops.length})</Button>
        <Button variant="ghost" icon="trash" iconSize={14} onClick={clear}>Xóa dữ liệu cục bộ</Button>
      </div>
      {msg.length > 0 && <div className="card" role="status">{msg.map((m, i) => <div key={i}>{m}</div>)}</div>}
      {S.conflicts.length > 0 && (
        <div className="card warn">
          <h3 className="inline"><Icon name="alert-triangle" /> Xung đột cần chọn bản giữ</h3>
          {S.conflicts.map((c) => (
            <div className="card" key={c.client_id}>
              <b>{c.title}</b> - trường: {c.fields.join(', ')}
              <div className="grid">
                <div><div className="muted">Bản máy chủ (người khác vừa sửa)</div><pre>{JSON.stringify(c.server, null, 1)}</pre></div>
                <div><div className="muted">Bản ngoại tuyến của bạn</div><pre>{JSON.stringify(c.data, null, 1)}</pre></div>
              </div>
              <div className="toolbar">
                <Button onClick={() => resolve(c, 'server')}>Giữ bản máy chủ</Button>
                <Button variant="pri" onClick={() => resolve(c, 'local')}>Giữ bản của tôi</Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Card title={`Bệnh án đã tải (${S.pack.length})`} icon="clipboard-list">
        {S.pack.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Bệnh nhân</th><th>Lượt khám</th><th>Sinh hiệu</th><th /></tr></thead>
              <tbody>
                {S.pack.map((x, i) => (
                  <tr key={x.encounter_id ?? i}>
                    <td><b>{x.patient.full_name}</b>{x.patient.allergy && <> <Tag tone="bad">Dị ứng: {x.patient.allergy}</Tag></>}</td>
                    <td>{x.visit_code}</td>
                    <td>{['temp', 'pulse', 'bp_sys', 'spo2'].filter((k) => x.vitals[k] != null).map((k) => `${k}=${x.vitals[k]}`).join(' ') || '—'}</td>
                    <td><Button icon="edit" iconSize={14} onClick={() => setEditing(i)}>Nhập liệu</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty text='Chưa có gói. Khi còn mạng, bấm "Tải gói bệnh án đang mở" (chỉ gồm bệnh án đã mở).' icon="inbox" />}
      </Card>
      <Card title={`Chờ đồng bộ (${S.ops.length})`}>
        {S.ops.length ? (
          <ul>{S.ops.map((o) => <li key={o.client_id}>{o.title}: {Object.keys(o.data).join(', ')} <span className="muted">{o.client_at.slice(11, 16)}</span></li>)}</ul>
        ) : <p className="muted">Không có thay đổi chờ gửi.</p>}
      </Card>
      {p && (
        <form className="card" key={p.encounter_id ?? editing} onSubmit={(e) => { e.preventDefault(); saveLocal(p, e); }}>
          <h3>{p.patient.full_name}</h3>
          <FormGrid>
            {VITALS.map(([k, l]) => <Field key={k} label={l}><input name={'v_' + k} inputMode="decimal" defaultValue={p.vitals[k] ?? ''} /></Field>)}
          </FormGrid>
          {p.can_edit_draft && (
            <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Field label="Bệnh sử"><textarea name="d_history" rows={3} defaultValue={p.draft.history ?? ''} /></Field>
              <Field label="Khám lâm sàng"><textarea name="d_exam" rows={3} defaultValue={p.draft.exam ?? ''} /></Field>
            </div>
          )}
          <div className="toolbar">
            <Button variant="pri" type="submit" icon="save">Lưu cục bộ</Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>Đóng</Button>
          </div>
        </form>
      )}
    </div>
  );
}
