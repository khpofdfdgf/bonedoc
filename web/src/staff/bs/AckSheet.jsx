// Xác nhận "đã biết" kết quả nguy kịch (có ghi chú). Gửi lại an toàn khi mất mạng: máy chủ trả 409 nếu đã xác nhận, nên dùng hộp thư đi (key ack:<id>).
import { useState } from 'react';
import { ApiError, toast } from '../lib.js';
import { Btn, Field, Sheet, Textarea } from '../ui.js';
import { send } from '../../lib/outbox.js';

export default function AckSheet({ alert, onClose, onDone }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (!alert) return null;
  const submit = async () => {
    setBusy(true);
    try {
      const body = note.trim() ? { note: note.trim().slice(0, 500) } : {};
      const r = await send({ method: 'POST', url: `/api/clinical/lab/alerts/${alert.id}/ack`, body, key: `ack:${alert.id}`, label: 'Xác nhận đã biết kết quả nguy kịch' });
      toast(r.queued ? 'Đã lưu trên máy, sẽ gửi khi có mạng' : 'Đã ghi nhận: bạn đã biết kết quả này');
      onDone?.(alert, !!r.queued);
      setNote('');
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { onDone?.(alert, false); setNote(''); onClose(); }
      else if (!(e instanceof ApiError)) toast('Chưa gửi được: ' + (e?.message || 'mất mạng'), true);
    } finally { setBusy(false); }
  };
  return (
    <Sheet open title="Đã biết kết quả nguy kịch" onClose={onClose}
      footer={<><Btn kind="secondary" onClick={onClose}>Để sau</Btn><Btn busy={busy} onClick={submit} icon="check">Đã biết</Btn></>}>
      <div className="pa-stack">
        <p className="bs-msg">{alert.message}</p>
        <Field label="Ghi chú (không bắt buộc)" hint="Vd. đã gọi bệnh nhân, đã chỉnh thuốc">
          <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Việc bạn đã làm" />
        </Field>
        <p className="bs-foot-note">Thời điểm và tên bạn được ghi lại làm bằng chứng đã nhận báo kết quả nguy kịch.</p>
      </div>
    </Sheet>
  );
}
