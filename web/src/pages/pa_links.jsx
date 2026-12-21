// Liên kết app bệnh nhân (tiếp tân, quản lý): yêu cầu liên kết đã gửi (chờ bệnh nhân đồng ý) và các liên kết gần đây.
// Gửi yêu cầu/in phiếu/hủy liên kết thao tác ở trang Bệnh nhân (khung "Liên kết tài khoản app"); trang này để theo dõi.
// API: GET /api/pa-link/overview, POST /api/pa-link/requests/:id/cancel, POST /api/pa-link/patients/:id/unlink (quản lý).
import { api } from '../lib/api.js';
import { useAction, useApi, useInterval } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Table, Tag, promptBox, toast } from '../ui/index.js';
import { dtLocal } from '../patient/lk/util.js';

const KIND = { code: 'Mã của tôi', phone: 'SĐT' };
const RSTATUS = { pending: ['Đang chờ', 'warn'], approved: ['Đã đồng ý', 'ok'], rejected: ['Bệnh nhân từ chối', 'bad'], expired: ['Hết hạn', undefined], cancelled: ['Đã hủy', undefined] };
const METHOD = { claim: 'Tự nhận bằng mã', staff: 'Nhân viên đồng bộ', booking: 'Từ lịch đặt trên app' };

export default function PaLinks() {
  const { go } = useSession();
  const st = useApi('/api/pa-link/overview');
  useInterval(() => { if (st.data?.requests?.some((r) => r.status === 'pending')) st.reload(); }, 10000);
  const [cancel, cancelling] = useAction((id) => api(`/api/pa-link/requests/${id}/cancel`, 'POST', {}), { ok: 'Đã hủy yêu cầu', after: st.reload });
  const unlink = async (l) => {
    const reason = await promptBox(`Lý do hủy liên kết của ${l.patient_code} (ghi nhật ký). Bệnh án vẫn được giữ:`, { required: true });
    if (!reason) return;
    try { await api(`/api/pa-link/patients/${l.patient_id}/unlink`, 'POST', { reason }); toast('Đã hủy liên kết'); st.reload(); } catch { /* đã có thông báo lỗi */ }
  };
  const who = (r) => (
    <Button variant="ghost" onClick={() => go('patients', { q: r.patient_code })} title="Mở trang Bệnh nhân">{r.patient_code} · {r.patient_name}</Button>
  );
  return (
    <div data-page="pa_links">
      <p className="muted">Bệnh nhân tự nhận hồ sơ bằng phiếu in có mã QR, hoặc nhân viên gửi yêu cầu khi bệnh nhân đưa "Mã của tôi". Thao tác ở trang Bệnh nhân, khung "Liên kết tài khoản app bệnh nhân".</p>
      <Async state={st}>
        {(d) => (
          <>
            <Card title="Yêu cầu liên kết đã gửi" icon="inbox" actions={<Button variant="ghost" icon="refresh" onClick={st.reload}>Làm mới</Button>}>
              <Table rows={d.requests} empty={<Empty icon="inbox" text="Chưa có yêu cầu nào" />} columns={[
                { key: 'patient', label: 'Bệnh nhân', render: who },
                { key: 'kind', label: 'Cách', render: (r) => KIND[r.kind] || r.kind },
                { key: 'status', label: 'Trạng thái', render: (r) => { const [t, tone] = RSTATUS[r.status] || [r.status]; return <Tag tone={tone}>{t}</Tag>; } },
                { key: 'id_checked', label: 'Đối chiếu giấy tờ', render: (r) => (r.id_checked ? 'Đã đối chiếu' : '—') },
                { key: 'staff_name', label: 'Người gửi' },
                { key: 'created_at', label: 'Gửi lúc', render: (r) => dtLocal(r.created_at) },
                { key: 'act', label: '', render: (r) => (r.status === 'pending' ? <Button variant="ghost" busy={cancelling} onClick={() => cancel(r.id)}>Hủy yêu cầu</Button> : null) },
              ]} />
            </Card>
            <Card title="Liên kết gần đây" icon="link">
              <Table rows={d.links} empty={<Empty icon="link" text="Chưa có liên kết nào" />} columns={[
                { key: 'patient', label: 'Bệnh nhân', render: who },
                { key: 'profile_hint', label: 'Hồ sơ app' },
                { key: 'method', label: 'Cách liên kết', render: (l) => METHOD[l.method] || l.method },
                { key: 'level', label: 'Mức xác minh', render: (l) => <Tag tone={l.level === 'M1' ? 'ok' : undefined}>{l.level === 'M1' ? 'M1 · đã đối chiếu giấy tờ' : 'M0 · đã xác minh SĐT'}</Tag> },
                { key: 'status', label: 'Trạng thái', render: (l) => (l.status === 'active' ? <Tag tone="ok">Đang liên kết</Tag> : <Tag tone="bad">Đã hủy{l.revoke_reason ? `: ${l.revoke_reason}` : ''}</Tag>) },
                { key: 'created_at', label: 'Lúc', render: (l) => dtLocal(l.created_at) },
                { key: 'act', label: '', render: (l) => (d.can_unlink && l.status === 'active' ? <Button variant="danger" onClick={() => unlink(l)}>Hủy liên kết</Button> : null) },
              ]} />
            </Card>
          </>
        )}
      </Async>
    </div>
  );
}
