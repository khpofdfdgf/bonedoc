// Duyệt thao tác AI: danh sách chờ duyệt, đối chiếu dữ liệu cũ/mới, duyệt hoặc từ chối.
// API: modules/ai-agent.js (/api/ai/agent/pending, /compare/:id, approve, reject).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { date } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import {
  Async, Button, Card, Field, Modal, Muted, Select, Stat, Stats, Table, Tag, Toolbar,
  confirmBox, promptBox,
} from '../ui/index.js';

const STATUS = {
  pending_approval: ['warn', 'Chờ duyệt'],
  auto_approved: ['ok', 'Tự động duyệt'],
  approved: ['ok', 'Đã duyệt'],
  executed: ['ok', 'Đã thực hiện'],
  rejected: ['bad', 'Đã từ chối'],
};

const RISK = {
  low: [undefined, 'Thấp'],
  medium: ['warn', 'Trung bình'],
  high: ['bad', 'Cao'],
};

const TYPE = {
  create: 'Tạo mới',
  update: 'Cập nhật',
  delete: 'Xóa',
  read: 'Đọc dữ liệu',
  navigate: 'Mở trang',
  system: 'Hệ thống',
};

const TARGET = {
  clinical_note: 'Ghi chú lâm sàng',
  prescription: 'Đơn thuốc',
  knowledge: 'Tri thức',
  patient: 'Bệnh nhân',
  system: 'Hệ thống',
};

const STATUS_OPTIONS = [
  ['pending_approval', 'Chờ duyệt'],
  ['auto_approved', 'Tự động duyệt'],
  ['approved', 'Đã duyệt'],
  ['executed', 'Đã thực hiện'],
  ['rejected', 'Đã từ chối'],
];

function RiskTag({ risk }) {
  const [tone, label] = RISK[risk] || [undefined, risk || 'Không rõ'];
  return <Tag tone={tone}>{label}</Tag>;
}

function StatusTag({ status }) {
  const [tone, label] = STATUS[status] || [undefined, status || 'Không rõ'];
  return <Tag tone={tone}>{label}</Tag>;
}

const text = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
};

function DataBlock({ title, value }) {
  return (
    <div>
      <h4 style={{ margin: '0 0 8px' }}>{title}</h4>
      <pre style={{
        margin: 0,
        padding: 12,
        minHeight: 80,
        maxHeight: 320,
        overflow: 'auto',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        background: 'var(--soft, #f5f7fa)',
        borderRadius: 8,
        font: 'inherit',
        fontSize: 13,
      }}>{text(value)}</pre>
    </div>
  );
}

