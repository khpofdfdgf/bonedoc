// Khung "Từ phòng khám khác" ở màn hình khám: tóm tắt sức khỏe do bệnh nhân đồng ý chia sẻ từ các phòng khám khác (app bệnh nhân),
// xin bệnh nhân đồng ý, xin xem hồ sơ đầy đủ (bệnh nhân duyệt, 4 giờ), truy cập khẩn cấp (quyền break_glass + lý do), nhập vào bệnh án.
// Máy chủ quyết định mọi quyền (modules/pa_share); phòng khám chưa dùng app bệnh nhân hoặc tắt chia sẻ thì khung không hiện.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useApi } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { Button, Card, Icon, Loading, Modal, Muted, Tag, confirmBox, promptBox, toast } from '../../ui/index.js';
import s from './ExternalSummary.module.css';

const P = '/api/pa-share';
const when = (iso) => { const v = date(iso); return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v) ? `${v.slice(11)} ${dmy(v)}` : v; };   // giờ Việt Nam (+07)
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');

function Group({ title, rows, render, pick, sel, toggle, src }) {
  if (!rows?.length) return null;
  return (
    <div className={s.grp}>
      <b>{title}</b>
      <ul>
        {rows.map((x) => (
          <li key={x.key}>
            {pick ? <label className={s.chk}><input type="checkbox" checked={sel.has(src.tenant_code + '|' + x.key)} onChange={() => toggle(src.tenant_code + '|' + x.key)} /><span>{render(x)}</span></label> : <span>{render(x)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Source({ src, canImport, sel, toggle }) {
  const empty = !src.allergies?.length && !src.history?.length && !src.chronic?.length && !src.meds?.length;
  return (
    <div className={s.src} data-source={src.tenant_code}>
      <div className={s.srcHead}><b>{src.clinic}</b><Muted>cập nhật {when(src.as_of)}</Muted></div>
      {empty ? <Muted>Không có thông tin trong các mục được chia sẻ.</Muted> : null}
      <Group title="Dị ứng" rows={src.allergies} render={(x) => x.text} pick={canImport} sel={sel} toggle={toggle} src={src} />
      <Group title="Tiền sử bệnh" rows={src.history} render={(x) => x.text} src={src} />
      <Group title="Bệnh mạn tính" rows={src.chronic} render={(x) => `${x.name}${x.icd ? ` (${x.icd})` : ''}`} pick={canImport} sel={sel} toggle={toggle} src={src} />
      <Group title="Thuốc đang dùng" rows={src.meds} render={(x) => `${x.name}${x.dose ? ' · ' + x.dose : ''}${x.frequency ? ' · ' + x.frequency : ''} (đến ${dmy(x.until)})`} pick={canImport} sel={sel} toggle={toggle} src={src} />
    </div>
  );
}

function FullRecord({ id, onClose }) {
  const st = useApi(`${P}/requests/${id}/record`);
  return (
    <Modal open title="Hồ sơ đầy đủ từ phòng khám khác" icon="file-medical" size="wide" onClose={onClose} footer={<Button onClick={onClose}>Đóng</Button>}>
      {st.loading ? <Loading /> : st.error ? <p className={s.err}>{st.error.message}</p> : (st.data.sources.length ? st.data.sources.map((src) => (
        <div key={src.tenant_code} className={s.src}>
          <div className={s.srcHead}><b>{src.clinic}</b><Muted>cập nhật {when(src.as_of)}</Muted></div>
          {src.allergy?.length ? <p><b>Dị ứng:</b> {src.allergy.join('; ')}</p> : null}
          {src.history?.length ? <p><b>Tiền sử:</b> {src.history.join('; ')}</p> : null}
          {src.visits.map((v) => (
            <div key={v.code} className={s.visit}>
              <b>{dmy(v.date)} · {v.code}</b> {v.doctor_name ? <Muted>BS. {v.doctor_name}</Muted> : null}
              <div>{v.reason ? `Lý do: ${v.reason}. ` : ''}{v.diagnosis ? `Chẩn đoán: ${v.diagnosis.text || ''} (${v.diagnosis.icd}). ` : ''}{v.conclusion ? `Kết luận: ${v.conclusion}` : ''}</div>
              {v.prescriptions.map((rx) => <div key={rx.code}><Muted>Đơn {rx.code}:</Muted> {rx.items.map((i) => `${i.name}${i.dose ? ' ' + i.dose : ''}${i.days ? ` x ${i.days} ngày` : ''}`).join('; ')}</div>)}
            </div>
          ))}
          {!src.visits.length ? <Muted>Chưa có lượt khám.</Muted> : null}
        </div>
      )) : <Muted>Không có dữ liệu.</Muted>)}
    </Modal>
  );
}

export default function ExternalSummary({ visitId, lock, onImported }) {
  const { hasRole, can } = useSession();
  const st = useApi(`${P}/visits/${visitId}/external`);
  const [sel, setSel] = useState(() => new Set());
  const [emg, setEmg] = useState(null);     // kết quả truy cập khẩn cấp { sources, reason }
  const [rec, setRec] = useState(null);     // id yêu cầu đang xem hồ sơ đầy đủ
  const [busy, setBusy] = useState(false);
  const d = st.data;
  if (st.loading && !d) return null;
  if (st.error || !d || d.enabled === false || d.platform === false) return null;   // chưa dùng app bệnh nhân / tắt chia sẻ / chế độ một phòng khám
  const isDoc = hasRole('doctor');
  const toggle = (k) => setSel((x) => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const run = async (fn) => { setBusy(true); try { await fn(); } catch { /* api đã hiện thông báo lỗi */ } finally { setBusy(false); } };
  const reqs = d.requests || [];
  const live = (sc) => reqs.find((r) => r.scope === sc && (r.status === 'pending' || r.status === 'approved'));
  const sumReq = live('summary'), fullReq = live('full');
  const sources = emg?.sources || d.sources || [];
  const hasData = !!(d.consent || emg);

  const ask = (scope) => run(async () => {
    let reason = '';
    if (scope === 'full') { reason = await promptBox('Lý do cần xem hồ sơ đầy đủ (bệnh nhân sẽ thấy lý do này):', { required: true, multiline: true }); if (!reason) return; }
    await api(`${P}/visits/${visitId}/request`, 'POST', { scope, reason });
    toast(scope === 'full' ? 'Đã gửi yêu cầu xem hồ sơ đầy đủ, chờ bệnh nhân duyệt trên app' : 'Đã gửi yêu cầu đồng ý, chờ bệnh nhân duyệt trên app');
    st.reload();
  });
  const emergency = () => run(async () => {
    const reason = await promptBox('TRUY CẬP KHẨN CẤP: ghi lý do (ít nhất 10 ký tự). Việc này được ghi nhật ký mức cao và báo ngay cho bệnh nhân.', { required: true, multiline: true });
    if (!reason) return;
    const r = await api(`${P}/visits/${visitId}/emergency`, 'POST', { reason });
    setEmg({ ...r, reason }); setSel(new Set());
    st.reload();
  });
  const doImport = () => run(async () => {
    const items = [...sel].map((k) => { const [source, key] = k.split('|'); return { source, key }; });
    const r = await api(`${P}/visits/${visitId}/import`, 'POST', { items, ...(emg ? { emergency: true, reason: emg.reason } : {}) });
    toast(`Đã nhập ${r.imported} mục vào bệnh án${r.skipped.length ? ` (bỏ qua ${r.skipped.length}: đã có hoặc không còn trong tóm tắt)` : ''}`);
    setSel(new Set()); await onImported?.();
  });
  const stopMed = (m) => run(async () => {
    if (!(await confirmBox(`Đánh dấu bệnh nhân đã ngừng "${m.name}"? Thuốc sẽ không còn dùng để cảnh báo tương tác.`, { okText: 'Đã ngừng' }))) return;
    await api(`${P}/patients/${d.patient_id ?? 0}/external-meds/${m.id}/stop`, 'POST', {});
    st.reload();
  });

  const actions = !lock && d.open !== false && d.linked ? (
    <>
      {!d.consent && !sumReq ? <Button variant="pri" icon="link" busy={busy} onClick={() => ask('summary')}>Xin bệnh nhân đồng ý xem tóm tắt</Button> : null}
      {sumReq ? <Tag tone="warn">Đã gửi yêu cầu đồng ý lúc {when(sumReq.created_at)}, chờ bệnh nhân</Tag> : null}
      {d.sources_count > 0 && !fullReq ? <Button icon="file-medical" busy={busy} onClick={() => ask('full')}>Xin xem hồ sơ đầy đủ</Button> : null}
      {fullReq?.status === 'pending' ? <Tag tone="warn">Chờ bệnh nhân duyệt hồ sơ đầy đủ</Tag> : null}
      {fullReq?.status === 'approved' ? <Button variant="pri" icon="file-medical" onClick={() => setRec(fullReq.id)}>Xem hồ sơ đầy đủ (đến {when(fullReq.expires_at)})</Button> : null}
      {can('clinical.break_glass') ? <Button variant="danger" icon="alert-triangle" busy={busy} onClick={emergency}>Khẩn cấp</Button> : null}
    </>
  ) : null;

  return (
    <Card title="Từ phòng khám khác" icon="link" className={s.box} data-ext-summary="1">
      {d.linked === false ? <Muted>Bệnh nhân chưa liên kết tài khoản app với phòng khám này nên chưa xem được thông tin từ phòng khám khác. Mời bệnh nhân mở app, hoặc tiếp tân vào Bệnh nhân &gt; Liên kết tài khoản app.</Muted> : null}
      {d.open === false ? <Muted>Lượt khám đã đóng quá thời hạn xem thông tin từ phòng khám khác.</Muted> : null}
      {d.linked && d.open !== false && !hasData ? (
        <Muted>{d.sources_count > 0 ? 'Bệnh nhân chưa bật chia sẻ tóm tắt sức khỏe giữa các phòng khám (mặc định tắt).' : 'Bệnh nhân chưa liên kết phòng khám nào khác.'}</Muted>
      ) : null}
      {emg ? <p className={s.warn}><Icon name="alert-triangle" /> Truy cập KHẨN CẤP, đã ghi nhật ký mức cao và báo bệnh nhân. Lý do: {emg.reason}</p> : null}
      {hasData ? (
        <>
          <Muted>Nguồn: các phòng khám bệnh nhân đã liên kết, theo đồng ý của bệnh nhân. Mỗi lần xem được ghi nhật ký.</Muted>
          {sources.length ? sources.map((src) => <Source key={src.tenant_code} src={src} canImport={isDoc && !lock} sel={sel} toggle={toggle} />) : <Muted>Chưa có phòng khám nguồn nào có dữ liệu.</Muted>}
          {isDoc && !lock && sources.some((x) => x.allergies?.length || x.chronic?.length || x.meds?.length) ? (
            <div className={s.row}><Button variant="pri" icon="download" busy={busy} disabled={!sel.size} onClick={doImport}>Nhập vào bệnh án ({sel.size})</Button></div>
          ) : null}
        </>
      ) : null}
      {d.imported?.meds?.some((m) => m.status === 'active') ? (
        <div className={s.grp}>
          <b>Thuốc ngoài đã nhập (dùng để cảnh báo tương tác khi kê đơn)</b>
          <ul>{d.imported.meds.filter((m) => m.status === 'active').map((m) => (
            <li key={m.id}>{m.name} <Muted>(từ {m.source_name || m.source_tenant}{m.until ? `, đến ${dmy(m.until)}` : ''})</Muted> {isDoc && !lock ? <Button variant="ghost" onClick={() => stopMed(m)}>Đã ngừng</Button> : null}</li>
          ))}</ul>
        </div>
      ) : null}
      {actions ? <div className={s.row}>{actions}</div> : null}
      {rec ? <FullRecord id={rec} onClose={() => setRec(null)} /> : null}
    </Card>
  );
}
