// CĐHA gửi đối tác: gửi chỉ định chụp CT/MRI... cho trung tâm đối tác (bắt buộc ghi đồng ý của bệnh nhân), in phiếu hẹn,
// theo dõi ca, xem ảnh + báo cáo đối tác nộp, Nhận kết quả, đối soát. Quyền xem ảnh: bác sĩ chỉ định/của lượt khám/có phạm vi 'records'; KTV cùng chi nhánh.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { money, qs, today } from '../lib/format.js';
import { printHtml } from '../lib/print.js';
import { Async, Button, Card, Empty, Field, Icon, Modal, Stat, Stats, Table, Tabs, Tag, confirmBox, promptBox, toast } from '../ui/index.js';
import { MATCH, MODALITIES, PDF_NOTICE, PRIORITIES, SOURCE_LABEL, STATUS, fmtSize, stamp } from './imaging/common.js';
import ViewerPanel from './imaging/ViewerPanel.jsx';
import s from './imaging/imaging.module.css';

const A = '/api/imaging';

async function printSlip(id) {
  try { const d = await api(`${A}/orders/${id}/slip`); printHtml(d.title, d.html); } catch { /* đã báo lỗi */ }
}

export default function ImgOrders() {
  const { hasRole } = useSession();
  const clinical = ['doctor', 'technician', 'receptionist', 'nurse', 'manager'].some(hasRole);
  const fin = hasRole('accountant') || hasRole('manager');
  const [tab, setTab] = useState(clinical ? 'orders' : 'reconcile');
  const [openId, setOpenId] = useState(null);
  const tabs = [clinical && { key: 'orders', label: 'Ca đã gửi', icon: 'scan' }, clinical && { key: 'todo', label: 'Chỉ định cần gửi', icon: 'clipboard-list' }, fin && { key: 'reconcile', label: 'Đối soát', icon: 'chart' }].filter(Boolean);
  return (
    <div data-page="img_orders">
      {openId ? <Detail id={openId} onBack={() => setOpenId(null)} /> : (
        <>
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
          {tab === 'orders' && <Orders onOpen={setOpenId} />}
          {tab === 'todo' && <Todo onOpen={setOpenId} />}
          {tab === 'reconcile' && <Reconcile />}
        </>
      )}
    </div>
  );
}

