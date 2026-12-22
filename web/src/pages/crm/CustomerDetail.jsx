// Chi tiết khách hàng (hộp thoại): thẻ thành viên, điểm, đồng ý tiếp thị, ghi tương tác, dòng thời gian, sổ điểm.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date } from '../../lib/format.js';
import { Async, Button, Field, FormGrid, Modal, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox, toast } from '../../ui/index.js';
import { CONSENT_SOURCE, ConsentTag, LegalNote, TIER, TYPE } from './common.jsx';

export default function CustomerDetail({ id, onClose, canHistory, canEarn }) {
  const [type, setType] = useState('');
  const d = useApi(`/api/crm/customers/${id}`);
  const tl = useApi(`/api/crm/customers/${id}/timeline${type ? '?type=' + encodeURIComponent(type) : ''}`);
  const [history, setHistory] = useState(null);
  const [granting, setGranting] = useState(false);
  const after = () => { d.reload(); tl.reload(); };
  const [act, busy] = useAction((fn) => fn(), { after });
  const pid = d.data?.patient.id;

  const card = () => act(async () => { await api('/api/crm/members', 'POST', { patient_id: pid }); toast('Đã cấp thẻ'); });
  const withdraw = async () => {
    if (!(await confirmBox('Ghi nhận khách rút đồng ý nhận tin tiếp thị?', { danger: true, okText: 'Rút đồng ý' }))) return;
    act(async () => { await api('/api/crm/consent', 'POST', { patient_id: pid, action: 'withdraw' }); toast('Đã ghi nhận'); });
  };
  // Ghi nhận đồng ý bắt buộc có nguồn và bằng chứng (số phiếu...); máy chủ lưu kèm thời điểm và người ghi.
  const grant = (e) => {
    e.preventDefault();
    const o = formData(e.currentTarget);
    act(async () => {
      await api('/api/crm/consent', 'POST', { patient_id: pid, action: 'grant', source: o.source, evidence: o.evidence, note: o.note || undefined });
      toast('Đã ghi nhận đồng ý'); setGranting(false);
    });
  };
  const showHistory = async () => setHistory(await api(`/api/crm/consent/${pid}/history`));
  const earn = (e) => {
    e.preventDefault();
    const o = formData(e.currentTarget);
    act(async () => {
      const r = await api('/api/crm/points/earn', 'POST', { patient_id: pid, receipt_id: o.receipt_id });
      toast(`Đã cộng ${r.points_added} điểm từ phiếu thu`);
    });
  };
  const redeem = (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    act(async () => {
      const r = await api('/api/crm/points/redeem', 'POST', { patient_id: pid, points: o.points, reason: o.reason || undefined });
      toast(`Đã đổi điểm, còn ${r.balance}`);
      f.reset();
    });
  };
  const interact = (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    const b = { patient_id: pid, type: o.type, channel: o.channel || undefined, outcome: o.outcome || undefined, content: o.content };
    if (o.task_title) b.task = { title: o.task_title, due_at: o.task_due || undefined };
    act(async () => { await api('/api/crm/interactions', 'POST', b); toast('Đã lưu tương tác'); f.reset(); });
  };

  return (
    <Modal open size="wide" icon="user" title="Chi tiết khách hàng" onClose={onClose}>
      <Async state={d}>
        {(c) => (
          <div data-testid="crm-detail">
            <h3 className="inline">
              {c.patient.full_name} <small className="muted">{c.patient.code}</small>
              {c.member && <Tag tone="ok">{TIER[c.member.tier]} · {c.member.card_no}</Tag>}
            </h3>
            <Stats>
              <Stat label="Điểm" value={<span data-testid="crm-points">{c.points}</span>} icon="heart" />
              <Stat label="Tin tiếp thị" value={<ConsentTag on={c.patient.marketing_consent} />} icon="megaphone" />
              <Stat label="Nhiệm vụ quá hạn" value={tl.data ? tl.data.overdue_tasks : '…'} tone={tl.data?.overdue_tasks ? 'bad' : undefined} icon="clipboard-list" />
            </Stats>
            <Toolbar>
              {!c.member && <Button variant="pri" icon="id-card" onClick={card} disabled={busy}>Cấp thẻ thành viên</Button>}
              {c.patient.marketing_consent
                ? <Button variant="danger" icon="x" onClick={withdraw} disabled={busy}>Rút đồng ý tiếp thị</Button>
                : <Button variant="ghost" icon="check" onClick={() => setGranting(!granting)} disabled={busy}>Ghi nhận đồng ý tiếp thị</Button>}
              {canHistory && <Button variant="ghost" icon="clock" onClick={showHistory}>Lịch sử đồng ý</Button>}
            </Toolbar>
            {granting && !c.patient.marketing_consent && (
              <form onSubmit={grant} data-testid="crm-consent-form">
                <FormGrid>
                  <Field label="Nguồn đồng ý"><Select name="source" options={CONSENT_SOURCE} required /></Field>
                  <Field label="Bằng chứng (số phiếu...), tối đa 200 ký tự"><input name="evidence" maxLength={200} required placeholder="Ví dụ: phiếu số 0456" /></Field>
                  <Field label="Ghi chú"><input name="note" maxLength={300} /></Field>
                  <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="check" disabled={busy}>Lưu đồng ý</Button></div>
                </FormGrid>
              </form>
            )}
            {history && (
              <p className="muted">
                {history.length
                  ? history.map((x) => `${date(x.at)} ${x.action === 'grant' ? 'đồng ý' : 'rút đồng ý'}${x.evidence ? ` (${CONSENT_SOURCE[x.source] ?? x.source}: ${x.evidence})` : ''}`).join('; ')
                  : 'Chưa có lịch sử đồng ý được ghi'}
              </p>
            )}
            <LegalNote>Lịch sử đồng ý và rút đồng ý được lưu bất biến.</LegalNote>

            <h4>Điểm thành viên</h4>
            <Toolbar>
              {canEarn && (
                <form className="toolbar" onSubmit={earn}>
                  <Field label="Mã phiếu thu (ID)"><input name="receipt_id" type="number" min="1" required style={{ width: 130 }} /></Field>
                  <Button variant="pri" type="submit" icon="plus" disabled={busy}>Cộng điểm từ phiếu thu</Button>
                </form>
              )}
              <form className="toolbar" onSubmit={redeem}>
                <Field label="Điểm đổi"><input name="points" type="number" min="1" required style={{ width: 100 }} /></Field>
                <Field label="Lý do"><input name="reason" placeholder="Đổi điểm" /></Field>
                <Button variant="ghost" type="submit" icon="coins" disabled={busy}>Đổi điểm</Button>
              </form>
            </Toolbar>
            <p className="muted">Điểm chỉ được cộng từ phiếu thu đã thanh toán đủ, mỗi phiếu một lần; số tiền do máy chủ tính.</p>

            <h4>Ghi tương tác</h4>
            <form onSubmit={interact}>
              <FormGrid>
                <Field label="Loại"><Select name="type" options={['call', 'sms', 'zalo', 'email', 'meeting', 'note'].map((k) => [k, TYPE[k]])} /></Field>
                <Field label="Kênh"><input name="channel" placeholder="điện thoại, Zalo..." /></Field>
                <Field label="Kết quả"><input name="outcome" /></Field>
                <Field label="Nội dung" style={{ gridColumn: '1/-1' }}><textarea name="content" rows={2} required /></Field>
                <Field label="Tạo nhiệm vụ (tiêu đề)"><input name="task_title" placeholder="để trống nếu không cần" /></Field>
                <Field label="Hạn nhiệm vụ"><input name="task_due" type="datetime-local" /></Field>
                <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" disabled={busy}>Lưu tương tác</Button></div>
              </FormGrid>
            </form>

            <h4>Dòng thời gian</h4>
            <Toolbar>
              <Field label="Lọc theo loại">
                <Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Tất cả" options={(tl.data?.types || []).map((k) => [k, TYPE[k] ?? k])} />
              </Field>
            </Toolbar>
            <Async state={tl}>
              {(t) => (
                <Table
                  rows={t.items}
                  rowKey={(r, i) => `${r.type}-${r.at}-${i}`}
                  empty="Chưa có tương tác"
                  emptyIcon="clipboard-list"
                  columns={[
                    { key: 'at', label: 'Thời gian', render: (i) => date(i.at) },
                    { key: 'type', label: 'Loại', render: (i) => TYPE[i.type] ?? i.type },
                    { key: 'channel', label: 'Kênh' },
                    { key: 'actor', label: 'Người thực hiện' },
                    { key: 'text', label: 'Nội dung', render: (i) => <>{i.text} {i.overdue && <Tag tone="bad">Quá hạn</Tag>}</> },
                    { key: 'outcome', label: 'Kết quả' },
                  ]}
                />
              )}
            </Async>

            <h4>Sổ điểm</h4>
            <Table
              rows={c.ledger}
              empty="Chưa có giao dịch điểm"
              emptyIcon="heart"
              columns={[
                { key: 'created_at', label: 'Thời gian', render: (l) => date(l.created_at) },
                { key: 'kind', label: 'Loại' },
                { key: 'delta', label: 'Điểm', num: true },
                { key: 'reason', label: 'Ghi chú' },
              ]}
            />
          </div>
        )}
      </Async>
    </Modal>
  );
}
