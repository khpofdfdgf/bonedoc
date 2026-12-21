// Tab "Zalo và hộp thư": trạng thái Zalo OA, gửi ZNS, hộp thư khách nhắn về.
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date } from '../../lib/format.js';
import { Async, Button, Card, Field, Icon, Stat, Stats, Table, Tag, Toolbar } from '../../ui/index.js';

export default function Zalo({ isMgr }) {
  const st = useApi('/api/crm/zalo/status');
  const inbox = useApi('/api/crm/inbox');
  const [refresh, refreshing] = useAction(() => api('/api/crm/zalo/token/refresh', 'POST'), { ok: 'Đã làm mới token', after: st.reload });
  const [handle] = useAction((id) => api(`/api/crm/inbox/${id}/handled`, 'POST'), { after: inbox.reload });
  const [send, sending] = useAction((o) => api('/api/crm/zalo/zns/send', 'POST', o), { ok: (r) => 'Đã gửi ZNS ' + r.provider_id, after: inbox.reload });

  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    const params = Object.fromEntries(String(o.params || '').split(';').map((x) => x.split('=').map((s) => s.trim())).filter((x) => x[0] && x[1] != null));
    if (await send({ patient_id: o.patient_id, template_id: o.template_id, params })) f.reset();
  };

  return (
    <>
      <Async state={st}>
        {(s) => (
          <>
            <Stats>
              <Stat label={`Kết nối Zalo OA (${s.mode})`} value={<span style={{ fontSize: 16 }}>{s.connected ? 'Đang hoạt động' : 'Mất kết nối'}</span>} />
              <Stat label="Token còn" value={`${s.hours_left} giờ`} />
            </Stats>
            {s.warning && <p className="warn"><Icon name="alert-triangle" size={16} /> {s.warning} {s.last_error}</p>}
            {isMgr && <Toolbar><Button variant="ghost" icon="refresh" onClick={refresh} busy={refreshing}>Làm mới token</Button></Toolbar>}
            <p className="muted">{s.note}</p>
          </>
        )}
      </Async>
      <Card title="Gửi thông báo ZNS" icon="message">
        <form className="toolbar" onSubmit={submit}>
          <Field label="ID bệnh nhân"><input name="patient_id" type="number" min="1" required /></Field>
          <Field label="Mã mẫu ZNS"><input name="template_id" required placeholder="APPT01" /></Field>
          <Field label="Tham số (khóa=giá trị; ...)"><input name="params" placeholder="ngay=2026-12-25; gio=09:00" /></Field>
          <Button variant="pri" type="submit" icon="message" busy={sending}>Gửi ZNS</Button>
        </form>
      </Card>
      <Card title="Hộp thư khách nhắn về" icon="inbox">
        <Async state={inbox}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có tin nhắn đến"
              emptyIcon="message"
              columns={[
                { key: 'received_at', label: 'Thời gian', render: (m) => date(m.received_at) },
                { key: 'patient_name', label: 'Khách', render: (m) => (m.patient_name ? `${m.patient_name} (${m.patient_code})` : <Tag tone="warn">Chưa gắn hồ sơ</Tag>) },
                { key: 'body', label: 'Nội dung' },
                { key: 'act', label: '', render: (m) => (m.handled_at ? <Tag tone="ok">Đã xử lý</Tag> : <Button variant="ghost" icon="check" onClick={() => handle(m.id)}>Đã xử lý</Button>) },
              ]}
            />
          )}
        </Async>
      </Card>
    </>
  );
}
