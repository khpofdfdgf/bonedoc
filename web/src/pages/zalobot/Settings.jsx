// Cấu hình Zalo OA: bật/tắt, chế độ, lời chào, giờ làm việc, địa chỉ. Bí mật và token chỉ ở biến môi trường (trang chỉ báo đã cấu hình chưa).
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Select, Tag } from '../../ui/index.js';

const ok = (b) => <Tag tone={b ? 'ok' : 'warn'}>{b ? 'Đã cấu hình' : 'Chưa cấu hình'}</Tag>;

export default function Settings() {
  const { hasRole } = useSession();
  const canEdit = hasRole('manager');
  const st = useApi('/api/zalobot/settings');
  const [save, saving] = useAction((o) => api('/api/zalobot/settings', 'PUT', o), { ok: 'Đã lưu cấu hình', after: st.reload });
  const submit = (e) => { e.preventDefault(); const o = formData(e.currentTarget); save({ ...o, enabled: !!o.enabled, booking_enabled: !!o.booking_enabled }); };
  return (
    <Async state={st}>
      {(d) => (
        <>
          <Card title="Kết nối Zalo OA" icon="settings">
            <dl className="kv">
              <dt>Bí mật webhook ({d.env_names.secret})</dt><dd>{ok(d.secret_configured)}</dd>
              <dt>Mã ứng dụng ({d.env_names.app_id})</dt><dd>{ok(d.app_id_configured)}</dd>
              <dt>Token gửi tin ({d.env_names.token})</dt><dd>{ok(d.token_configured)}</dd>
              <dt>Địa chỉ webhook</dt><dd><code>{d.webhook_path}</code></dd>
              <dt>Số người dùng / đang chờ nhân viên</dt><dd>{d.counts.users} / {d.counts.handoffs_open}</dd>
            </dl>
            <p className="muted">Bí mật và token đặt trong biến môi trường của máy chủ, không lưu trong cơ sở dữ liệu và không hiển thị ở đây. Chế độ "mô phỏng" chỉ lưu tin ra; chế độ "thật" chỉ gọi API Zalo OA khi có token. Cách tính chữ ký cần đối chiếu tài liệu Zalo trước khi chạy thật.</p>
            {!d.app_enabled && <p className="muted"><Tag tone="warn">App bệnh nhân đang tắt</Tag> Chatbot không nhận tin khi phòng khám tắt app bệnh nhân (trang Cài đặt app bệnh nhân).</p>}
          </Card>
          <Card title="Cấu hình chatbot" icon="message">
            <form onSubmit={submit}>
              <fieldset disabled={!canEdit || saving} style={{ border: 0, padding: 0, margin: 0 }}>
                <FormGrid>
                  <Field label="Tên Zalo OA"><input name="oa_name" defaultValue={d.settings.oa_name} placeholder={d.clinic_name} maxLength={80} /></Field>
                  <Field label="Mã OA (OA ID)"><input name="oa_id" defaultValue={d.settings.oa_id} maxLength={40} /></Field>
                  <Field label="Mã ứng dụng (App ID)" hint="Không bí mật; có thể đặt bằng biến môi trường"><input name="app_id" defaultValue={d.settings.app_id} maxLength={40} /></Field>
                  <Field label="Chế độ gửi tin"><Select name="mode" defaultValue={d.settings.mode} options={[['mock', 'Mô phỏng (chỉ lưu tin)'], ['live', 'Thật (cần token)']]} /></Field>
                  <Field label="Lời chào" hint="{phong_kham} được thay bằng tên phòng khám"><input name="greeting" defaultValue={d.settings.greeting} maxLength={300} /></Field>
                  <Field label="Giờ làm việc (để trống: lấy theo cấu hình phòng khám)"><input name="hours_text" defaultValue={d.settings.hours_text} maxLength={300} /></Field>
                  <Field label="Địa chỉ (để trống: lấy theo chi nhánh)"><input name="address" defaultValue={d.settings.address} maxLength={300} /></Field>
                  <label className="check"><input type="checkbox" name="enabled" defaultChecked={d.settings.enabled === '1'} /> Bật chatbot (nhận tin từ webhook)</label>
                  <label className="check"><input type="checkbox" name="booking_enabled" defaultChecked={d.settings.booking_enabled === '1'} /> Cho đặt lịch qua Zalo</label>
                </FormGrid>
              </fieldset>
              {canEdit ? <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cấu hình</Button> : <p className="muted">Chỉ quản lý được sửa cấu hình.</p>}
            </form>
            <p className="muted">Giới hạn: im lặng {d.legal.idle_minutes} phút thì về menu; xác minh SĐT có hiệu lực {d.legal.verify_ttl_min} phút; tối đa {d.legal.rate_limit_per_min} tin/phút mỗi người dùng; lưu hội thoại {d.legal.message_retention_days} ngày (tham số pháp lý <code>zalo_bot</code>, cần pháp chế duyệt).</p>
          </Card>
        </>
      )}
    </Async>
  );
}
