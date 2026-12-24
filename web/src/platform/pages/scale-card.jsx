// Khung "Nhiều tiến trình, Redis, giới hạn tốc độ" trong trang Cấu hình hệ thống (readiness.jsx).
// Mọi tài khoản quản trị xem được; chỉ tài khoản toàn quyền sửa (nhập lại mật khẩu của mình). Địa chỉ Redis lưu mã hóa, không hiện lại.
// API: GET /api/platform/scale/status, GET|PUT /api/platform/scale/config, POST /api/platform/scale/restart. Xem platform/modules/scale.js.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { num } from '../../lib/format.js';
import { usePlatform } from '../ctx.js';
import { Async, Button, Card, Field, FormGrid, Table, Tag, confirmBox, toast } from '../../ui/index.js';

const SOURCE = { ui: 'Đã lưu ở đây', env: 'Từ biến môi trường' };
const REDIS_STATE = { up: ['ok', 'Đang nối'], connecting: ['warn', 'Đang nối lại'], down: ['bad', 'Mất kết nối'], off: [undefined, 'Không dùng'] };
const RULES = [['auth', 'Đăng nhập, mật khẩu, OTP, đăng ký dùng thử'], ['form', 'Biểu mẫu công khai (đặt lịch, khảo sát)'], ['api', 'Yêu cầu khác (API, trang)']];
const RULE_NAME = Object.fromEntries(RULES);

const uptime = (s) => (s >= 86400 ? `${Math.floor(s / 86400)} ngày ${Math.floor((s % 86400) / 3600)} giờ` : s >= 3600 ? `${Math.floor(s / 3600)} giờ ${Math.floor((s % 3600) / 60)} phút` : s >= 60 ? `${Math.floor(s / 60)} phút` : `${s} giây`);

function Processes({ d }) {
  const m = d.mode;
  return (
    <div data-f="processes">
      <Table rows={d.processes} rowKey="pid" empty="Chưa có số liệu" columns={[
        { key: 'index', label: 'Tiến trình', render: (p) => <span>{p.index ? `#${p.index}` : 'Duy nhất'} <span className="muted">(pid {p.pid}{d.processes.some((x) => x.host !== p.host) ? `, ${p.host}` : ''})</span></span> },
        { key: 'leader', label: 'Việc nền', render: (p) => (p.leader ? <Tag tone="ok">Chủ</Tag> : <Tag>Phụ</Tag>) },
        { key: 'uptime_s', label: 'Đã chạy', render: (p) => uptime(p.uptime_s) },
        { key: 'rss_mb', label: 'Bộ nhớ', num: true, render: (p) => `${num(p.rss_mb)} MB` },
        { key: 'requests', label: 'Yêu cầu', num: true, render: (p) => num(p.requests) },
        { key: 'inflight', label: 'Đang xử lý', num: true },
      ]} />
      <p className="muted" style={{ marginTop: 6 }}>
        {m.clustered ? `Đang chạy ${m.running_workers} tiến trình sau một cổng, cân bằng tải vòng tròn.` : 'Đang chạy một tiến trình (cách chạy mặc định).'}{' '}
        Việc nền (gửi tin, hóa đơn, nhắc lịch...) chỉ tiến trình "Chủ" chạy ({m.leader_source}). Trạng thái dùng chung giữa tiến trình: {m.shared_state ? 'đang bật (tệp runtime.db trong thư mục dữ liệu)' : 'không cần (một tiến trình)'}.
      </p>
    </div>
  );
}

function RedisInfo({ r }) {
  const [tone, label] = REDIS_STATE[r.configured ? (r.state || 'down') : 'off'] || REDIS_STATE.off;
  return (
    <div data-f="redis">
      <p>
        <Tag tone={tone} data-f="redis-state">{label}</Tag>{' '}
        {r.configured ? <>máy <code>{r.host || '-'}</code>{r.db ? <>, CSDL {r.db}</> : null}{r.tls ? ', có TLS' : ''}</> : 'Chưa cấu hình: hệ thống chạy bằng bộ nhớ nội bộ và tệp chung trên máy (đủ dùng khi chỉ có một máy chủ).'}
        {r.source && <> {' '}<Tag tone={r.source === 'ui' ? 'ok' : undefined}>{SOURCE[r.source]}</Tag></>}
      </p>
      {r.configured && r.state === 'up' && <p>Phiên bản <b>{r.version || '?'}</b>, độ trễ <b>{r.latency_ms == null ? '-' : `${r.latency_ms} ms`}</b>.</p>}
      {r.configured && r.state !== 'up' && <p className="warn" role="alert">Redis không dùng được{r.error ? ` (${r.error})` : ''}. Hệ thống vẫn chạy bằng bộ nhớ nội bộ và tự nối lại khi Redis trở lại.</p>}
    </div>
  );
}

