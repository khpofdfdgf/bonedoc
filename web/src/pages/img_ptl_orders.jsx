// Cổng đối tác CĐHA: danh sách ca chụp của đối tác, tải ảnh (DICOM/JPG/PNG/PDF) theo phần, báo cáo đọc phim, nộp kết quả.
// Dùng được ở điện thoại 390 px và máy tính. Chỉ tài khoản đối tác loại imaging.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { qs } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, Icon, Tag, confirmBox } from '../ui/index.js';
import { MATCH, MODALITIES, PRIORITIES, STATUS, fmtSize, stamp } from './imaging/common.js';
import Uploader from './imaging/Uploader.jsx';
import ViewerPanel from './imaging/ViewerPanel.jsx';
import s from './imaging/imaging.module.css';

const P = '/api/imaging/ptl';

export default function ImgPtlOrders({ params }) {
  const [openId, setOpenId] = useState(params?.id ? Number(params.id) : null);
  return <div data-page="img_ptl_orders">{openId ? <Detail id={openId} onBack={() => setOpenId(null)} /> : <List onOpen={setOpenId} />}</div>;
}

function List({ onOpen }) {
  const [f, setF] = useState({ status: '', q: '' });
  const [code, setCode] = useState('');
  const st = useApi(`${P}/orders${qs(f)}`);
  const lookup = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    try { onOpen((await api(`${P}/lookup?code=${encodeURIComponent(code.trim())}`)).id); } catch { /* đã báo lỗi */ }
  };
  return (
    <>
      <Card title="Tìm ca theo mã trên phiếu hẹn" icon="scan">
        <form className="toolbar" onSubmit={lookup}>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="CD-XXXXXXXX" aria-label="Mã ca" style={{ minHeight: 44 }} data-role="img-lookup" />
          <Button variant="pri" type="submit" icon="search">Mở ca</Button>
        </form>
      </Card>
      <div className="toolbar">
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Trạng thái" style={{ minHeight: 44 }}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}
        </select>
        <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Tên bệnh nhân hoặc mã ca" aria-label="Tìm" style={{ minHeight: 44, flex: 1 }} />
        <Button icon="refresh" onClick={st.reload} title="Tải lại" iconOnly />
      </div>
      <Async state={st}>
        {(rows) => (rows.length ? (
          <div className={s.cases} data-role="img-cases">
            {rows.map((o) => (
              <button type="button" key={o.id} className={s.case} onClick={() => onOpen(o.id)} data-code={o.code}>
                <header>
                  <b>{o.code}</b><Tag tone={STATUS[o.status][0]}>{STATUS[o.status][1]}</Tag>
                  {o.priority !== 'routine' && <Tag tone="bad">{PRIORITIES[o.priority]}</Tag>}
                  {o.mismatch && <Tag tone="bad">Lệch hồ sơ</Tag>}
                </header>
                <span><b>{o.patient.full_name}</b> · {o.patient.dob || ''} · {MODALITIES[o.modality]}{o.body_part ? ` · ${o.body_part}` : ''}{o.contrast ? ' · có cản quang' : ''}</span>
                <span className="muted">Gửi {stamp(o.created_at)}{o.scheduled_at ? ` · hẹn ${stamp(o.scheduled_at)}` : ''} · {o.file_count} tệp</span>
              </button>
            ))}
          </div>
        ) : <Card><Empty text="Chưa có ca chụp nào được gửi tới đơn vị của bạn" icon="scan" /></Card>)}
      </Async>
    </>
  );
}

function Detail({ id, onBack }) {
  const st = useApi(`${P}/orders/${id}`);
  return (
    <>
      <div className="toolbar"><Button variant="ghost" icon="arrow-left" onClick={onBack}>Danh sách ca</Button></div>
      <Async state={st}>{(o) => <Body key={o.id} o={o} reload={st.reload} />}</Async>
    </>
  );
}

