// Chi tiết một ca chụp (đối tác CĐHA): nhận diện 2 yếu tố + lưu ý an toàn, hẹn giờ, bắt đầu chụp (hỏi xác nhận đúng người), tải ảnh/PDF,
// danh sách tệp (xóa có hỏi lại), xem ảnh toàn màn hình, trạng thái báo cáo. KHÔNG viết/ký báo cáo ở app này (app Đọc phim hoặc bản máy tính).
// API: GET /api/imaging/ptl/orders/:id, POST .../status, POST /api/imaging/ptl/files/:id/delete.
import { useState } from 'react';
import { api, useApi, useAction, useInterval, dmy, toast } from '../lib.js';
import { Badge, Btn, Field, Input, Item, Load, Screen, Section, Sheet, ask } from '../ui.js';
import { OPEN, defaultSlot, kindLabel, readyImages, reportText, sizeText, slotOk, slotText } from '../cd/lib.js';
import { PriorityBadge, Safety, StatusBadge, Who, typeText } from '../cd/parts.jsx';
import Upload from '../cd/Upload.jsx';
import Viewer from '../cd/Viewer.jsx';
import '../cd/cd.css';

export const tab = 'cd_cases';

export default function CdCase({ params }) {
  const st = useApi(`/api/imaging/ptl/orders/${encodeURIComponent(params.id || '')}`);
  useInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) st.reload(); }, 30000);
  return (
    <Screen title="Ca chụp" back="cd_cases">
      <Load s={st}>{(o) => <Body o={o} reload={st.reload} />}</Load>
    </Screen>
  );
}