function RateInfo({ rt }) {
  return (
    <div data-f="rate">
      <p>
        <Tag tone={rt.enabled ? 'ok' : 'warn'} data-f="rate-state">{rt.enabled ? 'Đang bật' : 'Đang tắt'}</Tag>{' '}
        {rt.mode === 'auto' && !rt.production && 'Chế độ tự động: chỉ bật khi chạy thật (NODE_ENV=production). Máy này đang chạy thử.'}
        {rt.mode === 'auto' && rt.production && 'Chế độ tự động: đang chạy thật nên bật.'}
        {rt.mode === 'on' && 'Bật theo cấu hình.'}{rt.mode === 'off' && 'Tắt theo cấu hình.'}
      </p>
      <Table rows={RULES.map(([k, label]) => ({ k, label, limit: rt.limits[k], blocked: rt.blocked_last_hour[k] || 0 }))} rowKey="k" columns={[
        { key: 'label', label: 'Nhóm yêu cầu' },
        { key: 'limit', label: `Tối đa mỗi ${rt.window_s} giây, mỗi IP`, num: true, render: (r) => num(r.limit) },
        { key: 'blocked', label: 'Bị chặn trong 1 giờ qua', num: true, render: (r) => (r.blocked ? <Tag tone="warn">{num(r.blocked)}</Tag> : '0') },
      ]} />
      <p className="muted" style={{ marginTop: 6 }}>Miễn: tệp tĩnh, /healthz, /readyz, webhook nhà cung cấp (SMS, ngân hàng, Zalo). {rt.allow ? <>IP luôn được phép: <code>{rt.allow}</code>.</> : 'Chưa có IP nào luôn được phép.'}</p>
      {rt.top.length > 0 && (
        <>
          <h4 style={{ margin: '10px 0 4px' }}>IP bị chặn nhiều nhất (giữ trong bộ nhớ tối đa 24 giờ, không ghi đĩa)</h4>
          <Table rows={rt.top} rowKey="bucket" columns={[
            { key: 'bucket', label: 'IP (IPv6 gộp theo /64)', render: (t) => <code>{t.bucket}</code> },
            { key: 'n', label: 'Số lần bị chặn', num: true, render: (t) => num(t.n) },
            { key: 'rules', label: 'Nhóm', render: (t) => Object.keys(t.rules).map((k) => RULE_NAME[k] || k).join('; ') },
          ]} />
        </>
      )}
    </div>
  );
}

