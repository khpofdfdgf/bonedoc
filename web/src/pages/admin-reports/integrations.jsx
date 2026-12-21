// Tích hợp (chủ phòng khám): thẻ BHYT, máy xét nghiệm, API và webhook, ngôn ngữ.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { formData, readAsText } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, confirmBox, toast } from '../../ui/index.js';

const STATUS_TONE = { accepted: 'ok', valid: 'ok', matched: 'ok', approved: 'ok', 'mock-sent': 'ok', rejected: 'bad', expired: 'bad', invalid_format: 'bad', error: 'bad', failed: 'bad', mismatch: 'bad' };
const St = ({ s }) => <Tag tone={STATUS_TONE[s] || 'warn'}>{s}</Tag>;
const Mock = () => <p className="muted">Chế độ giả lập (mock): chưa kết nối bên ngoài. Dùng thật cần đăng ký với nhà cung cấp/cơ quan.</p>;
const Once = ({ title, label, value }) => (
  <Card title={title}>
    <p>{label}</p>
    <p><code>{value}</code></p>
    <p className="muted">Chỉ hiện một lần. Hãy sao chép và lưu ngay.</p>
  </Card>
);
const Checks = ({ name, list }) => Object.entries(list).map(([k, l]) => (
  <label key={k} className="inline"><input type="checkbox" style={{ width: 'auto' }} name={name} value={k} /> {k} <span className="muted">{l || ''}</span></label>
));
const picked = (form, name) => [...form.querySelectorAll(`input[name=${name}]:checked`)].map((i) => i.value);

// ---------- BHYT ----------
export function Bhyt() {
  const { hasRole } = useSession();
  const allowed = ['cashier', 'receptionist', 'manager', 'accountant'].some(hasRole);
  return (
    <>
      <Mock />
      {allowed
        ? <BhytBody />
        : (
          <Card>
            <Icon name="lock" /> Tra cứu thẻ và hồ sơ giám định BHYT chứa dữ liệu khám bệnh, dành cho thu ngân, kế toán, quản lý, tiếp tân. Cấu hình phần này không thuộc vai trò quản trị; hãy dùng tài khoản có vai trò phù hợp.
          </Card>
        )}
    </>
  );
}

