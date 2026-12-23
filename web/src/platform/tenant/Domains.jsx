// Tên miền riêng của phòng khám (platform/modules/domains.js): thêm tên miền, xem bản ghi DNS cần thêm, kiểm tra, gỡ.
// Trang web của phòng khám mở ở tên miền đó; đặt lịch, dữ liệu, app vẫn chạy trên máy chủ Bonedoc.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Muted, Table, Tag, confirmBox, toast } from '../../ui/index.js';

const ST = { pending: ['warn', 'Chờ xác minh'], verified: ['ok', 'Đã xác minh'] };

export default function Domains({ code }) {
  const base = `/api/platform/tenants/${encodeURIComponent(code)}/domains`;
  const st = useApi(base);
  const [err, setErr] = useState('');
  const [add, adding] = useAction(async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    setErr('');
    try { await api(base, 'POST', { domain: f.elements.domain.value }); } catch (x) { setErr(x.message); throw x; }
    f.reset();
    toast('Đã thêm. Thêm các bản ghi DNS bên dưới ở nơi mua tên miền, rồi bấm Kiểm tra.');
    st.reload();
  });
  const [verify, checking] = useAction(async (d) => {
    const r = await api(`${base}/${encodeURIComponent(d)}/verify`, 'POST');
    toast(r.ok ? `Đã xác minh. Trang web mở ở https://${d}` : r.error, !r.ok);
    st.reload();
  });
  const [remove] = useAction(async (d) => {
    if (!(await confirmBox(`Gỡ tên miền ${d}? Trang web quay về địa chỉ /pk/${code}.`, { danger: true, okText: 'Gỡ tên miền' }))) return;
    await api(`${base}/${encodeURIComponent(d)}`, 'DELETE');
    toast('Đã gỡ tên miền');
    st.reload();
  });
  const cols = [
    { key: 'type', label: 'Loại' },
    { key: 'name', label: 'Tên', render: (r) => <code>{r.name}</code> },
    { key: 'value', label: 'Giá trị', render: (r) => <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{r.value}</code> },
    { key: 'why', label: 'Để làm gì' },
  ];
  return (
    <Card title="Tên miền riêng" icon="globe">
      <div data-card="domains">
        <Muted>Trang web của phòng khám (trang chủ, dịch vụ, bác sĩ, tin, liên hệ) mở ở tên miền của phòng khám. Đặt lịch, app, dữ liệu vẫn chạy trên máy chủ Bonedoc.</Muted>
        <Async state={st}>{(d) => (
          <>
            {d.items.map((it) => (
              <div key={it.domain} data-domain={it.domain} style={{ marginTop: 16 }}>
                <p>
                  <b>{it.domain}</b> <Tag tone={ST[it.status]?.[0]}>{ST[it.status]?.[1] || it.status}</Tag>{' '}
                  {it.status === 'verified' ? <a href={it.url} target="_blank" rel="noopener noreferrer">{it.url}</a> : null}
                  {it.checked_at ? <Muted> Kiểm lần cuối {date(it.checked_at)}</Muted> : null}
                </p>
                {it.check_error && it.status !== 'verified' ? <p className="warn" data-f="check-error">{it.check_error}</p> : null}
                <Table rows={it.dns} rowKey="type" columns={cols} />
                <div className="toolbar" style={{ marginTop: 8 }}>
                  <Button icon="refresh" data-a="verify" busy={checking} onClick={() => verify(it.domain)}>Kiểm tra</Button>
                  <Button variant="ghost" icon="trash" data-a="remove" onClick={() => remove(it.domain)}>Gỡ</Button>
                </div>
              </div>
            ))}
            {d.items.length < d.max ? (
              <form onSubmit={add} noValidate data-form="domain-add" style={{ marginTop: 16 }}>
                <FormGrid>
                  <Field label="Tên miền của phòng khám" error={err} hint="Ví dụ phongkhamabc.vn (không gõ https:// hay www.)">
                    <input name="domain" maxLength={253} required autoComplete="off" aria-invalid={err ? true : undefined} />
                  </Field>
                </FormGrid>
                <div style={{ marginTop: 8 }}><Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm tên miền</Button></div>
              </form>
            ) : null}
            {!d.target ? <p className="warn">Chưa đặt PUBLIC_URL cho máy chủ: chưa có địa chỉ để phòng khám trỏ CNAME về.</p> : null}
          </>
        )}</Async>
      </div>
    </Card>
  );
}