function Form({ fields, status, onSaved }) {
  const { admin } = usePlatform();
  const canEdit = admin?.role === 'super';
  const init = useMemo(() => Object.fromEntries(fields.map((f) => [f.key, f.secret ? '' : f.value])), [fields]);
  const byKey = useMemo(() => Object.fromEntries(fields.map((f) => [f.key, f])), [fields]);
  const [vals, setVals] = useState(init);
  const [clear, setClear] = useState(false);
  const [err, setErr] = useState({});
  const [pw, setPw] = useState('');
  const set = (k, v) => { setVals((o) => ({ ...o, [k]: v })); setErr((o) => ({ ...o, [k]: '' })); };
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    const values = {};
    for (const f of fields) {
      if (f.secret) { if (clear) values[f.key] = ''; else if (vals[f.key]) values[f.key] = vals[f.key]; }
      else if (String(vals[f.key] ?? '') !== String(init[f.key] ?? '')) values[f.key] = vals[f.key];
    }
    setErr({});
    let r;
    try { r = await api('/api/platform/scale/config', 'PUT', { password: pw, values }); } catch (x) { setErr({ [x.field || 'password']: x.message }); throw x; }
    setPw(''); setClear(false);
    toast(r.changed.length ? `Đã lưu ${r.changed.length} mục. Giới hạn tốc độ và Redis có hiệu lực ngay; số tiến trình có hiệu lực khi khởi động lại.` : 'Không có gì thay đổi');
    onSaved();
  });
  const [restart, restarting] = useAction(async () => {
    if (!pw) { setErr({ password: 'Nhập mật khẩu của bạn để xác nhận' }); return; }
    if (!(await confirmBox('Thay lần lượt từng tiến trình bằng tiến trình mới, không rớt yêu cầu. Áp dụng luôn số tiến trình đã lưu. Tiếp tục?', { okText: 'Khởi động lại' }))) return;
    try { await api('/api/platform/scale/restart', 'POST', { password: pw }); } catch (x) { setErr({ password: x.message }); throw x; }
    setPw('');
    toast('Đang khởi động lại cuốn chiếu. Vài giây nữa bấm "Làm mới" để xem tiến trình mới.');
  });
  const field = (k, input) => {
    const f = byKey[k];
    return <Field key={k} label={<>{f.label} {f.source && <Tag tone={f.source === 'ui' ? 'ok' : undefined}>{SOURCE[f.source]}</Tag>}</>} error={err[k]} hint={f.hint || undefined}>{input(f)}</Field>;
  };
  const text = (f) => <input name={f.key} type="text" maxLength={f.max || 200} disabled={!canEdit} value={vals[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />;
  const number = (f) => <input name={f.key} type="number" min="1" disabled={!canEdit} value={vals[f.key] ?? ''} placeholder="Mặc định" onChange={(e) => set(f.key, e.target.value)} />;
  const select = (f) => (
    <select name={f.key} disabled={!canEdit} value={vals[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}>
      <option value="">(mặc định)</option>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
  const secret = (f) => (
    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <input name={f.key} type="password" autoComplete="new-password" maxLength={f.max || 400} disabled={!canEdit || clear}
        placeholder={f.set ? '•••••• đã đặt, để trống = giữ nguyên' : 'Chưa đặt (không dùng Redis)'} value={vals[f.key]} onChange={(e) => set(f.key, e.target.value)} />
      {canEdit && f.source === 'ui' && <Button type="button" variant="ghost" data-a="clear-redis" onClick={(e) => { e.preventDefault(); setClear((v) => !v); }}>{clear ? 'Giữ lại' : 'Xóa'}</Button>}
    </span>
  );
  return (
    <form onSubmit={save} noValidate data-form="scale-config">
      {!canEdit && <p className="muted">Chỉ tài khoản toàn quyền sửa được các mục này. Tài khoản quản lý chỉ xem.</p>}
      <h4 style={{ margin: '4px 0' }}>Số tiến trình</h4>
      <FormGrid>{field('WORKERS', text)}</FormGrid>
      <p className="muted">Thay đổi có hiệu lực <b>khi khởi động lại</b> máy chủ{status.mode.can_restart ? ' (hoặc bấm "Khởi động lại cuốn chiếu" bên dưới, không rớt yêu cầu)' : ''}. Từ một tiến trình lên nhiều tiến trình cần khởi động lại cả máy chủ một lần.</p>
      <h4 style={{ margin: '10px 0 4px' }}>Redis (không bắt buộc)</h4>
      <FormGrid>{field('REDIS_URL', secret)}</FormGrid>
      <h4 style={{ margin: '10px 0 4px' }}>Giới hạn tốc độ ở cổng vào</h4>
      <FormGrid>
        {field('RL_MODE', select)}
        {field('RL_AUTH', number)}
        {field('RL_FORM', number)}
        {field('RL_API', number)}
        {field('RL_ALLOW', text)}
      </FormGrid>
      {canEdit && (
        <>
          <FormGrid>
            <Field label="Mật khẩu của bạn (để xác nhận)" error={err.password}>
              <input name="password" type="password" autoComplete="current-password" maxLength={200} value={pw} onChange={(e) => setPw(e.target.value)} />
            </Field>
          </FormGrid>
          <div className="toolbar" style={{ marginTop: 10 }}>
            <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cấu hình</Button>
            <Button type="button" variant="ghost" icon="refresh" data-a="restart" disabled={!status.mode.can_restart} busy={restarting} onClick={restart}
              title={status.mode.can_restart ? undefined : 'Chỉ dùng khi đang chạy từ 2 tiến trình (WORKERS=2...)'}>Khởi động lại cuốn chiếu</Button>
          </div>
        </>
      )}
    </form>
  );
}

export default function ScaleCard() {
  const st = useApi('/api/platform/scale/status');
  const cfg = useApi('/api/platform/scale/config');
  const reload = () => { st.reload(); cfg.reload(); };
  return (
    <Card title="Nhiều tiến trình, Redis, giới hạn tốc độ" icon="database" id="scale-card" actions={<Button variant="ghost" icon="refresh" onClick={reload}>Làm mới</Button>}>
      <div data-card="scale">
        <p className="muted">Chạy nhiều tiến trình cho một máy chủ, dùng Redis (tùy chọn) và chặn bớt yêu cầu dồn dập từ một địa chỉ. Mặc định: một tiến trình, không Redis. Hướng dẫn: Hướng dẫn &gt; Nhiều tiến trình, Redis và giới hạn tốc độ.</p>
        <Async state={st}>
          {(d) => (
            <>
              <h4 style={{ margin: '8px 0 4px' }}>Tiến trình</h4>
              <Processes d={d} />
              <h4 style={{ margin: '12px 0 4px' }}>Redis</h4>
              <RedisInfo r={d.redis} />
              <h4 style={{ margin: '12px 0 4px' }}>Giới hạn tốc độ</h4>
              <RateInfo rt={d.rate} />
              <div style={{ marginTop: 14 }}>
                <Async state={cfg}>{(c) => <Form key={JSON.stringify(c.fields.map((f) => [f.value, f.source, f.set]))} fields={c.fields} status={d} onSaved={reload} />}</Async>
              </div>
            </>
          )}
        </Async>
      </div>
    </Card>
  );
}