function Orders({ onOpen }) {
  const [f, setF] = useState({ status: '', partner_id: '', q: '' });
  const st = useApi(`${A}/orders${qs(f)}`);
  const partners = useApi(`${A}/partners`);
  return (
    <>
      <div className="toolbar">
        <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Bệnh nhân, mã bệnh nhân hoặc mã ca" aria-label="Tìm" />
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Trạng thái">
          <option value="">Mọi trạng thái</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}
        </select>
        <select value={f.partner_id} onChange={(e) => setF({ ...f, partner_id: e.target.value })} aria-label="Đối tác">
          <option value="">Mọi đối tác</option>
          {(partners.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Button icon="refresh" iconOnly title="Tải lại" onClick={st.reload} />
      </div>
      <Async state={st}>
        {(rows) => (
          <Card>
            <Table rows={rows} onRowClick={(x) => onOpen(x.id)} empty={<Empty text="Chưa có ca nào gửi đối tác" icon="scan" />} columns={[
              { key: 'code', label: 'Mã ca' },
              { key: 'created_at', label: 'Gửi lúc', render: (x) => stamp(x.created_at) },
              { key: 'patient_name', label: 'Bệnh nhân', render: (x) => <><b>{x.patient_name}</b> <span className="muted">{x.patient_code}</span></> },
              { key: 'service_name', label: 'Dịch vụ' },
              { key: 'partner_name', label: 'Đối tác' },
              { key: 'modality', label: 'Loại', render: (x) => MODALITIES[x.modality] },
              { key: 'file_count', label: 'Ảnh/tệp', num: true },
              { key: 'status', label: 'Trạng thái', render: (x) => <><Tag tone={STATUS[x.status][0]}>{STATUS[x.status][1]}</Tag>{x.signed && <Tag tone="ok">Đã ký</Tag>}{x.critical && <Tag tone="bad">Nguy kịch</Tag>}{x.mismatch && <Tag tone="bad">Lệch hồ sơ</Tag>}</> },
            ]} />
          </Card>
        )}
      </Async>
    </>
  );
}

function Todo({ onOpen }) {
  const st = useApi(`${A}/candidates`);
  const [sel, setSel] = useState(null);
  return (
    <>
      <Async state={st}>
        {(rows) => (
          <Card title="Chỉ định chẩn đoán hình ảnh chưa gửi đối tác" icon="clipboard-list">
            <Table rows={rows} rowKey={(x) => x.visit_service_id} empty={<Empty text="Không có chỉ định nào đang chờ" icon="scan" />} columns={[
              { key: 'created_at', label: 'Chỉ định lúc', render: (x) => stamp(x.created_at) },
              { key: 'patient_name', label: 'Bệnh nhân', render: (x) => <><b>{x.patient_name}</b> <span className="muted">{x.patient_code}</span></> },
              { key: 'service_name', label: 'Dịch vụ' },
              { key: 'visit_code', label: 'Lượt khám' },
              { key: 'act', label: '', render: (x) => <Button icon="external" iconSize={14} onClick={() => setSel(x)} data-role="img-send">Gửi đối tác chụp</Button> },
            ]} />
          </Card>
        )}
      </Async>
      {sel && <SendForm cand={sel} onClose={() => setSel(null)} onDone={(o) => { setSel(null); st.reload(); onOpen(o.id); }} />}
    </>
  );
}

function SendForm({ cand, onClose, onDone }) {
  const partners = useApi(`${A}/partners`), cfg = useApi(`${A}/config`);
  const [v, setV] = useState({ partner_id: '', modality: cand.modality, body_part: '', contrast: false, priority: 'routine', safety_note: '', clinical_info: '', note: '', partner_cost: 0, price: cand.unit_price, consent: false });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const [send, busy] = useAction(async () => {
    const r = await api(`${A}/orders`, 'POST', { ...v, visit_service_id: cand.visit_service_id, partner_id: Number(v.partner_id), partner_cost: Number(v.partner_cost) || 0, price: Number(v.price) || 0 });
    printSlip(r.id);
    return r;
  }, { ok: (r) => `Đã gửi ca ${r.code}`, after: onDone });
  const ready = v.partner_id && v.consent;
  return (
    <Modal open title={`Gửi đối tác chụp: ${cand.service_name}`} icon="scan" onClose={onClose} size="wide"
      footer={<><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="pri" icon="external" busy={busy} disabled={!ready} onClick={send} data-role="img-send-ok">Gửi và in phiếu hẹn</Button></>}>
      <p><b>{cand.patient_name}</b> <span className="muted">{cand.patient_code} · lượt khám {cand.visit_code}</span></p>
      <div className="form-grid">
        <Field label="Đối tác chẩn đoán hình ảnh">
          <select value={v.partner_id} onChange={set('partner_id')} data-role="img-partner"><option value="">Chọn đối tác…</option>{(partners.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </Field>
        <Field label="Loại chụp"><select value={v.modality} onChange={set('modality')}>{Object.entries(MODALITIES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
        <Field label="Vùng chụp"><input value={v.body_part} onChange={set('body_part')} placeholder="Ví dụ: Sọ não" /></Field>
        <Field label="Mức ưu tiên"><select value={v.priority} onChange={set('priority')}>{Object.entries(PRIORITIES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
        <Field label="Giá đối tác (đ)"><input type="number" min="0" value={v.partner_cost} onChange={set('partner_cost')} /></Field>
        <Field label="Giá bán cho bệnh nhân (đ)"><input type="number" min="0" value={v.price} onChange={set('price')} /></Field>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={v.contrast} onChange={set('contrast')} /> Có tiêm cản quang</label>
      </div>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr', marginTop: 8 }}>
        <Field label="Lưu ý an toàn (dị ứng cản quang, thai kỳ... chỉ ghi ý chính)"><input value={v.safety_note} onChange={set('safety_note')} maxLength={300} /></Field>
        <Field label="Thông tin lâm sàng ngắn"><input value={v.clinical_info} onChange={set('clinical_info')} maxLength={500} /></Field>
        <Field label="Ghi chú kỹ thuật"><input value={v.note} onChange={set('note')} maxLength={500} /></Field>
      </div>
      <div className={s.alert}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={v.consent} onChange={set('consent')} style={{ width: 22, height: 22, flex: '0 0 auto' }} data-role="img-consent" />
          <span><b>Bệnh nhân đồng ý (bắt buộc).</b> {cfg.data?.consent_text}</span>
        </label>
      </div>
    </Modal>
  );
}

function Detail({ id, onBack }) {
  const st = useApi(`${A}/orders/${id}`);
  return (
    <>
      <div className="toolbar"><Button variant="ghost" icon="arrow-left" onClick={onBack}>Danh sách</Button></div>
      <Async state={st}>{(o) => <Body o={o} reload={st.reload} onBack={onBack} />}</Async>
    </>
  );
}

function Body({ o, reload, onBack }) {
  const [view, setView] = useState(false);
  const open = ['sent', 'scheduled', 'in_progress'].includes(o.status);
  const [accept, accepting] = useAction(async () => {
    // Lần đầu gọi im lặng: ảnh lệch bệnh nhân (409 need_confirm) thì hỏi xác nhận thay vì hiện thông báo lỗi.
    // Máy chủ đòi xác nhận từng bước: lệch hồ sơ (need_confirm), PDF của đối tác chưa xác thực chữ ký (need_confirm_pdf).
    const body = {};
    for (let i = 0; i < 3; i++) {
      try { return await api(`${A}/orders/${o.id}/accept`, 'POST', body, { quiet: true }); } catch (e) {
        if (e.data?.need_confirm && !body.confirm_mismatch) {
          if (!(await confirmBox(`${e.message}\n\nXác nhận đã kiểm tra và vẫn nhận kết quả?`, { danger: true, okText: 'Xác nhận và nhận' }))) return undefined;
          body.confirm_mismatch = true; continue;
        }
        if (e.data?.need_confirm_pdf && !body.confirm_pdf_signer) {
          if (!(await confirmBox(`${PDF_NOTICE}\n\nBạn đã mở tệp PDF và kiểm tên, số chứng chỉ hành nghề của người ký (${o.radiologist_name || '?'} · CCHN ${o.radiologist_license || '?'}) chưa?`, { okText: 'Đã kiểm tra, nhận kết quả' }))) return undefined;
          body.confirm_pdf_signer = true; continue;
        }
        if (e.message) toast(e.message, true);
        throw e;
      }
    }
    return undefined;
  }, { ok: 'Đã nhận kết quả: chỉ định hoàn thành và ảnh được liên kết vào bệnh án', after: reload });
  const [cancelRun, cancelling] = useAction((reason) => api(`${A}/orders/${o.id}/cancel`, 'POST', { reason }), { ok: 'Đã hủy ca', after: reload });
  const cancel = async () => { const r = await promptBox('Lý do hủy ca gửi đối tác', { required: true }); if (r) cancelRun(r); };
  const [returnRun, returning] = useAction((reason) => api(`${A}/orders/${o.id}/return`, 'POST', { reason }), { ok: 'Đã trả ca về đối tác để sửa', after: reload });
  const giveBack = async () => {
    const r = await promptBox('Lý do trả về đối tác sửa (tối thiểu 5 ký tự). Báo cáo đã ký sẽ thành nháp, chữ ký bị gỡ; ca được ghi nhật ký.', { required: true });
    if (r && r.trim().length >= 5) returnRun(r.trim()); else if (r) toast('Lý do tối thiểu 5 ký tự', true);
  };
  return (
    <>
      <Card title={`Ca ${o.code}`} icon="scan" actions={<><Tag tone={STATUS[o.status][0]}>{STATUS[o.status][1]}</Tag><Button icon="printer" onClick={() => printSlip(o.id)}>In phiếu hẹn</Button></>}>
        {o.mismatch && <div className={`${s.alert} ${s.bad}`} role="alert"><Icon name="alert-triangle" size={16} /> Có tệp ảnh lệch họ tên/ngày sinh so với hồ sơ bệnh nhân{o.mismatch_ack ? ' (đã được xác nhận khi nhận kết quả)' : '. Phải kiểm tra và xác nhận trước khi nhận kết quả'}.</div>}
        {o.critical && <div className={`${s.alert} ${s.bad}`} role="alert">Đối tác đánh dấu kết quả NGUY KỊCH.</div>}
        {o.cancel_reason && <div className={s.alert}>Đã hủy: {o.cancel_reason}</div>}
        {o.return_reason && open && <div className={s.alert} role="status" data-role="img-returned-note">Đã trả về đối tác sửa ({stamp(o.returned_at)}): {o.return_reason}</div>}
        <dl className={s.kv}>
          <dt>Bệnh nhân</dt><dd><b>{o.patient_name}</b> <span className="muted">{o.patient_code}</span></dd>
          <dt>Dịch vụ</dt><dd>{o.service_name} · lượt khám {o.visit_code}</dd>
          <dt>Đối tác</dt><dd>{o.partner_name}</dd>
          <dt>Loại chụp</dt><dd>{MODALITIES[o.modality]}{o.body_part ? ` · ${o.body_part}` : ''}{o.contrast ? ' · có cản quang' : ''} · ưu tiên: {PRIORITIES[o.priority]}</dd>
          <dt>Bác sĩ chỉ định</dt><dd>{o.ordering_doctor_name || '—'}</dd>
          <dt>Đồng ý của bệnh nhân</dt><dd>{stamp(o.consent_at)}</dd>
          <dt>Hẹn / chụp / nộp</dt><dd>{stamp(o.scheduled_at) || '—'} / {stamp(o.performed_at) || '—'} / {stamp(o.submitted_at) || '—'}</dd>
          <dt>Giá đối tác / giá bán</dt><dd>{money(o.partner_cost)} / {money(o.price)}</dd>
          {o.can_view && <><dt>Lưu ý an toàn</dt><dd>{o.safety_note || '—'}</dd><dt>Thông tin lâm sàng</dt><dd>{o.clinical_info || '—'}</dd></>}
        </dl>
      </Card>
      {!o.can_view ? <Card><p className="muted">Bạn không có quyền xem ảnh và báo cáo của ca này (chỉ bác sĩ chỉ định, bác sĩ của lượt khám, bác sĩ có phạm vi bệnh án hoặc KTV cùng chi nhánh).</p></Card> : (
        <>
          {(o.status === 'submitted' || o.status === 'completed') && (
            <Card title="Báo cáo của đối tác" icon="file-medical">
              <dl className={s.kv}>
                <dt>Mô tả</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{o.description}</dd>
                <dt>Kết luận</dt><dd style={{ whiteSpace: 'pre-wrap' }}><b>{o.conclusion}</b></dd>
                <dt>Bác sĩ đọc phim</dt><dd>{o.radiologist_name} · CCHN {o.radiologist_license}</dd>
                <dt>Nguồn kết quả</dt><dd data-role="img-source">{SOURCE_LABEL[o.report_source] || ''}</dd>
                {o.report_source === 'pdf' && <><dt>Lưu ý</dt><dd data-role="img-pdf-warning" className={`${s.alert} ${s.bad}`} role="note"><Icon name="alert-triangle" size={14} /> {PDF_NOTICE}</dd></>}
                {o.signed && <><dt>Người ký</dt><dd data-role="img-signer">{o.read_by_name} · CCHN {o.radiologist_license} · lúc {stamp(o.read_at)}</dd><dt>Mã băm (SHA-256)</dt><dd style={{ wordBreak: 'break-all' }}><code>{o.sign_hash}</code></dd></>}
                {o.critical && o.critical_note && <><dt>Đã báo nguy kịch</dt><dd>{o.critical_note}</dd></>}
              </dl>
            </Card>
          )}
          <Card title="Ảnh và tệp" icon="camera">
            {o.files.length ? (
              <div className="table-wrap"><table className={s.files}><thead><tr><th>Tệp</th><th>Loại</th><th>Dung lượng</th><th>Đối chiếu bệnh nhân</th></tr></thead><tbody>
                {o.files.map((f) => <tr key={f.id}><td>{f.name}</td><td>{f.kind === 'dicom' ? 'DICOM' : f.kind === 'image' ? 'Ảnh' : 'PDF'}</td><td>{fmtSize(f.size)}</td>
                  <td>{f.kind === 'dicom' ? <Tag tone={f.patient_match === 'ok' ? 'ok' : f.patient_match === 'mismatch' ? 'bad' : 'warn'}>{MATCH[f.patient_match]}</Tag> : ''}</td></tr>)}
              </tbody></table></div>
            ) : <p className="muted">Đối tác chưa tải ảnh lên.</p>}
            {o.files.length > 0 && <div className="toolbar" style={{ marginTop: 10 }}><Button icon="eye" onClick={() => setView(!view)} data-role="img-view-btn">{view ? 'Ẩn ảnh' : 'Xem ảnh'}</Button></div>}
            {view && <ViewerPanel url={`${A}/orders/${o.id}/series`} height={480} />}
          </Card>
        </>
      )}
      <div className={s.sticky}>
        {o.can_accept && <Button variant="pri" icon="check" busy={accepting} onClick={accept} data-role="img-accept">Nhận kết quả</Button>}
        {o.can_return && <Button icon="arrow-left" busy={returning} onClick={giveBack} data-role="img-return">Trả về đối tác sửa</Button>}
        {open && <Button variant="danger" icon="x" busy={cancelling} onClick={cancel}>Hủy ca</Button>}
        <Button variant="ghost" onClick={onBack}>Đóng</Button>
      </div>
    </>
  );
}

function Reconcile() {
  const [f, setF] = useState({ partner_id: '', from: `${today().slice(0, 8)}01`, to: today() });
  const partners = useApi(`${A}/partners`);
  const st = useApi(f.partner_id ? `${A}/reconcile${qs(f)}` : null);
  return (
    <>
      <div className="toolbar">
        <select value={f.partner_id} onChange={(e) => setF({ ...f, partner_id: e.target.value })} aria-label="Đối tác"><option value="">Chọn đối tác…</option>{(partners.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="Từ ngày" />
        <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="Đến ngày" />
      </div>
      {!f.partner_id ? <Card><Empty text="Chọn đối tác và khoảng ngày để đối soát" icon="chart" /></Card> : (
        <Async state={st}>
          {(d) => (
            <>
              <Stats>
                <Stat label="Ca đối tác đã nộp" value={d.cases} icon="scan" />
                <Stat label="Đã nhận kết quả" value={d.accepted} icon="check" />
                <Stat label="Chưa nhận" value={d.not_accepted} icon="clock" />
                <Stat label="Tệp lệch bệnh nhân" value={d.mismatches} icon="alert-triangle" />
                <Stat label="Phải trả đối tác (đã nhận)" value={money(d.total_cost_accepted)} icon="wallet" />
                <Stat label="Tổng giá đối tác" value={money(d.total_cost)} icon="wallet" />
              </Stats>
              <Card title="Chi tiết">
                <Table rows={d.rows} rowKey={(r) => r.code} empty={<Empty text="Không có ca trong khoảng này" icon="scan" />} columns={[
                  { key: 'code', label: 'Mã ca' }, { key: 'patient_code', label: 'Mã BN' },
                  { key: 'submitted_at', label: 'Nộp lúc', render: (r) => stamp(r.submitted_at) },
                  { key: 'modality', label: 'Loại', render: (r) => MODALITIES[r.modality] },
                  { key: 'status', label: 'Trạng thái', render: (r) => <Tag tone={STATUS[r.status][0]}>{STATUS[r.status][1]}</Tag> },
                  { key: 'partner_cost', label: 'Giá đối tác', num: true, render: (r) => money(r.partner_cost) },
                  { key: 'price', label: 'Giá bán', num: true, render: (r) => money(r.price) },
                ]} />
              </Card>
            </>
          )}
        </Async>
      )}
    </>
  );
}
