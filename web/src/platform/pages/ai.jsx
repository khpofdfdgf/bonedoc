// Quản trị AI & RAG: nhà cung cấp (xoay vòng khóa), cài đặt, tri thức y khoa dùng chung, token MCP.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Muted, Select, Table, Tag, Toolbar, confirmBox, toast } from '../../ui/index.js';

const PROVIDER_OPTIONS = { gemini: 'Google Gemini', groq: 'Groq', openai: 'OpenAI (ChatGPT)', xai: 'xAI (Grok)', mock: 'Mô phỏng (thử, không gửi ra ngoài)' };
const DEFAULT_MODEL = { gemini: 'gemini-3.5-flash-lite', groq: 'llama-3.3-70b-versatile', openai: 'gpt-4o-mini', xai: 'grok-3-mini', mock: 'mock' };

function Status({ s }) {
  return (
    <Card title="Trạng thái AI" icon="message" id="ai-status">
      <p>{s.live ? <Tag tone="ok">Có nhà cung cấp thật</Tag> : <Tag tone="warn">Chưa có khóa thật</Tag>}
        {' '}Tri thức: <b>{s.knowledge.total}</b> tài liệu ({s.knowledge.global} dùng chung) · Token MCP: <b>{s.mcp_tokens}</b></p>
      <p className="muted">AI chỉ trả lời trong quyền người dùng. Việc ghi dữ liệu luôn cần xác nhận.</p>
    </Card>
  );
}

function Providers({ list, reload }) {
  const [add, adding] = useAction(async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const b = formData(form);
    if (!b.model) b.model = DEFAULT_MODEL[b.provider];
    await api('/api/platform/ai/providers', 'POST', b);
    form.reset();
    toast('Đã thêm nhà cung cấp');
    reload();
  });
  const [toggle] = useAction(async (p) => { await api('/api/platform/ai/providers/' + p.id, 'PUT', { enabled: p.enabled ? 0 : 1 }); reload(); });
  const [remove] = useAction(async (p) => {
    if (!(await confirmBox(`Xóa khóa ${p.label || p.provider}?`, { danger: true, okText: 'Xóa' }))) return;
    await api('/api/platform/ai/providers/' + p.id, 'DELETE');
    reload();
  });
  return (
    <Card title="Nhà cung cấp và khóa" icon="key">
      <div data-card="ai-providers">
        <Muted>Thêm nhiều khóa để xoay vòng. Khóa lỗi hoặc quá hạn mức sẽ tạm nghỉ.</Muted>
        <Async state={list}>{(d) => (
          <>
            <Table rows={[...d.env.map((x) => ({ ...x, env: true })), ...d.items]} rowKey="id" empty={<span className="muted">Chưa có nhà cung cấp</span>} columns={[
              { key: 'provider', label: 'Nhà cung cấp', render: (p) => <><b>{PROVIDER_OPTIONS[p.provider] || p.provider}</b>{p.env && <> <Tag>Biến môi trường</Tag></>}</> },
              { key: 'model', label: 'Model', render: (p) => <code>{p.model}</code> },
              { key: 'key', label: 'Khóa', render: (p) => (p.provider === 'mock' ? <Tag>Mô phỏng</Tag> : p.has_key || p.env ? <Tag tone="ok">Đã có</Tag> : <Tag tone="bad">Thiếu</Tag>) },
              { key: 'enabled', label: 'Bật', render: (p) => (p.env ? '-' : <input type="checkbox" checked={!!p.enabled} onChange={() => toggle(p)} aria-label="Bật nhà cung cấp" />) },
              { key: 'act', label: '', render: (p) => (p.env ? null : <Button variant="ghost" icon="trash" onClick={() => remove(p)}>Xóa</Button>) },
            ]} />
            <form onSubmit={add} data-form="ai-provider">
              <FormGrid>
                <Field label="Nhà cung cấp"><Select name="provider" options={PROVIDER_OPTIONS} defaultValue="gemini" /></Field>
                <Field label="Tên gợi nhớ"><input name="label" maxLength={80} placeholder="Gemini phòng khám" /></Field>
                <Field label="API key"><input name="api_key" type="password" autoComplete="off" /></Field>
                <Field label="Model"><input name="model" maxLength={100} placeholder={DEFAULT_MODEL.gemini} /></Field>
                <Field label="Địa chỉ API (nếu khác mặc định)"><input name="base_url" maxLength={300} placeholder="https://..." /></Field>
              </FormGrid>
              <Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm khóa</Button>
            </form>
          </>
        )}</Async>
      </div>
    </Card>
  );
}

function Settings({ s, reload }) {
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    await api('/api/platform/ai/settings', 'PUT', {
      internet_enabled: f.elements.internet_enabled.checked,
      patient_context: f.elements.patient_context.checked,
      staff_daily_max: Number(f.elements.staff_daily_max.value),
      patient_daily_max: Number(f.elements.patient_daily_max.value),
      system_prompt: f.elements.system_prompt.value,
    });
    toast('Đã lưu cài đặt AI');
    reload();
  });
  return (
    <Card title="Cài đặt AI" icon="settings">
      <form onSubmit={save} data-form="ai-settings">
        <FormGrid>
          <Field label="Lượt mỗi nhân viên mỗi ngày"><input name="staff_daily_max" type="number" min="1" defaultValue={s.staff_daily_max} /></Field>
          <Field label="Lượt mỗi bệnh nhân mỗi ngày"><input name="patient_daily_max" type="number" min="1" defaultValue={s.patient_daily_max} /></Field>
        </FormGrid>
        <label className="check"><input type="checkbox" name="internet_enabled" defaultChecked={s.internet_enabled} /> Cho AI tìm internet</label>
        <label className="check"><input type="checkbox" name="patient_context" defaultChecked={s.patient_context} /> Cho AI đọc dữ liệu bệnh nhân trong quyền</label>
        <Field label="Chỉ dẫn hệ thống"><textarea name="system_prompt" rows={7} defaultValue={s.system_prompt} /></Field>
        <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cài đặt</Button>
        <Muted>Bản free của Gemini có thể dùng nội dung để cải tiến sản phẩm. Không gửi dữ liệu nhận diện bệnh nhân.</Muted>
      </form>
    </Card>
  );
}