function Comparison({ data, onApprove, onReject, approving, rejecting }) {
  const action = data.action || {};
  const comparison = data.comparison;
  const changes = comparison ? [
    ...(comparison.changed_fields || []).map((x) => ({ ...x, kind: 'Đổi' })),
    ...(comparison.added_fields || []).map((x) => ({ field: x.field, old_value: undefined, new_value: x.new_value, kind: 'Thêm' })),
    ...(comparison.removed_fields || []).map((x) => ({ field: x.field, old_value: x.old_value, new_value: undefined, kind: 'Bỏ' })),
  ] : [];

  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <b>{action.description || action.tool || 'Thao tác AI'}</b>
        <div className="muted">
          {TYPE[action.type] || action.type || '—'} · {TARGET[action.target_type] || action.target_type || '—'}
          {action.target_id ? ` #${action.target_id}` : ''} · {action.tool}
        </div>
        <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <RiskTag risk={action.risk_level} />
          <StatusTag status={action.status} />
          <Tag>{date(action.created_at)}</Tag>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
        <DataBlock title="Dữ liệu hiện tại" value={data.old_data} />
        <DataBlock title="Dữ liệu AI đề nghị" value={data.new_data} />
      </div>

      {comparison && (
        <Card title="Các trường thay đổi" icon="edit">
          <Table
            rows={changes}
            rowKey={(x, i) => `${x.kind}-${x.field}-${i}`}
            empty="Không có trường nào thay đổi"
            emptyIcon="check"
            columns={[
              { key: 'kind', label: 'Loại', render: (x) => <Tag tone={x.kind === 'Bỏ' ? 'bad' : x.kind === 'Thêm' ? 'ok' : 'warn'}>{x.kind}</Tag> },
              { key: 'field', label: 'Trường', render: (x) => <code>{x.field}</code> },
              { key: 'old_value', label: 'Giá trị cũ', render: (x) => <span style={{ whiteSpace: 'pre-wrap' }}>{text(x.old_value)}</span> },
              { key: 'new_value', label: 'Giá trị mới', render: (x) => <span style={{ whiteSpace: 'pre-wrap' }}>{text(x.new_value)}</span> },
            ]}
          />
        </Card>
      )}

      <Muted>
        Kiểm tra dữ liệu trước khi duyệt. Duyệt xong, hệ thống thực hiện thao tác ngay và ghi nhật ký.
      </Muted>
      <Toolbar>
        {data.can_approve && (
          <Button variant="pri" icon="check" busy={approving} data-a="approve-ai-action" onClick={() => onApprove(action.id)}>
            Duyệt và thực hiện
          </Button>
        )}
        {data.can_reject && (
          <Button variant="danger" icon="x" busy={rejecting} data-a="reject-ai-action" onClick={() => onReject(action.id)}>
            Từ chối
          </Button>
        )}
      </Toolbar>
    </>
  );
}

function CompareDialog({ id, onClose, onApprove, onReject, approving, rejecting }) {
  const st = useApi(`/api/ai/agent/compare/${id}`);
  return (
    <Modal
      open
      size="wide"
      icon="eye"
      title={`Đối chiếu thao tác AI #${id}`}
      onClose={onClose}
      footer={<Button onClick={onClose} disabled={approving || rejecting}>Đóng</Button>}
    >
      <Async state={st}>
        {(data) => (
          <Comparison
            data={data}
            onApprove={onApprove}
            onReject={onReject}
            approving={approving}
            rejecting={rejecting}
          />
        )}
      </Async>
    </Modal>
  );
}