function BhytBody() {
  const st = useApi('/api/adm/bhyt/claims');
  const d = st.data || { claims: [], stats: { total: 0, rejected: 0, accepted: 0, reject_rate: 0 } };
  const [card, setCard] = useState(null);
  const [errs, setErrs] = useState([]);
  const [check, checking] = useAction(async (o) => setCard(await api('/api/adm/bhyt/check-card', 'POST', o)));
  const [build, building] = useAction(async (id) => {
    const r = await api('/api/adm/bhyt/claims/build', 'POST', { visit_id: id });
    toast(r.ok ? 'Đã dựng hồ sơ' : 'Hồ sơ còn lỗi', !r.ok);
    setErrs(r.ok ? [] : r.errors || []);
    if (r.ok) st.reload();
  });
  const [send] = useAction(async (id, a) => {
    const r = await api(`/api/adm/bhyt/claims/${id}/${a}`, 'POST');
    toast(r.status === 'accepted' ? 'Cổng giả lập chấp nhận' : 'Bị từ chối: ' + r.reject_reason, r.status !== 'accepted');
    st.reload();
  });
  const s = d.stats;
  return (
    <>
      <Card title="Kiểm tra thẻ BHYT">
        <form onSubmit={(e) => { e.preventDefault(); check(formData(e.currentTarget)); }}>
          <FormGrid>
            <Field label="Mã thẻ (15 ký tự)"><input name="card_no" required maxLength={20} /></Field>
            <Field label="Họ tên (đối chiếu)"><input name="full_name" /></Field>
            <Field label="Ngày sinh"><input name="dob" type="date" /></Field>
            <div><Button variant="pri" type="submit" icon="search" busy={checking}>Kiểm tra</Button></div>
          </FormGrid>
        </form>
        {card && (
          <div>
            <p><St s={card.status} /> {card.message || ''}</p>
            {card.benefit_pct != null && <p>Mức hưởng {card.benefit_level}: <b>{card.benefit_pct}%</b>. Mã đối tượng {card.object_code}, tỉnh {card.province_code}.</p>}
            {card.valid_to && <p>Hạn thẻ: {card.valid_from || ''} đến {card.valid_to}</p>}
            {card.history?.length > 0 && (
              <Table rows={card.history} rowKey={(h, i) => h.code ?? i} columns={[
                { key: 'code', label: 'Lượt khám 5 năm' }, { key: 'date', label: 'Ngày' }, { key: 'reason', label: 'Lý do', render: (h) => h.reason || '' },
              ]} />
            )}
            <p className="muted">{card.note || ''}</p>
          </div>
        )}
      </Card>
      <Stats>
        <Stat label="Hồ sơ giám định" value={s.total} />
        <Stat label="Được chấp nhận" value={s.accepted} />
        <Stat label="Bị từ chối" value={s.rejected} />
        <Stat label="Tỷ lệ lỗi (%)" value={s.reject_rate} />
      </Stats>
      <Card title="Hồ sơ giám định (bảng kê XML)">
        <form className="toolbar" onSubmit={(e) => { e.preventDefault(); build(Number(formData(e.currentTarget).visit_id)); }}>
          <input name="visit_id" type="number" placeholder="Mã lượt khám (số)" required />
          <Button variant="pri" type="submit" icon="file-medical" busy={building}>Dựng hồ sơ</Button>
        </form>
        {errs.length > 0 && (
          <Table rows={errs} rowKey={(_, i) => i} columns={[
            { key: 'section', label: 'Phần' }, { key: 'row', label: 'Dòng' }, { key: 'field', label: 'Trường' }, { key: 'message', label: 'Lỗi' },
          ]} />
        )}
        <Async state={st}>
          {() => (
            <Table rows={d.claims} empty={<Empty text="Chưa có hồ sơ giám định" icon="file-medical" />} columns={[
              { key: 'visit_code', label: 'Lượt khám' },
              { key: 'patient_code', label: 'Bệnh nhân' },
              { key: 'status', label: 'Trạng thái', render: (c) => <St s={c.status} /> },
              { key: 'total', label: 'Tổng chi', num: true, render: (c) => money(c.total) },
              { key: 'reject_reason', label: 'Lý do từ chối / lỗi', render: (c) => <>{c.reject_reason || ''}{c.errors?.length > 0 && <Tag tone="warn">{c.errors.length} lỗi lược đồ</Tag>}</> },
              { key: 'act', label: '', render: (c) => (
                <div className="toolbar">
                  {c.status === 'draft' && <Button variant="ghost" icon="upload" onClick={() => send(c.id, 'submit')}>Gửi</Button>}
                  {c.status === 'rejected' && <Button variant="ghost" icon="refresh" onClick={() => send(c.id, 'resubmit')}>Gửi lại</Button>}
                  <Button variant="ghost" icon="download" onClick={() => window.open(`/api/adm/bhyt/claims/${c.id}/xml`, '_blank')}>XML</Button>
                </div>
              ) },
            ]} />
          )}
        </Async>
      </Card>
    </>
  );
}

