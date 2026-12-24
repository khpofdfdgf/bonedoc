// Tên email gửi khách của một phòng khám: cùng địa chỉ gửi của hệ thống, khác tên người gửi.
// API /api/platform/tenants/:code/email-sender (platform/modules/email.js).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Muted } from '../../ui/index.js';

export default function EmailSender({ code }) {
  const base = `/api/platform/tenants/${encodeURIComponent(code)}/email-sender`;
  const st = useApi(base);
  const [errors, setErrors] = useState({});
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    setErrors({});
    try { return await api(base, 'PUT', formData(e.currentTarget)); } catch (err) {
      if (err.data?.field) setErrors({ [err.data.field]: err.message });
      throw err;
    }
  }, { ok: 'Đã lưu tên email', after: () => st.reload() });
  return (
    <Card title="Email gửi khách" icon="message">
      <div data-card="email-sender">
        <Async state={st}>{(d) => (
          <form onSubmit={save} noValidate data-form="email-sender" key={`${d.custom_name || ''}|${d.reply_to || ''}`}>
            <Muted>Phòng khám gửi thư từ cùng địa chỉ với hệ thống. Chỉ đổi tên người nhận thấy.</Muted>
            <p>Địa chỉ gửi: <b data-f="from">{d.from_address || 'chưa đặt (EMAIL_FROM)'}</b></p>
            <p>Người nhận thấy: <b data-f="preview">{d.preview}</b></p>
            <FormGrid>
              <Field label="Tên người gửi riêng" hint={`Để trống = tên phòng khám (${d.clinic_name})`} error={errors.from_name}>
                <input name="from_name" data-f="from_name" defaultValue={d.custom_name || ''} maxLength={60} />
              </Field>
              <Field label="Email nhận thư trả lời" hint="Không bắt buộc" error={errors.reply_to}>
                <input name="reply_to" data-f="reply_to" type="email" inputMode="email" defaultValue={d.reply_to || ''} maxLength={120} />
              </Field>
            </FormGrid>
            <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu tên email</Button>
            <Muted>Mẫu tên chung: <code>{d.format}</code> (đổi ở mục Gửi email). Tên riêng được ghép vào chỗ {'{clinic}'}.</Muted>
          </form>
        )}</Async>
      </div>
    </Card>
  );
}