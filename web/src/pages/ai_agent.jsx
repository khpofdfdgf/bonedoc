// AI Agent: chọn mức AI được tự thực hiện, xem lịch sử thao tác của chính mình.
// API: modules/ai-agent.js (/api/ai/agent/mode, /api/ai/agent/history).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { date } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { go } from '../lib/router.js';
import { useSession } from '../lib/session.js';
import {
  Async, Button, Card, Icon, Muted, Stat, Stats, Table, Tag, Toolbar,
} from '../ui/index.js';

const MODES = [
  {
    value: 'full_control',
    label: 'Toàn quyền',
    icon: 'check',
    description: 'AI ưu tiên tự thực hiện. Thao tác có yêu cầu duyệt bắt buộc vẫn phải chờ người duyệt.',
  },
  {
    value: 'ask_important',
    label: 'Hỏi việc quan trọng',
    icon: 'alert-triangle',
    description: 'Tự động với việc rủi ro thấp, trung bình; hỏi trước khi thực hiện việc rủi ro cao hoặc bắt buộc duyệt.',
  },
  {
    value: 'always_ask',
    label: 'Luôn hỏi trước',
    icon: 'lock',
    description: 'Mọi thao tác AI đều được đưa vào danh sách chờ duyệt trước khi thực hiện.',
  },
];

const RISK = {
  low: [undefined, 'Thấp'],
  medium: ['warn', 'Trung bình'],
  high: ['bad', 'Cao'],
};

const STATUS = {
  pending_approval: ['warn', 'Chờ duyệt'],
  auto_approved: ['ok', 'Tự động duyệt'],
  approved: ['ok', 'Đã duyệt'],
  executed: ['ok', 'Đã thực hiện'],
  rejected: ['bad', 'Đã từ chối'],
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

function RiskTag({ risk }) {
  const [tone, label] = RISK[risk] || [undefined, risk || 'Không rõ'];
  return <Tag tone={tone}>{label}</Tag>;
}

function StatusTag({ status }) {
  const [tone, label] = STATUS[status] || [undefined, status || 'Không rõ'];
  return <Tag tone={tone}>{label}</Tag>;
}

function ModePicker({ current, onChange, saving }) {
  return (
    <div role="radiogroup" aria-label="Chế độ điều khiển AI" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
      {MODES.map((mode) => {
        const active = current === mode.value;
        return (
          <button
            key={mode.value}
            type="button"
            role="radio"
            aria-checked={active}
            data-mode={mode.value}
            disabled={saving}
            onClick={() => { if (!active) onChange(mode.value); }}
            style={{
              display: 'block',
              width: '100%',
              height: 'auto',
              whiteSpace: 'normal',
              textAlign: 'left',
              padding: 16,
              borderRadius: 10,
              border: `2px solid ${active ? 'var(--pri, #2563eb)' : 'var(--line, #d7dce2)'}`,
              background: active ? 'var(--pri-soft, #eff6ff)' : 'var(--card, #fff)',
              color: 'inherit',
              cursor: saving ? 'wait' : 'pointer',
            }}
          >
            <span className="inline" style={{ fontWeight: 700, marginBottom: 6 }}>
              <Tag tone={active ? 'ok' : undefined}>{active ? 'Đang dùng' : 'Chọn'}</Tag>
              {' '}<Icon name={mode.icon} size={16} /> {mode.label}
            </span>
            <span className="muted" style={{ display: 'block', lineHeight: 1.5 }}>{mode.description}</span>
          </button>
        );
      })}
    </div>
  );
}

function History({ data }) {
  const items = data.items || [];
  const count = (status) => items.filter((x) => x.status === status).length;
  return (
    <>
      <Stats>
        <Stat label="Tổng thao tác" value={data.total ?? items.length} icon="log" />
        <Stat label="Chờ duyệt" value={count('pending_approval')} icon="clock" />
        <Stat label="Đã thực hiện" value={count('executed')} icon="check" />
        <Stat label="Bị từ chối" value={count('rejected')} icon="x" />
      </Stats>
      <Card title="Lịch sử thao tác của tôi" icon="log">
        <Muted>Chỉ hiển thị thao tác do tài khoản của bạn yêu cầu.</Muted>
        <Table
          rows={items}
          rowKey="id"
          empty="Chưa có thao tác AI nào"
          emptyIcon="inbox"
          caption="Lịch sử thao tác AI của tôi"
          columns={[
            { key: 'created_at', label: 'Thời gian', render: (x) => date(x.created_at) },
            {
              key: 'description', label: 'Thao tác', render: (x) => (
                <>
                  <b>{x.description || x.tool || 'Thao tác AI'}</b>
                  <div className="muted">{x.tool}</div>
                </>
              ),
            },
            {
              key: 'type', label: 'Loại', render: (x) => (
                <>
                  {TYPE[x.type] || x.type || '—'}
                  <div className="muted">{TARGET[x.target_type] || x.target_type || ''}{x.target_id ? ` #${x.target_id}` : ''}</div>
                </>
              ),
            },
            { key: 'risk_level', label: 'Rủi ro', render: (x) => <RiskTag risk={x.risk_level} /> },
            { key: 'status', label: 'Trạng thái', render: (x) => <StatusTag status={x.status} /> },
            {
              key: 'by', label: 'Người duyệt', render: (x) => (
                x.approved_by || x.rejected_by
                  ? <>{x.approved_by || x.rejected_by}{x.rejection_reason && <div className="muted">{x.rejection_reason}</div>}</>
                  : <span className="muted">—</span>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

export default function AiAgent() {
  const mode = useApi('/api/ai/agent/mode');
  const history = useApi('/api/ai/agent/history?limit=20&user_only=true');
  const { hasRole } = useSession();
  const [savingMode, setSavingMode] = useState(false);
  const canApprove = hasRole('owner') || hasRole('admin') || hasRole('manager');

  const [saveMode] = useAction(
    async (value) => {
      setSavingMode(true);
      try {
        return await api('/api/ai/agent/mode', 'POST', { mode: value });
      } finally {
        setSavingMode(false);
      }
    },
    { ok: 'Đã lưu chế độ AI', after: () => mode.reload() },
  );

  return (
    <div>
      <Card
        title="Chế độ điều khiển AI"
        icon="settings"
        actions={canApprove && <Button variant="ghost" icon="check" onClick={() => go('ai_approvals')}>Duyệt thao tác AI</Button>}
      >
        <Muted>
          Chọn mức AI được phép tự thực hiện thao tác trên dữ liệu. Cài đặt áp dụng cho tài khoản của bạn;
          thao tác ghi dữ liệu vẫn tuân theo phân quyền AI và yêu cầu xác nhận của phòng khám.
        </Muted>
        <Async state={mode}>
          {(data) => <ModePicker current={data.mode || 'ask_important'} onChange={saveMode} saving={savingMode} />}
        </Async>
      </Card>

      <Async state={history}>
        {(data) => <History data={data} />}
      </Async>

      <Toolbar>
        <Button variant="ghost" icon="refresh" onClick={() => { mode.reload(); history.reload(); }}>Tải lại</Button>
      </Toolbar>
    </div>
  );
}