// ---------- Máy xét nghiệm (LIS) ----------
export function Lis() {
  const devs = useApi('/api/adm/lis/devices');
  const msgs = useApi('/api/adm/lis/messages');
  const alerts = useApi('/api/adm/lis/alerts?open=1');
  const [newKey, setNewKey] = useState(null);
  const [view, setView] = useState(null);
  const [add, adding] = useAction(async (o) => { const r = await api('/api/adm/lis/devices', 'POST', o); devs.reload(); setNewKey(r.key); return r; });
  const [ack] = useAction(async (id) => { await api(`/api/adm/lis/alerts/${id}/ack`, 'POST'); alerts.reload(); });
  const [hb] = useAction(async (id) => {
    const r = await api(`/api/adm/lis/devices/${id}/heartbeat-check`, 'POST');
    toast(r.offline ? `Máy mất kết nối (ngưỡng ${r.threshold_minutes} phút)` : 'Máy đang kết nối', r.offline);
    devs.reload();
  });
  const [approve] = useAction(async (id) => { const r = await api(`/api/adm/lis/messages/${id}/approve`, 'POST'); toast(r.note); msgs.reload(); });
  const [show] = useAction(async (id) => setView(await api('/api/adm/lis/messages/' + id)));
  return (
    <>
      <Mock />
      <p className="muted">Kết nối RS232/TCP thật và PACS/DICOM cần thiết bị và đăng ký; chưa làm. Máy gửi HL7/ASTM qua bộ chuyển đổi tới /api/adm/lis/ingest.</p>
      {alerts.data?.length > 0 && (
        <Card title="Cảnh báo chưa xử lý">
          {alerts.data.map((a) => (
            <p key={a.id}>
              <Tag tone={a.kind === 'critical' ? 'bad' : 'warn'}>{a.kind}</Tag> {a.message}{' '}
              <Button variant="ghost" icon="check" onClick={() => ack(a.id)}>Đã xử lý</Button>
            </p>
          ))}
        </Card>
      )}
      <Card title="Máy xét nghiệm">
        <form onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; if (await add(formData(f))) f.reset(); }}>
          <FormGrid>
            <Field label="Tên máy"><input name="name" required /></Field>
            <Field label="Giao thức"><Select name="protocol" options={[['hl7', 'HL7 v2'], ['astm', 'ASTM']]} /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm máy</Button></div>
          </FormGrid>
        </form>
        {newKey && <Once title="Khóa thiết bị mới" label="Header X-Device-Key:" value={newKey} />}
        <Async state={devs}>
          {(list) => (
            <Table rows={list} empty={<Empty text="Chưa có máy" icon="flask" />} columns={[
              { key: 'name', label: 'Máy' }, { key: 'protocol', label: 'Giao thức' },
              { key: 'key_prefix', label: 'Khóa', render: (x) => <code>{x.key_prefix}…</code> },
              { key: 'last_seen', label: 'Lần cuối thấy', render: (x) => x.last_seen || 'chưa kết nối' },
              { key: 'act', label: '', render: (x) => <Button variant="ghost" icon="refresh" onClick={() => hb(x.id)}>Kiểm tra kết nối</Button> },
            ]} />
          )}
        </Async>
      </Card>
      <Card title="Kết quả nhận từ máy (chờ duyệt)">
        <Async state={msgs}>
          {(list) => (
            <Table rows={list} empty={<Empty text="Chưa có thông điệp" icon="flask" />} columns={[
              { key: 'id', label: '#' }, { key: 'device_name', label: 'Máy' }, { key: 'direction', label: 'Hướng' },
              { key: 'sample_code', label: 'Mẫu', render: (m) => m.sample_code || '' },
              { key: 'status', label: 'Trạng thái', render: (m) => <St s={m.status} /> },
              { key: 'created_at', label: 'Nhận lúc' },
              { key: 'act', label: '', render: (m) => (
                <div className="toolbar">
                  <Button variant="ghost" icon="eye" onClick={() => show(m.id)}>Xem</Button>
                  {m.status === 'matched' && <Button variant="pri" icon="check" onClick={() => approve(m.id)}>Duyệt</Button>}
                </div>
              ) },
            ]} />
          )}
        </Async>
        {view && (
          <Table rows={view.results || []} rowKey={(_, i) => i} columns={[
            { key: 'name', label: 'Chỉ số', render: (x) => x.name || x.device_code },
            { key: 'value', label: 'Giá trị', render: (x) => <span style={x.abnormal ? { fontWeight: 700, color: 'var(--bad, var(--danger))' } : undefined}>{x.value}</span> },
            { key: 'unit', label: 'Đơn vị', render: (x) => x.unit || '' },
            { key: 'ref', label: 'Tham chiếu', render: (x) => `${x.ref_low ?? ''} - ${x.ref_high ?? ''}` },
            { key: 'flag', label: 'Cờ', render: (x) => (x.critical ? <Tag tone="bad">Nguy kịch</Tag> : x.abnormal ? <Tag tone="warn">{x.flag}</Tag> : <Tag tone="ok">N</Tag>) },
          ]} />
        )}
        <p className="muted">Kết quả từ máy luôn chờ kỹ thuật viên duyệt; thiết bị không tự duyệt. Mẫu gắn bằng mã vạch, không nhập tay.</p>
      </Card>
    </>
  );
}