function Body({ o, reload }) {
  const edit = o.editable;
  const [rep, setRep] = useState({ description: o.description || '', conclusion: o.conclusion || '', radiologist_name: o.radiologist_name || '', radiologist_license: o.radiologist_license || '', critical: o.critical });
  const [when, setWhen] = useState(o.scheduled_at || '');
  const [view, setView] = useState(false);
  const [viewKey, setViewKey] = useState(0);
  const set = (k) => (e) => setRep({ ...rep, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const [saveRep, saving] = useAction(() => api(`${P}/orders/${o.id}/report`, 'POST', rep), { ok: 'Đã lưu báo cáo', after: reload });
  const [schedule, sch] = useAction(() => api(`${P}/orders/${o.id}/status`, 'POST', { status: 'scheduled', scheduled_at: when }), { ok: 'Đã hẹn giờ', after: reload });
  const [begin, beg] = useAction(() => api(`${P}/orders/${o.id}/status`, 'POST', { status: 'in_progress' }), { ok: 'Đã chuyển sang đang chụp', after: reload });
  const [delRun] = useAction((f) => api(`${P}/files/${f.id}/delete`, 'POST', {}), { ok: 'Đã xóa tệp', after: () => { reload(); setViewKey((k) => k + 1); } });
  const del = async (f) => { if (await confirmBox(`Xóa tệp ${f.name}?`, { danger: true, okText: 'Xóa' })) delRun(f); };
  const [submitRun, submitting] = useAction(async () => {
    await api(`${P}/orders/${o.id}/report`, 'POST', rep);
    return api(`${P}/orders/${o.id}/submit`, 'POST', {});
  }, { ok: 'Đã nộp kết quả', after: reload });
  const submit = async () => { if (await confirmBox('Nộp kết quả cho phòng khám? Sau khi nộp không sửa được báo cáo và tệp.', { okText: 'Nộp kết quả' })) submitRun(); };
  const afterUpload = () => { reload(); setViewKey((k) => k + 1); };
  const files = o.files.filter((f) => f.status === 'ready' || f.status === 'uploading');

  return (
    <>
      <Card title={`Ca ${o.code}`} icon="scan" actions={<Tag tone={STATUS[o.status][0]}>{STATUS[o.status][1]}</Tag>}>
        {o.cancel_reason && <div className={`${s.alert} ${s.bad}`}>Phòng khám đã hủy ca: {o.cancel_reason}</div>}
        {o.safety_note && <div className={s.alert} role="alert"><Icon name="alert-triangle" size={16} /> Lưu ý an toàn: {o.safety_note}</div>}
        {o.mismatch && <div className={`${s.alert} ${s.bad}`} role="alert">Có tệp DICOM có họ tên hoặc ngày sinh không khớp bệnh nhân của ca này. Hãy kiểm tra và xóa tệp nhầm nếu cần; phòng khám cũng được báo.</div>}
        <dl className={s.kv}>
          <dt>Bệnh nhân</dt><dd><b>{o.patient.full_name}</b></dd>
          <dt>Ngày sinh / giới</dt><dd>{o.patient.dob || '—'} · {o.patient.gender === 'male' ? 'Nam' : o.patient.gender === 'female' ? 'Nữ' : o.patient.gender || '—'}</dd>
          {o.patient.phone && <><dt>Điện thoại</dt><dd>{o.patient.phone}</dd></>}
          <dt>Loại chụp</dt><dd>{MODALITIES[o.modality]}{o.body_part ? ` · ${o.body_part}` : ''}{o.contrast ? ' · CÓ cản quang' : ' · không cản quang'}</dd>
          <dt>Ưu tiên</dt><dd>{PRIORITIES[o.priority]}</dd>
          <dt>Thông tin lâm sàng</dt><dd>{o.clinical_info || '—'}</dd>
          <dt>Ghi chú kỹ thuật</dt><dd>{o.note || '—'}</dd>
          <dt>Nơi gửi</dt><dd>{o.branch_name}</dd>
          <dt>Hẹn / chụp lúc</dt><dd>{stamp(o.scheduled_at) || '—'} / {stamp(o.performed_at) || '—'}</dd>
        </dl>
        {edit && (
          <div className="toolbar" style={{ marginTop: 10 }}>
            <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Giờ hẹn" style={{ minHeight: 44 }} />
            <Button icon="clock" busy={sch} disabled={!when} onClick={schedule}>Hẹn giờ</Button>
            {o.status !== 'in_progress' && <Button icon="camera" busy={beg} onClick={begin}>Bắt đầu chụp</Button>}
          </div>
        )}
      </Card>

      <Card title="Ảnh và tệp kết quả" icon="upload">
        {edit ? <Uploader orderId={o.id} onChange={afterUpload} /> : <p className="muted">Ca đã {o.status === 'cancelled' ? 'hủy' : 'nộp kết quả'}, không tải thêm tệp.</p>}
        {files.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className={s.files} data-role="img-files-table">
              <thead><tr><th>Tệp</th><th>Loại</th><th>Dung lượng</th><th>Đối chiếu</th><th /></tr></thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.id}>
                    <td>{f.name}{f.instance_no ? <span className="muted"> #{f.instance_no}</span> : ''}</td>
                    <td>{f.kind === 'dicom' ? 'DICOM' : f.kind === 'image' ? 'Ảnh' : 'PDF'}</td>
                    <td>{fmtSize(f.size)}</td>
                    <td>{f.kind === 'dicom' ? <Tag tone={f.patient_match === 'ok' ? 'ok' : f.patient_match === 'mismatch' ? 'bad' : 'warn'}>{MATCH[f.patient_match]}</Tag> : ''}</td>
                    <td>{edit && <Button iconOnly icon="trash" title={`Xóa ${f.name}`} onClick={() => del(f)} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {files.length > 0 && (
          <div className="toolbar" style={{ marginTop: 10 }}>
            <Button icon="eye" onClick={() => setView(!view)} data-role="img-preview-btn">{view ? 'Ẩn ảnh' : 'Xem trước ảnh'}</Button>
          </div>
        )}
        {view && <ViewerPanel key={viewKey} url={`${P}/orders/${o.id}/series`} />}
      </Card>

      <Card title="Báo cáo đọc phim" icon="file-medical">
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <Field label="Mô tả hình ảnh"><textarea rows={6} readOnly={!edit} value={rep.description} onChange={set('description')} data-role="img-desc" /></Field>
          <Field label="Kết luận"><textarea rows={3} readOnly={!edit} value={rep.conclusion} onChange={set('conclusion')} data-role="img-concl" /></Field>
          <Field label="Bác sĩ đọc phim (họ tên)"><input readOnly={!edit} value={rep.radiologist_name} onChange={set('radiologist_name')} data-role="img-rname" style={{ minHeight: 44 }} /></Field>
          <Field label="Số chứng chỉ hành nghề"><input readOnly={!edit} value={rep.radiologist_license} onChange={set('radiologist_license')} data-role="img-rlic" style={{ minHeight: 44 }} /></Field>
          <label className="inline" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" disabled={!edit} checked={rep.critical} onChange={set('critical')} style={{ width: 22, height: 22 }} data-role="img-critical" />
            Kết quả nguy kịch (báo ngay cho bác sĩ chỉ định)
          </label>
        </div>
        {edit && (
          <div className={s.sticky}>
            <Button icon="save" busy={saving} onClick={saveRep}>Lưu nháp báo cáo</Button>
            <Button variant="pri" icon="check" busy={submitting} onClick={submit} data-role="img-submit">Nộp kết quả</Button>
          </div>
        )}
        {o.submitted_at && <p className="muted">Đã nộp lúc {stamp(o.submitted_at)}.</p>}
      </Card>
    </>
  );
}
