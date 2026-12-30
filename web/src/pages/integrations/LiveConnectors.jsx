// Kết nối thật do chủ phòng khám tự cài đặt. Lưu trong DB, áp dụng ngay, không cần restart.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { Button, Card, Field, FormGrid, Icon, Tag, confirmBox, toast } from '../../ui/index.js';

const STATUS = {
  unconfigured: ['Chưa cấu hình', 'warn'], draft: ['Chưa kiểm tra', 'warn'], connected: ['Đã kết nối', 'ok'],
  auth_error: ['Lỗi xác thực', 'bad'], error: ['Lỗi kết nối', 'bad'], disabled: ['Đang tắt', ''],
};
const tone = (s) => STATUS[s]?.[1] || '';
const label = (s) => STATUS[s]?.[0] || s;

function jsonText(v) {
  try { return JSON.stringify(v ?? {}, null, 2); } catch { return '{}'; }
}

function Connector({ item, onChanged }) {
  const [enabled, setEnabled] = useState(!!item.enabled);
  const [config, setConfig] = useState(item.config || {});
  const [secrets, setSecrets] = useState({});
  const [jsonRaw, setJsonRaw] = useState({});
  useEffect(() => {
    setEnabled(!!item.enabled);
    setConfig(item.config || {});
    setSecrets({});
    setJsonRaw({});
  }, [item]);

  const val = (k) => config[k] ?? '';
  const setVal = (k, v) => setConfig((c) => ({ ...c, [k]: v }));
  const preset = item.provider_presets?.[config.provider] || null;
  function applyPreset() {
    if (!preset?.defaults) return;
    const d = preset.defaults;
    setConfig((c) => ({
      ...c,
      ...d,
      base_url: c.base_url || d.base_url || '',
      action_paths: { ...(d.action_paths || {}) },
    }));
    if (d.action_paths) setJsonRaw((x) => ({ ...x, action_paths: jsonText(d.action_paths) }));
    toast(`Đã điền cấu hình mẫu cho ${preset.label}`);
  }

  function readConfig() {
    const out = { ...config };
    for (const f of item.fields || []) {
      if (f.type !== 'json') continue;
      const text = jsonRaw[f.key] ?? jsonText(out[f.key]);
      try { out[f.key] = JSON.parse(text || '{}'); }
      catch { throw new Error(`Ô "${f.label}" phải là JSON hợp lệ`); }
    }
    if (out.timeout_ms !== undefined) out.timeout_ms = Number(out.timeout_ms) || 8000;
    return out;
  }

  const [saveTest, busy] = useAction(async () => {
    let cfg;
    try { cfg = readConfig(); } catch (e) { toast(e.message, true); return; }
    await api(`/api/adm/integration-connections/${item.kind}`, 'PUT', { enabled, config: cfg, secrets });
    const t = await api(`/api/adm/integration-connections/${item.kind}/test`, 'POST');
    toast(t.ok ? `${item.label}: kết nối thành công` : `${item.label}: ${t.message}`, !t.ok);
    onChanged();
  });
  const [sendTest, sending] = useAction(async () => {
    await api(`/api/adm/integration-connections/${item.kind}/send-test`, 'POST');
    toast('Đã gửi dữ liệu kiểm tra, không có thông tin bệnh nhân');
  });
  const [clearSecret, clearing] = useAction(async () => {
    if (!(await confirmBox('Xóa toàn bộ thông tin bí mật và tắt kết nối này?', { danger: true, okText: 'Xóa bí mật' }))) return;
    await api(`/api/adm/integration-connections/${item.kind}/secret`, 'DELETE');
    toast('Đã xóa bí mật');
    onChanged();
  });

  return (
    <Card title={item.label}>
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <div>
          <Tag tone={tone(item.status)}>{label(item.status)}</Tag>
          {item.last_test_at && <span className="muted"> Kiểm tra: {item.last_test_at}</span>}
        </div>
        <label className="inline"><input type="checkbox" style={{ width: 'auto' }} checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Bật kết nối</label>
      </div>
      <p className="muted">{item.description}</p>
      {preset && (
        <div className="toolbar" style={{ justifyContent: 'space-between' }}>
          <span className="muted">{preset.hint}</span>
          <Button variant="ghost" icon="settings" onClick={applyPreset}>Điền cấu hình mẫu</Button>
        </div>
      )}
      <FormGrid>
        {(item.fields || []).map((f) => (
          <Field key={f.key} label={f.label}>
            {f.type === 'checkbox' ? (
              <label className="inline"><input type="checkbox" style={{ width: 'auto' }} checked={!!val(f.key)} onChange={(e) => setVal(f.key, e.target.checked)} /> Bật</label>
            ) : f.type === 'select' ? (
              <select value={val(f.key)} onChange={(e) => setVal(f.key, e.target.value)}>
                {(f.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === 'textarea' || f.type === 'json' ? (
              <textarea rows={f.type === 'json' ? 4 : 3} value={f.type === 'json' ? (jsonRaw[f.key] ?? jsonText(val(f.key))) : val(f.key)}
                placeholder={f.placeholder || ''} onChange={(e) => (f.type === 'json' ? setJsonRaw((x) => ({ ...x, [f.key]: e.target.value })) : setVal(f.key, e.target.value))} />
            ) : (
              <input type={f.type === 'number' ? 'number' : 'text'} value={val(f.key)} placeholder={f.placeholder || ''} onChange={(e) => setVal(f.key, e.target.value)} />
            )}
          </Field>
        ))}
      </FormGrid>
      <h3>Thông tin bí mật</h3>
      <p className="muted">{item.has_secret ? 'Đã lưu bí mật. Để trống nếu không đổi.' : 'Chưa lưu bí mật.'}</p>
      <FormGrid>
        {(item.secret_fields || []).map((f) => (
          <Field key={f.key} label={f.label}>
            {f.type === 'textarea' ? (
              <textarea rows={3} value={secrets[f.key] ?? ''} autoComplete="off" onChange={(e) => setSecrets((s) => ({ ...s, [f.key]: e.target.value }))} />
            ) : (
              <input type={f.type === 'password' ? 'password' : 'text'} value={secrets[f.key] ?? ''} autoComplete="off" onChange={(e) => setSecrets((s) => ({ ...s, [f.key]: e.target.value }))} />
            )}
          </Field>
        ))}
      </FormGrid>
      {item.last_error && <p><Tag tone="bad">Lỗi</Tag> {item.last_error}</p>}
      <p className="muted">{item.help}</p>
      <div className="toolbar">
        <Button variant="pri" icon="save" busy={busy} onClick={saveTest}>Lưu &amp; kiểm tra ngay</Button>
        <Button variant="ghost" icon="upload" busy={sending} disabled={!item.enabled} onClick={sendTest}>Gửi dữ liệu kiểm tra</Button>
        <Button variant="danger" icon="x" busy={clearing} disabled={!item.has_secret} onClick={clearSecret}>Xóa bí mật</Button>
      </div>
    </Card>
  );
}

export default function LiveConnectors() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  async function load() {
    setLoading(true);
    try { setItems(await api('/api/adm/integration-connections')); setError(null); }
    catch (e) { setError(e); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  return (
    <div>
      <Card title="Kết nối thật">
        <p>Chủ phòng khám tự nhập tài khoản và địa chỉ API. Cài đặt lưu trong dữ liệu phòng khám, áp dụng ngay sau khi lưu.</p>
        <p className="muted">Cần tài liệu API và tài khoản của đơn vị tiếp nhận. Không nhập thông tin bệnh nhân để thử.</p>
        <Button variant="ghost" icon="refresh" busy={loading} onClick={load}>Làm mới</Button>
      </Card>
      {error && <Card><Icon name="lock" /> {error.message || 'Không tải được cấu hình kết nối.'}</Card>}
      {!loading && items.map((x) => <Connector key={`${x.kind}-${x.last_test_at || ''}-${x.has_secret}`} item={x} onChanged={load} />)}
    </div>
  );
}