export default function AiApprovals() {
  const [status, setStatus] = useState('pending_approval');
  const [risk, setRisk] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const st = useApi(`/api/ai/agent/pending?status=${encodeURIComponent(status)}&limit=100`);

  const [approve, approving] = useAction(
    async (id) => api(`/api/ai/agent/pending/${id}/approve`, 'POST', {}),
    { ok: 'Đã duyệt và thực hiện thao tác AI', after: () => { setSelected(null); st.reload(); } },
  );
  const [reject, rejecting] = useAction(
    async ({ id, reason }) => api(`/api/ai/agent/pending/${id}/reject`, 'POST', { reason }),
    { ok: 'Đã từ chối thao tác AI', after: () => { setSelected(null); st.reload(); } },
  );

  const askApprove = async (id) => {
    const ok = await confirmBox(
      'Duyệt thao tác này? Hệ thống sẽ thực hiện thay đổi dữ liệu ngay sau khi duyệt.',
      { title: 'Duyệt thao tác AI', okText: 'Duyệt và thực hiện' },
    );
    if (ok) approve(id);
  };

  const askReject = async (id) => {
    const reason = await promptBox('Nêu lý do để người yêu cầu biết vì sao thao tác bị từ chối.', {
      title: 'Từ chối thao tác AI',
      label: 'Lý do từ chối',
      required: true,
      multiline: true,
      okText: 'Từ chối',
    });
    if (reason) reject({ id, reason });
  };

  return (
    <div>
      <Card title="Bộ lọc" icon="filter">
        <Toolbar>
          <Field label="Trạng thái">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_OPTIONS} />
          </Field>
          <Field label="Mức rủi ro">
            <Select
              value={risk}
              onChange={(e) => setRisk(e.target.value)}
              options={[['', 'Tất cả'], ['high', 'Cao'], ['medium', 'Trung bình'], ['low', 'Thấp']]}
            />
          </Field>
          <Field label="Tìm thao tác">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Người yêu cầu, mô tả, công cụ"
              aria-label="Tìm thao tác AI"
            />
          </Field>
          <Button variant="ghost" icon="refresh" onClick={st.reload}>Tải lại</Button>
        </Toolbar>
      </Card>

      <Async state={st}>
        {(data) => {
          const all = data.items || [];
          const q = query.trim().toLowerCase();
          const rows = all.filter((x) => {
            if (risk && x.risk_level !== risk) return false;
            return !q || `${x.username || ''} ${x.description || ''} ${x.tool || ''}`.toLowerCase().includes(q);
          });
          return (
            <>
              <Stats>
                <Stat label="Tổng theo trạng thái" value={data.total ?? all.length} icon="log" />
                <Stat label="Đang hiển thị" value={rows.length} icon="filter" />
                <Stat label="Rủi ro cao" value={all.filter((x) => x.risk_level === 'high').length} icon="alert-triangle" />
                <Stat label="Người yêu cầu" value={new Set(all.map((x) => x.username)).size} icon="users" />
              </Stats>
              <Card title="Thao tác AI" icon="check">
                <Muted>
                  Bấm “Xem” để đối chiếu dữ liệu hiện tại với dữ liệu AI đề nghị. Chỉ thao tác đang chờ duyệt mới có thể duyệt hoặc từ chối.
                </Muted>
                <Table
                  rows={rows}
                  rowKey="id"
                  empty={status === 'pending_approval' ? 'Không có thao tác nào chờ duyệt' : 'Không có thao tác ở trạng thái này'}
                  emptyIcon="check"
                  caption="Danh sách thao tác AI"
                  columns={[
                    { key: 'created_at', label: 'Thời gian', render: (x) => date(x.created_at) },
                    {
                      key: 'username', label: 'Người yêu cầu', render: (x) => (
                        <>
                          <b>{x.username || '—'}</b>
                          <div className="muted">{(x.user_roles || []).join(', ')}</div>
                        </>
                      ),
                    },
                    {
                      key: 'description', label: 'Thao tác', render: (x) => (
                        <>
                          <b>{x.description || x.tool || 'Thao tác AI'}</b>
                          <div className="muted">
                            {TYPE[x.type] || x.type || '—'} · {TARGET[x.target_type] || x.target_type || '—'}
                            {x.target_id ? ` #${x.target_id}` : ''}
                          </div>
                        </>
                      ),
                    },
                    { key: 'risk_level', label: 'Rủi ro', render: (x) => <RiskTag risk={x.risk_level} /> },
                    { key: 'status', label: 'Trạng thái', render: (x) => <StatusTag status={x.status} /> },
                    {
                      key: 'actions', label: '', render: (x) => (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <Button variant="ghost" icon="eye" data-a="view-ai-action" onClick={() => setSelected(x.id)}>Xem</Button>
                          {x.status === 'pending_approval' && (
                            <>
                              <Button variant="pri" icon="check" busy={approving} onClick={() => askApprove(x.id)}>Duyệt</Button>
                              <Button variant="danger" icon="x" busy={rejecting} onClick={() => askReject(x.id)}>Từ chối</Button>
                            </>
                          )}
                        </div>
                      ),
                    },
                  ]}
                />
                {(data.total ?? 0) > all.length && (
                  <Muted>Đang hiển thị {all.length}/{data.total} thao tác. Thu hẹp trạng thái hoặc bộ lọc để xem tiếp.</Muted>
                )}
              </Card>
            </>
          );
        }}
      </Async>

      {selected !== null && (
        <CompareDialog
          id={selected}
          onClose={() => setSelected(null)}
          onApprove={askApprove}
          onReject={askReject}
          approving={approving}
          rejecting={rejecting}
        />
      )}
    </div>
  );
}
