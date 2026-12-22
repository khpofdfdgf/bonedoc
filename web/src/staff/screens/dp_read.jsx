// Đọc phim: một ca. Nhận diện người bệnh 2 yếu tố, thông tin lâm sàng + lưu ý an toàn, xem ảnh toàn màn hình, báo cáo theo mẫu,
// nguy kịch (bắt buộc ghi đã báo cho ai), lưu nháp (outbox.send có key: ghi đè an toàn, làm được khi mất mạng), ký và nộp / duyệt và ký (cần mạng).
// src=ptl: ca đối tác, hợp đồng WAVE5_BRIEF 6.1.  src=in: chỉ định nội bộ, /api/clinical/imaging/*.
// Họ tên + CCHN người ký lấy từ tài khoản, chỉ hiển thị.
import { useMemo, useState } from 'react';
import { api, useApi, go, toast, ApiError } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Check, Empty, ask } from '../ui.js';
import { send } from '../../lib/outbox.js';
import { Who, ReportForm, SignedView, FullViewer, ptlSeries, REMIND } from '../dp/parts.jsx';
import { checkReport, ptlDetail, internalDetail, internalSeries, pacsLinks, shortHash, priorityLabel } from '../dp/lib.js';
import '../dp/dp.css';

export const tab = 'dp_work';

const isNet = (e) => !(e instanceof ApiError);   // fetch thất bại (mất mạng) ném TypeError

export default function DpRead({ params, me }) {
  const src = params.src === 'in' ? 'in' : 'ptl', id = Number(params.id);
  const url = src === 'in' ? `/api/clinical/imaging/${id}/report` : `/api/imaging/ptl/orders/${id}`;
  const det = useApi(id ? url : null);
  const mod = det.data && src === 'ptl' ? det.data.modality : null;
  const tpl = useApi(src === 'ptl' && mod ? `/api/imaging/ptl/templates?modality=${encodeURIComponent(mod)}` : null);
  const ready = det.data !== undefined && (src === 'in' || !mod || tpl.data !== undefined || tpl.error);
  const x = useMemo(() => {
    if (!det.data) return null;
    return src === 'in' ? internalDetail(det.data, { id, year: params.y, gender: params.g }) : ptlDetail(det.data, tpl.data);
  }, [det.data, tpl.data, src, id, params.y, params.g]);
  return (
    <Screen title="Đọc phim" back="dp_work">
      <Load s={{ ...det, data: ready ? det.data : undefined }}>{() => (x ? <Reader key={`${src}:${id}`} x={x} src={src} me={me} /> : <Empty title="Không có dữ liệu" />)}</Load>
    </Screen>
  );
}