// ---------- API và webhook ----------
export function ApiHooks() {
  const keys = useApi('/api/adm/api-keys');
  const hooks = useApi('/api/adm/webhooks');
  const info = useApi('/api/adm/api-scopes');
  const dels = useApi('/api/adm/webhooks/deliveries');
  const [once, setOnce] = useState(null);
  const reloadAll = () => { keys.reload(); hooks.reload(); dels.reload(); };
  const [mkKey, mkBusy] = useAction(async (o) => { const r = await api('/api/adm/api-keys', 'POST', o); keys.reload(); setOnce({ title: 'Khóa API mới', label: 'Dùng làm Bearer token:', value: r.key }); return r; });
  const [mkHook, hookBusy] = useAction(async (o) => { const r = await api('/api/adm/webhooks', 'POST', o); hooks.reload(); setOnce({ title: 'Secret webhook', label: 'Ký HMAC-SHA256 header X-Clinic-Signature:', value: r.secret }); return r; });
  const [disp, dispBusy] = useAction(async () => { const r = await api('/api/adm/webhooks/dispatch', 'POST'); toast(`Đã gửi ${r.sent}, thử lại ${r.retry}, lỗi ${r.failed} (mock)`); reloadAll(); });
  const [revoke] = useAction(async (id) => {
    if (!(await confirmBox('Thu hồi khóa này? Có hiệu lực ngay.', { danger: true, okText: 'Thu hồi' }))) return;
    await api(`/api/adm/api-keys/${id}/revoke`, 'POST'); toast('Đã thu hồi'); keys.reload();
  });
  if (info.error) return <Card><Icon name="lock" /> {info.error.message || 'Gói thuê bao chưa có tính năng API.'}</Card>;
  return (
    <Async state={info}>
      {(inf) => (
        <>
          <p className="muted">Tài liệu: <a href="/api/open/v1/openapi.json" target="_blank" rel="noreferrer">/api/open/v1/openapi.json</a>. Xác thực Authorization: Bearer ck_...</p>
          <Card title="Khóa API">
            <form onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget, o = formData(f);
              o.scopes = picked(f, 'scope'); delete o.scope;
              o.rate_limit = Number(o.rate_limit) || 60;
              if (!o.expires_at) delete o.expires_at;
              await mkKey(o);
            }}>
              <FormGrid>
                <Field label="Tên (đối tác)"><input name="name" required /></Field>
                <Field label="Giới hạn/phút"><input name="rate_limit" type="number" defaultValue={60} min="1" /></Field>
                <Field label="Hết hạn"><input name="expires_at" type="date" /></Field>
              </FormGrid>
              <fieldset><legend>Phạm vi quyền</legend><Checks name="scope" list={inf.scopes} /></fieldset>
              <Button variant="pri" type="submit" icon="key" busy={mkBusy}>Tạo khóa</Button>
            </form>
            {once?.title === 'Khóa API mới' && <Once {...once} />}
            <Async state={keys}>
              {(list) => (
                <Table rows={list} empty={<Empty text="Chưa có khóa" icon="key" />} columns={[
                  { key: 'name', label: 'Tên' },
                  { key: 'prefix', label: 'Tiền tố', render: (k) => <code>{k.prefix}…</code> },
                  { key: 'scopes', label: 'Phạm vi', render: (k) => k.scopes.map((s) => <Tag key={s}>{s}</Tag>) },
                  { key: 'rate_limit', label: 'Hạn mức', num: true },
                  { key: 'last_used_at', label: 'Lần dùng cuối', render: (k) => k.last_used_at || '' },
                  { key: 'st', label: 'Trạng thái', render: (k) => (k.revoked_at ? <Tag tone="bad">Đã thu hồi</Tag> : <Tag tone="ok">Hiệu lực</Tag>) },
                  { key: 'act', label: '', render: (k) => (k.revoked_at ? null : <Button variant="danger" icon="x" onClick={() => revoke(k.id)}>Thu hồi</Button>) },
                ]} />
              )}
            </Async>
          </Card>
          <Card title="Webhook">
            <form onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; await mkHook({ url: formData(f).url, events: picked(f, 'event') }); }}>
              <FormGrid><Field label="URL nhận"><input name="url" type="url" required placeholder="https://" /></Field></FormGrid>
              <fieldset><legend>Sự kiện</legend><Checks name="event" list={Object.fromEntries(inf.events.map((x) => [x, '']))} /></fieldset>
              <div className="toolbar">
                <Button variant="pri" type="submit" icon="plus" busy={hookBusy}>Thêm webhook</Button>
                <Button variant="ghost" icon="upload" busy={dispBusy} onClick={() => disp()}>Gửi hàng đợi (mock)</Button>
              </div>
            </form>
            {once?.title === 'Secret webhook' && <Once {...once} />}
            <Async state={hooks}>
              {(list) => (
                <Table rows={list} empty={<Empty text="Chưa có webhook" icon="link" />} columns={[
                  { key: 'url', label: 'URL' },
                  { key: 'events', label: 'Sự kiện', render: (h) => h.events.map((s) => <Tag key={s}>{s}</Tag>) },
                  { key: 'active', label: 'Trạng thái', render: (h) => (h.active ? <Tag tone="ok">Bật</Tag> : <Tag tone="warn">Tắt</Tag>) },
                ]} />
              )}
            </Async>
            {dels.data?.length > 0 && (
              <>
                <h3>Lượt gửi gần đây</h3>
                <Table rows={dels.data.slice(0, 20)} columns={[
                  { key: 'id', label: '#' }, { key: 'event', label: 'Sự kiện' },
                  { key: 'status', label: 'Trạng thái', render: (x) => <St s={x.status} /> },
                  { key: 'attempts', label: 'Lần thử', num: true },
                  { key: 'last_error', label: 'Lỗi', render: (x) => x.last_error || '' },
                ]} />
              </>
            )}
          </Card>
        </>
      )}
    </Async>
  );
}

