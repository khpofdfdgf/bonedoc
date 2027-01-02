// Kiosk & màn hình TV (TD-13, TD-25): cấp mã cho máy kiosk, xem cảnh báo hết giấy, cấu hình bố cục màn hình TV.
import { useState } from 'react';
import { api, clinic } from '../lib/api.js';
import { date } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Table, Tag, Toolbar, confirmBox } from '../ui/index.js';
import KioskLinkPopup from './reception/KioskLinkPopup.jsx';

const PAPER = { ok: ['ok', 'Bình thường'], out: ['bad', 'Hết giấy'], error: ['warn', 'Lỗi máy in'] };

export default function QueueKiosks() {
  const kiosks = useApi('/api/reception/kiosks');
  const layouts = useApi('/api/reception/tv-layouts');
  const rooms = useApi('/api/reception/rooms');
  const [secret, setSecret] = useState(null);   // mã kiosk vừa tạo: chỉ hiện một lần
  const cl = clinic() ? '&clinic=' + encodeURIComponent(clinic()) : '';
  const reload = () => { kiosks.reload(); layouts.reload(); };
  const showSecret = (r) => setSecret({ token: r.token, url: `${location.origin}/modules/queue_kiosk.html?k=${encodeURIComponent(r.token)}${cl}` });

  const [resolve] = useAction(async (a) => api(`/api/reception/kiosk-alerts/${a.id}/resolve`, 'POST'), { after: reload });
  const [create, creating] = useAction(async (o) => api('/api/reception/kiosks', 'POST', o), { after: (r) => { showSecret(r); reload(); } });
  const [toggle] = useAction(async (k) => api('/api/reception/kiosks/' + k.id, 'PUT', { active: !k.active }), { after: reload });
  const [rotate] = useAction(async (k) => {
    if (!(await confirmBox('Đổi mã sẽ làm kiosk hiện tại ngừng hoạt động cho đến khi nhập mã mới. Tiếp tục?', { danger: true, okText: 'Đổi mã' }))) return null;
    return api(`/api/reception/kiosks/${k.id}/rotate`, 'POST');
  }, { after: (r) => { if (r) { showSecret(r); reload(); } } });
  const [saveLayout, savingLayout] = useAction(async (b) => api('/api/reception/tv-layouts', 'POST', b), { ok: 'Đã lưu bố cục', after: reload });

  return (
    <div data-page="queue_kiosks">
      <Async state={kiosks}>
        {(ks) => {
          const alerts = ks.flatMap((k) => k.open_alerts.map((a) => ({ ...a, kiosk: k })));
          return (
            <>
              {alerts.length > 0 && (
                <Card title="Cảnh báo kiosk" icon="alert-triangle" role="alert">
                  <Table rows={alerts} columns={[
                    { key: 'kiosk', label: 'Kiosk', render: (a) => a.kiosk.name },
                    { key: 'kind', label: 'Sự cố', render: (a) => <><Tag tone="bad">{a.kind === 'paper_out' ? 'Hết giấy in' : 'Lỗi máy in'}</Tag> {a.note}</> },
                    { key: 'at', label: 'Lúc', render: (a) => date(a.at) },
                    { key: 'act', label: '', render: (a) => <Button icon="check" onClick={() => resolve(a)}>Đã xử lý</Button> },
                  ]} />
                </Card>
              )}
              {secret && (
                <Card title="Mã kiosk mới (chỉ hiện một lần)" icon="key">
                  <p><code>{secret.token}</code></p>
                  <p>Mở trên máy kiosk: <a href={secret.url} target="_blank" rel="noopener noreferrer">{secret.url}</a></p>
                </Card>
              )}
              <Card title="Kiosk tự lấy số">
                <Table rows={ks} empty={<Empty text="Chưa có kiosk" icon="layout-template" />} columns={[
                  { key: 'name', label: 'Tên' },
                  { key: 'active', label: 'Trạng thái', render: (k) => (k.active ? <Tag tone="ok">Bật</Tag> : <Tag tone="bad">Tắt</Tag>) },
                  { key: 'paper', label: 'Máy in', render: (k) => <Tag tone={PAPER[k.paper_status]?.[0] || 'warn'}>{PAPER[k.paper_status]?.[1] || k.paper_status}</Tag> },
                  { key: 'last_seen', label: 'Hoạt động lần cuối', render: (k) => date(k.last_seen) || '—' },
                  { key: 'act', label: '', render: (k) => (
                    <span className="inline">
                      <Button variant="ghost" onClick={() => toggle(k)}>{k.active ? 'Tắt' : 'Bật'}</Button>
                      <Button variant="ghost" icon="refresh" onClick={() => rotate(k)}>Đổi mã</Button>
                    </span>
                  ) },
                ]} />
                <form onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; create(formData(f)).then((r) => { if (r) f.reset(); }); }}>
                  <Toolbar>
                    <Field label="Tên kiosk"><input name="name" required maxLength={60} placeholder="Kiosk sảnh" /></Field>
                    <Button variant="pri" type="submit" icon="plus" busy={creating}>Thêm kiosk</Button>
                  </Toolbar>
                </form>
              </Card>
            </>
          );
        }}
      </Async>

      <Async state={layouts}>
        {(ls) => (
          <Card title="Màn hình TV theo khu vực">
            <Table rows={ls} rowKey="code" columns={[
              { key: 'code', label: 'Mã' },
              { key: 'name', label: 'Tên' },
              { key: 'rooms', label: 'Phòng hiển thị', render: (l) => l.rooms.join(', ') || 'Tất cả' },
              { key: 'privacy', label: 'Hiển thị tên', render: (l) => (l.privacy === 'initials' ? 'Tên viết tắt' : 'Chỉ số thứ tự') },
              { key: 'marquee', label: 'Chữ chạy' },
              { key: 'url', label: 'Đường dẫn', render: (l) => <a href={`/modules/queue_tv.html?layout=${encodeURIComponent(l.code)}${cl}`} target="_blank" rel="noopener noreferrer">Mở TV</a> },
            ]} empty={(
              <>
                <Empty text="Chưa có bố cục. TV mặc định hiển thị tất cả phòng, chỉ số thứ tự." icon="layout-template" />
                <p><a href={`/modules/queue_tv.html${cl ? '?' + cl.slice(1) : ''}`} target="_blank" rel="noopener noreferrer">Mở TV mặc định</a></p>
              </>
            )} />
            <form onSubmit={(e) => { e.preventDefault(); const b = formData(e.currentTarget); if (!b.video_url) delete b.video_url; saveLayout(b); }}>
              <FormGrid>
                <Field label="Mã bố cục"><input name="code" required maxLength={20} placeholder="SANH" /></Field>
                <Field label="Tên"><input name="name" required maxLength={80} placeholder="Sảnh tầng 1" /></Field>
                <Field label="Phòng (giữ Ctrl để chọn nhiều)">
                  <Select name="rooms" multiple size={4} options={(rooms.data || []).map((r) => [r.code, r.code])} />
                </Field>
                <Field label="Hiển thị"><Select name="privacy" options={{ number: 'Chỉ số thứ tự', initials: 'Tên viết tắt (Nguyễn V. A.)' }} /></Field>
                <Field label="Chữ chạy"><input name="marquee" maxLength={300} /></Field>
                <Field label="Video khi nhàn rỗi (đường dẫn trên máy chủ)"><input name="video_url" placeholder="/media/gioi-thieu.mp4" /></Field>
                <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="save" busy={savingLayout}>Lưu bố cục</Button></div>
              </FormGrid>
            </form>
          </Card>
        )}
      </Async>
      <KioskLinkPopup />
    </div>
  );
}