function Knowledge({ reload }) {
  const list = useApi('/api/platform/ai/knowledge');
  const [add, adding] = useAction(async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const b = formData(form);
    await api('/api/platform/ai/knowledge', 'POST', { ...b, scope: 'global', category: 'medical', audience: 'all' });
    form.reset();
    toast('Đã thêm tri thức dùng chung');
    list.reload(); reload();
  });
  const [remove] = useAction(async (d) => {
    if (!(await confirmBox(`Xóa tri thức “${d.title}”?`, { danger: true, okText: 'Xóa' }))) return;
    await api('/api/platform/ai/knowledge/' + d.id, 'DELETE');
    list.reload(); reload();
  });
  return (
    <Card title="Tri thức RAG" icon="database">
      <div data-card="ai-knowledge">
        <Async state={list}>{(d) => (
          <>
            <Table rows={d.items} rowKey="id" empty={<span className="muted">Chưa có tri thức</span>} columns={[
              { key: 'title', label: 'Tiêu đề' },
              { key: 'scope', label: 'Phạm vi', render: (x) => (x.scope === 'global' ? 'Toàn nền tảng' : x.tenant_code) },
              { key: 'category', label: 'Nhóm' },
              { key: 'created_by', label: 'Người thêm' },
              { key: 'act', label: '', render: (x) => <Button variant="ghost" icon="trash" onClick={() => remove(x)}>Xóa</Button> },
            ]} />
            <form onSubmit={add} data-form="ai-knowledge-add">
              <FormGrid>
                <Field label="Tiêu đề"><input name="title" required maxLength={200} /></Field>
                <Field label="Nguồn"><input name="source_name" maxLength={120} placeholder="VD: Bộ Y tế" /></Field>
                <Field label="Đường dẫn nguồn"><input name="source_url" maxLength={500} placeholder="https://..." /></Field>
              </FormGrid>
              <Field label="Nội dung"><textarea name="body" required rows={6} maxLength={200000} /></Field>
              <Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm tri thức y khoa</Button>
            </form>
          </>
        )}</Async>
      </div>
    </Card>
  );
}

function McpTokens({ reload }) {
  const list = useApi('/api/platform/ai/mcp-tokens');
  const [token, setToken] = useState(null);
  const [create, creating] = useAction(async (e) => {
    e.preventDefault();
    const b = formData(e.currentTarget);
    const r = await api('/api/platform/ai/mcp-tokens', 'POST', { label: b.label, can_write: !!b.can_write });
    setToken(r.token);
    list.reload(); reload();
  });
  const [remove] = useAction(async (t) => {
    if (!(await confirmBox('Xóa token MCP này?', { danger: true, okText: 'Xóa' }))) return;
    await api('/api/platform/ai/mcp-tokens/' + t.id, 'DELETE');
    list.reload(); reload();
  });
  return (
    <Card title="Công cụ MCP" icon="key">
      <div data-card="ai-mcp">
        <Muted>Cho trợ lý khác gọi tri thức qua <code>/api/platform/ai/mcp</code>. Công cụ: knowledge_search, knowledge_add, web_search.</Muted>
        {token && <div className="secret-box" role="alert">Token chỉ hiện một lần:<br /><code>{token}</code><br /><Button variant="ghost" icon="x" onClick={() => setToken(null)}>Đóng</Button></div>}
        <form onSubmit={create} data-form="ai-mcp-token">
          <FormGrid>
            <Field label="Tên token"><input name="label" required maxLength={80} /></Field>
          </FormGrid>
          <label className="check"><input type="checkbox" name="can_write" /> Cho thêm tri thức</label>
          <Button variant="pri" type="submit" icon="plus" busy={creating}>Tạo token MCP</Button>
        </form>
        <Async state={list}>{(d) => (
          <Table rows={d.items} rowKey="id" empty={<span className="muted">Chưa có token</span>} columns={[
            { key: 'label', label: 'Tên' },
            { key: 'can_write', label: 'Quyền', render: (t) => (t.can_write ? 'Đọc + ghi' : 'Đọc') },
            { key: 'last_used_at', label: 'Dùng lần cuối', render: (t) => t.last_used_at || 'Chưa dùng' },
            { key: 'act', label: '', render: (t) => <Button variant="ghost" icon="trash" onClick={() => remove(t)}>Xóa</Button> },
          ]} />
        )}</Async>
      </div>
    </Card>
  );
}

export default function Ai() {
  const st = useApi('/api/platform/ai/status');
  const providers = useApi('/api/platform/ai/providers');
  const reload = () => { st.reload(); providers.reload(); };
  return (
    <div id="ai-tab">
      <Async state={st}>{s => <><Status s={s} /><Settings s={s.settings} reload={reload} /></>}</Async>
      <Providers list={providers} reload={reload} />
      <Knowledge reload={reload} />
      <McpTokens reload={reload} />
    </div>
  );
}