// ---------- Ngôn ngữ ----------
export function Lang() {
  const [code, setCode] = useState('en');
  const st = useApi('/api/adm/i18n/' + code);
  const [save, saving] = useAction(async (form, rows) => {
    const o = formData(form), entries = {};
    for (const x of rows) { const v = o['k:' + x.key] ?? ''; if (v !== (x.override ?? '')) entries[x.key] = v; }
    return api('/api/adm/i18n/' + code, 'PUT', { entries });
  }, { ok: (r) => `Đã lưu ${r.count} mục`, after: st.reload });
  const [importCsv] = useAction(async (file) => api('/api/adm/i18n/' + code, 'PUT', { csv: await readAsText(file) }), { ok: (r) => `Đã nhập ${r.count} mục`, after: st.reload });
  return (
    <Card title="Từ điển giao diện">
      <Async state={st}>
        {(rows) => (
          <form key={code + rows.length} onSubmit={(e) => { e.preventDefault(); save(e.currentTarget, rows); }}>
            <div className="toolbar">
              <Field label="Ngôn ngữ"><Select value={code} onChange={(e) => setCode(e.target.value)} options={[['en', 'English (en)'], ['vi', 'Tiếng Việt (vi)']]} /></Field>
              <label className="ghost btn-like" style={{ cursor: 'pointer' }}>
                <Icon name="upload" size={16} /> Nhập CSV
                <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importCsv(f); }} />
              </label>
              <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu thay đổi</Button>
            </div>
            <p className="muted">Định dạng ngày dd/MM/yyyy, số kiểu Việt Nam (1.234.567,89), tiền VND. Đổi ngôn ngữ giao diện cần hỗ trợ ở khung chính (public/core.js). Hiện chỉ lưu từ điển.</p>
            <Table rows={rows} rowKey="key" empty={<Empty text="Chưa có mục nào. Nhập CSV (cột key,text)." icon="info" />} columns={[
              { key: 'key', label: 'Khóa', render: (x) => <code>{x.key}</code> },
              { key: 'default', label: 'Mặc định', render: (x) => x.default || '' },
              { key: 'ov', label: 'Bản dịch ghi đè', render: (x) => <input name={'k:' + x.key} defaultValue={x.override ?? ''} placeholder={x.default || ''} /> },
            ]} />
          </form>
        )}
      </Async>
    </Card>
  );
}
