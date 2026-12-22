// Cổng đối tác CĐHA: danh sách ca chụp của đối tác, tải ảnh (DICOM/JPG/PNG/PDF) theo phần, báo cáo đọc phim.
// Theo vị trí (Đợt 5): tiếp nhận/KTV (staff) nộp kết quả PDF của trung tâm; bác sĩ đọc phim (doctor) viết theo mẫu, lưu nháp, KÝ và nộp.
// Vị trí do MÁY CHỦ kiểm tra (o.my_role); giao diện chỉ ẩn/hiện nút. Dùng được ở điện thoại 390 px và máy tính. Chỉ tài khoản đối tác loại imaging.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { qs } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, Icon, Tag, confirmBox, toast } from '../ui/index.js';
import { MATCH, MODALITIES, PRIORITIES, REPORT_STATE, STATUS, fmtSize, stamp } from './imaging/common.js';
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
                  {REPORT_STATE[o.report_state] && <Tag tone={REPORT_STATE[o.report_state][0]}>{REPORT_STATE[o.report_state][1]}</Tag>}
                </header>
                <span><b>{o.patient.full_name}</b> · {o.patient.dob || ''} · {MODALITIES[o.modality]}{o.body_part ? ` · ${o.body_part}` : ''}{o.contrast ? ' · có cản quang' : ''}</span>
                <span className="muted">Gửi {stamp(o.created_at)}{o.scheduled_at ? ` · hẹn ${stamp(o.scheduled_at)}` : ''} · {o.file_count} tệp{o.ready_images ? ` (${o.ready_images} ảnh)` : ''}{o.read_by_name ? ` · ký: ${o.read_by_name}` : ''}</span>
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
  const { user } = useSession();
  const edit = o.editable, doctor = o.my_role === 'doctor', r0 = o.report || {};
  const [rep, setRep] = useState({ description: o.description || '', conclusion: o.conclusion || '', radiologist_name: o.radiologist_name || '', radiologist_license: o.radiologist_license || '', critical: o.critical, critical_note: r0.critical_note || '', template_key: r0.template_key || '' });
  const [when, setWhen] = useState(o.scheduled_at || '');
  const [view, setView] = useState(false);
  const [viewKey, setViewKey] = useState(0);
  const tpl = useApi(doctor && edit ? `${P}/templates?modality=${o.modality}` : null);
  const set = (k) => (e) => setRep({ ...rep, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const pick = async (e) => {
    const t = (tpl.data || []).find((x) => x.key === e.target.value);
    if (!t) return setRep({ ...rep, template_key: '' });
    if ((rep.description.trim() || rep.conclusion.trim()) && !(await confirmBox('Thay nội dung đang viết bằng mẫu này?', { okText: 'Dùng mẫu' }))) return;
    setRep({ ...rep, template_key: t.key, description: t.description, conclusion: t.conclusion });
  };
  // Bác sĩ khác đang giữ nháp (409 draft_by_other): hỏi rồi tiếp quản (có nhật ký), không tự đè
  const withTakeOver = async (call) => {
    try { return await call({}); } catch (e) {
      if (!e.data?.draft_by_other) { if (e.message) toast(e.message, true); throw e; }
      if (!(await confirmBox(`${e.message}\n\nTiếp quản bản nháp này?`, { danger: true, okText: 'Tiếp quản' }))) return undefined;
      return call({ take_over: true });
    }
  };
  const draftBody = (extra) => ({ description: rep.description, conclusion: rep.conclusion, critical: rep.critical, critical_note: rep.critical_note, template_key: rep.template_key || undefined, ...extra });
  const [saveRep, saving] = useAction(() => (doctor
    ? withTakeOver((x) => api(`${P}/orders/${o.id}/report`, 'POST', draftBody(x), { quiet: true }))
    : api(`${P}/orders/${o.id}/report`, 'POST', rep)), { ok: 'Đã lưu báo cáo', after: reload });
  const [schedule, sch] = useAction(() => api(`${P}/orders/${o.id}/status`, 'POST', { status: 'scheduled', scheduled_at: when }), { ok: 'Đã hẹn giờ', after: reload });
  const [begin, beg] = useAction(() => api(`${P}/orders/${o.id}/status`, 'POST', { status: 'in_progress' }), { ok: 'Đã chuyển sang đang chụp', after: reload });
  const [delRun] = useAction((f) => api(`${P}/files/${f.id}/delete`, 'POST', {}), { ok: 'Đã xóa tệp', after: () => { reload(); setViewKey((k) => k + 1); } });
  const del = async (f) => { if (await confirmBox(`Xóa tệp ${f.name}?`, { danger: true, okText: 'Xóa' })) delRun(f); };
  // Tiếp nhận/KTV: nộp kết quả đã ký từ hệ thống của trung tâm (cần PDF)
  const [submitRun, submitting] = useAction(async () => {
    await api(`${P}/orders/${o.id}/report`, 'POST', rep);
    return api(`${P}/orders/${o.id}/submit`, 'POST', {});
  }, { ok: 'Đã nộp kết quả', after: reload });
  const submit = async () => { if (await confirmBox('Nộp kết quả (PDF của trung tâm) cho phòng khám? Sau khi nộp không sửa được báo cáo và tệp.', { okText: 'Nộp kết quả' })) submitRun(); };
  // Bác sĩ đọc phim: KÝ và nộp (họ tên + CCHN lấy từ tài khoản ở máy chủ)
  const [signRun, signing] = useAction(() => withTakeOver((x) => api(`${P}/orders/${o.id}/sign`, 'POST', draftBody(x), { quiet: true })), { ok: 'Đã ký và nộp báo cáo', after: reload });
  const sign = async () => {
    if (await confirmBox(`Ký và nộp báo cáo bằng tài khoản ${user.full_name} (CCHN ${user.practice_license_no || '—'})? Sau khi ký không sửa được; phòng khám có thể trả về để sửa. Đây là chữ ký mô phỏng, chưa phải chữ ký số có giá trị pháp lý.`, { okText: 'Ký và nộp' })) signRun();
  };
  const afterUpload = () => { reload(); setViewKey((k) => k + 1); };
  const files = o.files.filter((f) => f.status === 'ready' || f.status === 'uploading');
  const rs = REPORT_STATE[o.report_state];

  return (
    <>
      <Card title={`Ca ${o.code}`} icon="scan" actions={<><Tag tone={STATUS[o.status][0]}>{STATUS[o.status][1]}</Tag>{rs && <Tag tone={rs[0]}>{rs[1]}</Tag>}</>}>
        {o.cancel_reason && <div className={`${s.alert} ${s.bad}`}>Phòng khám đã hủy ca: {o.cancel_reason}</div>}
        {o.return_reason && edit && <div className={`${s.alert} ${s.bad}`} role="alert" data-role="img-returned">Phòng khám trả ca về để sửa ({stamp(o.returned_at)}): {o.return_reason}</div>}
        {o.locked_by_doctor && <div className={`${s.alert} ${s.bad}`} role="alert" data-role="img-locked">{o.locked_message}</div>}
        {o.safety_note && <div className={s.alert} role="alert"><Icon name="alert-triangle" size={16} /> Lưu ý an toàn: {o.safety_note}</div>}
        {o.mismatch && <div className={`${s.alert} ${s.bad}`} role="alert">Có tệp DICOM có họ tên hoặc ngày sinh không khớp bệnh nhân của ca này. Hãy kiểm tra và xóa tệp nhầm nếu cần; phòng khám cũng được báo.</div>}
        <dl className={s.kv}>
          <dt>Bệnh nhân</dt><dd><b>{o.patient.full_name}</b></dd>
          <dt>Ngày sinh / giới</dt><dd>{o.patient.dob || '—'} · {o.patient.gender === 'male' ? 'Nam' : o.patient.gender === 'female' ? 'Nữ' : o.patient.gender || '—'}</dd>
          <dt>Mã ca</dt><dd>{o.code}</dd>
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

      {doctor ? (
        <Card title="Báo cáo đọc phim (bác sĩ đọc phim ký)" icon="file-medical" data-role="img-doctor-card">
          {r0.draft_by_other && edit && <div className={s.alert} role="alert">Bản nháp đang do {r0.draft_by_name || 'bác sĩ khác'} giữ. Lưu hoặc ký sẽ hỏi tiếp quản.</div>}
          <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
            {edit && (
              <Field label="Mẫu báo cáo">
                <select value={rep.template_key} onChange={pick} aria-label="Mẫu báo cáo" data-role="img-template" style={{ minHeight: 44 }}>
                  <option value="">Không dùng mẫu</option>
                  {(tpl.data || []).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
              </Field>
            )}
            <Field label="Mô tả hình ảnh"><textarea rows={6} readOnly={!edit} value={rep.description} onChange={set('description')} data-role="img-desc" /></Field>
            <Field label="Kết luận"><textarea rows={3} readOnly={!edit} value={rep.conclusion} onChange={set('conclusion')} data-role="img-concl" /></Field>
            <label className="inline" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" disabled={!edit} checked={rep.critical} onChange={set('critical')} style={{ width: 22, height: 22 }} data-role="img-critical" />
              Kết quả nguy kịch (báo ngay cho bác sĩ chỉ định)
            </label>
            {rep.critical && <Field label="Đã báo cho ai, lúc nào (bắt buộc)"><input readOnly={!edit} value={rep.critical_note} onChange={set('critical_note')} maxLength={500} placeholder="Ví dụ: Đã báo BS Nam qua điện thoại lúc 10:05" data-role="img-cnote" style={{ minHeight: 44 }} /></Field>}
            <Field label="Người ký (lấy từ tài khoản)"><input readOnly value={o.report?.radiologist_name || user.full_name || ''} data-role="img-rname" style={{ minHeight: 44 }} /></Field>
            <Field label="Số chứng chỉ hành nghề (lấy từ tài khoản)"><input readOnly value={o.report?.radiologist_license || user.practice_license_no || ''} data-role="img-rlic" style={{ minHeight: 44 }} /></Field>
          </div>
          {edit && !user.practice_license_no && <div className={`${s.alert} ${s.bad}`} role="alert">Tài khoản chưa có số chứng chỉ hành nghề nên chưa ký được. Hãy nhờ quản trị bổ sung.</div>}
          {edit && (
            <div className={s.sticky}>
              <Button icon="save" busy={saving} onClick={saveRep} data-role="img-draft">Lưu nháp</Button>
              <Button variant="pri" icon="check" busy={signing} onClick={sign} disabled={!user.practice_license_no} data-role="img-sign">Ký và nộp</Button>
            </div>
          )}
          {o.report?.sign_hash && <p className="muted" data-role="img-signed">Đã ký bởi {o.report.read_by_name} lúc {stamp(o.report.read_at)} · mã băm {o.report.sign_hash.slice(0, 16)}… (chữ ký mô phỏng)</p>}
          {o.submitted_at && <p className="muted">Đã nộp lúc {stamp(o.submitted_at)}.</p>}
        </Card>
      ) : (
        <Card title="Nộp kết quả từ hệ thống của trung tâm" icon="file-medical">
          <p className="muted">Tải PDF kết quả đã ký của trung tâm ở mục trên (loại PDF), rồi nhập họ tên, số CCHN bác sĩ đọc phim, mô tả và kết luận theo PDF. Báo cáo viết và ký trên hệ thống này do bác sĩ đọc phim làm.</p>
          <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
            <Field label="Mô tả hình ảnh"><textarea rows={6} readOnly={!edit} value={rep.description} onChange={set('description')} data-role="img-desc" /></Field>
            <Field label="Kết luận"><textarea rows={3} readOnly={!edit} value={rep.conclusion} onChange={set('conclusion')} data-role="img-concl" /></Field>
            <Field label="Bác sĩ đọc phim (họ tên)"><input readOnly={!edit} value={rep.radiologist_name} onChange={set('radiologist_name')} data-role="img-rname" style={{ minHeight: 44 }} /></Field>
            <Field label="Số chứng chỉ hành nghề"><input readOnly={!edit} value={rep.radiologist_license} onChange={set('radiologist_license')} data-role="img-rlic" style={{ minHeight: 44 }} /></Field>
            <label className="inline" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" disabled={!edit} checked={rep.critical} onChange={set('critical')} style={{ width: 22, height: 22 }} data-role="img-critical" />
              Kết quả nguy kịch (báo ngay cho bác sĩ chỉ định)
            </label>
            {rep.critical && <Field label="Đã báo cho ai, lúc nào (bắt buộc)"><input readOnly={!edit} value={rep.critical_note} onChange={set('critical_note')} maxLength={500} data-role="img-cnote" style={{ minHeight: 44 }} /></Field>}
          </div>
          {edit && !o.has_report_pdf && <div className={s.alert} role="status">Chưa có tệp PDF kết quả sẵn sàng: chưa nộp được.</div>}
          {edit && (
            <div className={s.sticky}>
              <Button icon="save" busy={saving} onClick={saveRep}>Lưu nháp báo cáo</Button>
              <Button variant="pri" icon="check" busy={submitting} onClick={submit} disabled={!o.has_report_pdf || !!o.locked_by_doctor} data-role="img-submit">Nộp kết quả</Button>
            </div>
          )}
          {o.submitted_at && <p className="muted">Đã nộp lúc {stamp(o.submitted_at)}.</p>}
        </Card>
      )}
    </>
  );
}