function Body({ o, reload }) {
  const [slotOpen, setSlotOpen] = useState(false);
  const [slot, setSlot] = useState('');
  const [view, setView] = useState(false);
  const open = OPEN.includes(o.status);
  const files = (o.files || []).filter((f) => f.status !== 'rejected' || f.reject_reason);
  const imgs = readyImages(o);
  const rep = reportText(o);
  const setStatus = (body) => api(`/api/imaging/ptl/orders/${o.id}/status`, 'POST', body);
  // Hỏi/kiểm tra nằm ngoài useAction: hủy hoặc nhập sai thì không hiện toast "Đã ..."
  const [saveSlot, savingSlot] = useAction(async () => {
    await setStatus({ status: 'scheduled', scheduled_at: slot });
    setSlotOpen(false); await reload();
  }, { ok: 'Đã hẹn giờ' });
  const [begin, beginning] = useAction(async () => { await setStatus({ status: 'in_progress' }); await reload(); }, { ok: 'Đã bắt đầu chụp' });
  const [delFile, deleting] = useAction(async (f) => { await api(`/api/imaging/ptl/files/${f.id}/delete`, 'POST', { reason: 'Đối tác xóa trên app điện thoại' }); await reload(); }, { ok: 'Đã xóa tệp' });
  const onSlot = () => { if (!slotOk(slot)) { toast('Chọn ngày giờ hẹn hợp lệ', true); return; } saveSlot(); };
  const onBegin = async () => {
    const p = o.patient || {};
    if (await ask(`Người bệnh: ${p.full_name}, sinh ${dmy(p.dob) || '—'}, mã ca ${o.code}. Đã hỏi họ tên và ngày sinh, đúng người cần chụp?`, { title: 'Xác nhận đúng người', ok: 'Đúng người, bắt đầu chụp', cancel: 'Chưa' })) begin();
  };
  const del = async (f) => { if (await ask(`Xóa tệp "${f.name}"? Không hoàn tác được.`, { title: 'Xóa tệp', ok: 'Xóa', danger: true })) delFile(f); };

  return (
    <div className="pa-stack" data-cd="case" data-code={o.code} data-status={o.status}>
      <Who o={o} />
      <Safety o={o} />
      <div className="cd-badges">
        <StatusBadge status={o.status} /><PriorityBadge priority={o.priority} />
        <Badge tone="muted">{typeText(o)}</Badge>
        {o.scheduled_at ? <Badge tone="brand">Hẹn {slotText(o.scheduled_at)}</Badge> : null}
      </div>
      {o.mismatch ? <p className="cd-note bad" role="alert" data-cd="mismatch"><b>Lệch thông tin người bệnh</b>Họ tên hoặc ngày sinh trong tệp DICOM không khớp hồ sơ của ca này. Kiểm tra lại ca chụp; phòng khám đã được báo.</p> : null}
      {o.status === 'cancelled' ? <p className="cd-note"><b>Ca đã hủy</b>{o.cancel_reason || ''}</p> : null}

      {(o.clinical_info || o.note) ? (
        <Section title="Thông tin lâm sàng">
          <div className="cd-note" data-cd="clinical">
            {o.clinical_info ? <div>{o.clinical_info}</div> : null}
            {o.note ? <div className="pa-muted">Ghi chú: {o.note}</div> : null}
          </div>
        </Section>
      ) : null}

      {open ? (
        <Section title="Thực hiện">
          <div className="pa-stack">
            <div className="pa-grid2">
              <Btn kind="secondary" icon="calendar-clock" onClick={() => { setSlot(defaultSlot(o.scheduled_at)); setSlotOpen(true); }} data-cd="schedule">{o.scheduled_at ? 'Đổi giờ hẹn' : 'Hẹn giờ'}</Btn>
              {o.status !== 'in_progress' ? <Btn icon="camera" busy={beginning} onClick={onBegin} data-cd="begin">Bắt đầu chụp</Btn> : null}
            </div>
            {o.status === 'in_progress'
              ? <Upload orderId={o.id} orderCode={o.code} onChange={reload} />
              : <p className="pa-muted cd-small">Bấm "Bắt đầu chụp" khi người bệnh đã đúng chỗ để tải ảnh lên.</p>}
          </div>
        </Section>
      ) : null}

      <Section title={`Tệp (${files.length})`} action={imgs > 0 ? <Btn kind="secondary" icon="eye" onClick={() => setView(true)} data-cd="view">Xem ảnh</Btn> : null}>
        {files.length ? (
          <div className="cd-files" data-cd="files">
            {files.map((f) => (
              <div className="cd-file" key={f.id}>
                <div className="cd-file-tx">
                  <span className="cd-file-name">{f.name}</span>
                  <span className="pa-muted cd-small">{kindLabel(f.kind)} · {sizeText(f.size)}{f.num_images > 1 ? ` · ${f.num_images} ảnh` : ''}</span>
                  {f.status === 'rejected' ? <div className="cd-bad cd-small">Bị từ chối: {f.reject_reason}</div> : null}
                  {f.status === 'uploading' ? <div className="pa-muted cd-small">Đang tải dở</div> : null}
                  {f.patient_match === 'mismatch' ? <div className="cd-bad cd-small">Không khớp thông tin người bệnh</div> : null}
                </div>
                {o.editable && f.status !== 'rejected' ? <Btn kind="ghost" icon="trash" busy={deleting} onClick={() => del(f)} aria-label={`Xóa ${f.name}`} data-cd="del" /> : null}
              </div>
            ))}
          </div>
        ) : <p className="pa-muted">Chưa có tệp nào.</p>}
      </Section>

      <Section title="Báo cáo">
        <div className={'cd-note ' + rep.tone} data-cd="report"><b>{rep.title}</b>{rep.text}</div>
      </Section>

      <Item icon="external" title="Mở bản đầy đủ (máy tính)" href="/quan-ly#img_ptl_orders" />

      <Sheet open={slotOpen} title="Hẹn giờ chụp" onClose={() => setSlotOpen(false)}
        footer={<><Btn kind="secondary" onClick={() => setSlotOpen(false)}>Hủy</Btn><Btn busy={savingSlot} onClick={onSlot} data-cd="slot-save">Lưu giờ hẹn</Btn></>}>
        <Field label="Ngày giờ hẹn"><Input type="datetime-local" value={slot} onChange={(e) => setSlot(e.target.value)} data-cd="slot" /></Field>
      </Sheet>
      {view ? <Viewer orderId={o.id} code={o.code} onClose={() => setView(false)} /> : null}
    </div>
  );
}