function Reader({ x, src, me }) {
  const [form, setForm] = useState(x.report);
  const [busy, setBusy] = useState('');
  const [saved, setSaved] = useState('');
  const [errors, setErrors] = useState({});
  const [ident, setIdent] = useState(false);
  const [full, setFull] = useState(false);
  const [done, setDone] = useState(null);
  const [takeOver, setTakeOver] = useState(false);
  const license = me.user.practice_license_no || '';
  const links = src === 'in' ? pacsLinks(x.studies) : [];
  const hasImages = src === 'ptl' || internalSeries(x.studies).length > 0;
  const change = (v) => { setForm(v); setSaved(''); setErrors({}); };

  const draftBody = () => (src === 'ptl'
    ? { description: form.description, conclusion: form.conclusion, critical: !!form.critical, critical_note: form.critical ? form.critical_note : '', template_key: form.template_key || undefined, ...(takeOver ? { take_over: true } : {}) }
    // nội bộ: máy chủ có trường nguy kịch riêng (đợt 5; khi duyệt thì báo bác sĩ chỉ định)
    : { template_key: form.template_key || undefined, description: form.description, conclusion: form.conclusion, critical: !!form.critical, critical_note: form.critical ? form.critical_note : '' });

  const saveDraft = async () => {
    const c = checkReport(form);
    setErrors(c.errors);
    if (!c.ok) { toast('Báo cáo chưa đủ để lưu nháp: xem các ô báo lỗi', true); return; }
    if (x.draftOther && !takeOver) {
      if (!(await ask('Ca này đang có nháp của bác sĩ khác. Tiếp quản sẽ ghi đè nháp đó (có nhật ký). Tiếp quản?', { title: 'Nháp của người khác', ok: 'Tiếp quản', cancel: 'Không' }))) return;
      setTakeOver(true);
    }
    setBusy('draft');
    try {
      const body = draftBody();
      if (x.draftOther) body.take_over = true;
      const r = await send({ method: 'POST', url: src === 'in' ? `/api/clinical/imaging/${x.id}/report` : `/api/imaging/ptl/orders/${x.id}/report`, body, label: 'Nháp báo cáo CĐHA', key: `dp:${src}:${x.id}` });
      setSaved(r.queued ? 'Đã lưu trên máy, sẽ gửi khi có mạng' : 'Đã lưu nháp');
      toast(r.queued ? 'Đã lưu trên máy, sẽ gửi khi có mạng' : 'Đã lưu nháp');
    } catch (e) { if (isNet(e)) toast('Chưa lưu được nháp: ' + (e.message || 'lỗi'), true); } finally { setBusy(''); }
  };

  const sign = async () => {
    const c = checkReport(form, { forSign: true, identityOk: ident, licenseNo: license });
    setErrors(c.errors);
    if (!c.ok) { toast(Object.values(c.errors)[0], true); return; }
    if (navigator.onLine === false) { toast('Cần có mạng để ký. Nháp vẫn lưu được trên máy.', true); return; }
    const verb = src === 'ptl' ? 'Ký và nộp' : 'Duyệt và ký';
    if (!(await ask(`${verb} báo cáo của ${x.head.name}? Sau khi ký, báo cáo không sửa được (chỉ phòng khám trả về để sửa).`, { title: verb, ok: verb, cancel: 'Xem lại' }))) return;
    setBusy('sign');
    try {
      let r;
      if (src === 'ptl') {
        r = await api(`/api/imaging/ptl/orders/${x.id}/sign`, 'POST', { description: form.description, conclusion: form.conclusion, critical: !!form.critical, critical_note: form.critical ? form.critical_note : '', ...(takeOver ? { take_over: true } : {}) });
      } else {
        await api(`/api/clinical/imaging/${x.id}/report`, 'POST', draftBody());
        r = await api(`/api/clinical/imaging/${x.id}/approve`, 'POST', {});
      }
      setDone({ hash: shortHash(r.sign_hash || r.hash || r.signature), signature: shortHash(r.signature) });
      toast('Đã ký');
    } catch (e) {
      if (isNet(e)) toast('Cần có mạng để ký. Kiểm tra kết nối rồi thử lại.', true);
    } finally { setBusy(''); }
  };

  if (done) {
    return (
      <div className="pa-stack" data-role="dp-done">
        <Who head={x.head} title={x.title} />
        <div className="dp-note dp-done-ok"><Badge tone="ok">Đã ký</Badge> Báo cáo đã {src === 'ptl' ? 'ký và nộp' : 'duyệt và ký'} bởi {me.user.full_name}.</div>
        <dl className="dp-sign"><dt>Mã băm</dt><dd data-role="dp-hash">{done.hash || '—'}</dd><dt>Chữ ký (mô phỏng)</dt><dd>{done.signature || '—'}</dd></dl>
        <Btn block onClick={() => go('dp_work')}>Về danh sách chờ đọc</Btn>
        <Btn kind="secondary" block onClick={() => go('dp_done')}>Xem trong Đã đọc</Btn>
      </div>
    );
  }

  return (
    <div className="pa-stack" data-role="dp-read">
      <Who head={x.head} title={x.title}>
        {x.priority !== 'routine' ? <div className="dp-tags" style={{ marginTop: 6 }}><Badge tone={x.priority === 'stat' ? 'bad' : 'warn'}>{priorityLabel(x.priority)}</Badge></div> : null}
      </Who>
      {x.returned ? <div className="dp-note dp-return" role="alert" data-role="dp-returned">Phòng khám trả ca về để sửa{x.returnedAt ? ` (${x.returnedAt})` : ''}: {x.returned}</div> : null}
      {x.safety ? <div className="dp-note dp-safe" role="alert" data-role="dp-safety"><b>Lưu ý an toàn: </b>{x.safety}</div> : null}
      {x.clinical || x.note ? (
        <Section title="Thông tin lâm sàng">
          {x.clinical ? <div className="dp-note" data-role="dp-clinical">{x.clinical}</div> : null}
          {x.note ? <div className="dp-note" style={{ marginTop: 6 }}>{x.note}</div> : null}
        </Section>
      ) : null}
      <Btn block icon="eye" disabled={!hasImages} onClick={() => setFull(true)} data-role="dp-open-viewer">Xem ảnh toàn màn hình</Btn>
      {!hasImages ? <p className="pa-muted">Ca này chưa có ảnh đính kèm để xem trên điện thoại.</p> : null}
      {links.map((l) => <a key={l.url} className="pa-btn k-secondary" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
      <p className="dp-remind">{REMIND}</p>

      {x.signed ? <SignedView x={x} hashText={shortHash(x.signHash || x.signature)} /> : (
        <>
          <Section title="Báo cáo">
            <ReportForm value={form} onChange={change} templates={x.templates} errors={errors} disabled={!x.canSign || !!busy}
              confirmReplace={() => ask('Thay nội dung đang viết bằng mẫu này?', { title: 'Dùng mẫu', ok: 'Thay', cancel: 'Giữ nguyên' })} />
          </Section>
          {x.canSign ? (
            <>
              <dl className="dp-sign" data-role="dp-signer">
                <dt>Người ký (lấy từ tài khoản)</dt><dd>{me.user.full_name}</dd>
                <dt>Số chứng chỉ hành nghề</dt><dd>{license || 'Chưa có: liên hệ quản trị viên'}</dd>
              </dl>
              <Check checked={ident} onChange={(v) => { setIdent(v); setErrors({}); }}>
                <span data-role="dp-ident">Tôi đã đối chiếu họ tên, năm sinh và mã ở đầu màn hình với phiếu chỉ định / người bệnh.</span>
              </Check>
              {errors.identity || errors.license ? <p className="pa-err" role="alert">{errors.identity || errors.license}</p> : null}
              <div className="dp-sticky">
                {saved ? <p className="pa-muted" data-role="dp-saved">{saved}</p> : null}
                <Btn kind="secondary" block busy={busy === 'draft'} disabled={!!busy} icon="save" onClick={saveDraft} data-role="dp-save">Lưu nháp</Btn>
                <Btn block busy={busy === 'sign'} disabled={!!busy} icon="signature" onClick={sign} data-role="dp-sign">{src === 'ptl' ? 'Ký và nộp' : 'Duyệt và ký'}</Btn>
                <p className="dp-remind">Ký cần có mạng. Chữ ký mô phỏng, chưa phải chữ ký số có giá trị pháp lý.</p>
              </div>
            </>
          ) : <p className="pa-muted" data-role="dp-nosign">Tài khoản hoặc trạng thái ca không cho ký báo cáo ở đây.</p>}
        </>
      )}
      {full ? <FullViewer title={`${x.head.name} · ${x.title}`} onClose={() => setFull(false)} getSeries={() => (src === 'ptl' ? ptlSeries(x.id) : Promise.resolve(internalSeries(x.studies)))} /> : null}
    </div>
  );
}
