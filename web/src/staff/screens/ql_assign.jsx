// Quản lý: phân công KTV cho chỉ định lab/CĐHA. Gọi đúng API assignment I4; không xếp hàng khi mất mạng.
// API: GET/POST /api/clinical/assignments, candidates, :id/reassign, :id/cancel.
import { useState } from 'react';
import { api, useApi, useAction, toast, today, dmy, qs } from '../lib.js';
import { Screen, Section, Card, Load, Item, Badge, Empty, Chips, Btn, Field, Input, Textarea, Sheet, ask } from '../ui.js';
import { useLive, online } from '../ql/common.jsx';

export const roles = ['manager'];
export const tab = 'ql_assign';

let keySeq = 0;
const newKey = () => globalThis.crypto?.randomUUID?.() || `ql-assign-${Date.now()}-${++keySeq}`;
const STATUS = {
  active: ['ok', 'Đang giao'],
  completed: ['info', 'Hoàn thành'],
  cancelled: ['muted', 'Đã hủy'],
};
const METHOD = { manual: 'Thủ công', random: 'Ngẫu nhiên' };
const FILTERS = [
  { value: 'active', label: 'Đang giao' },
  { value: 'completed', label: 'Hoàn thành' },
  { value: 'cancelled', label: 'Đã hủy' },
  { value: '', label: 'Tất cả' },
];

function CandidateList({ items, method, selected, onSelect }) {
  if (!items.length) return <Empty icon="users" title="Không có KTV đủ điều kiện" text="Kiểm tra CCHN, chi nhánh, vai trò và lịch nghỉ." />;
  return (
    <div className="pa-list" data-role="ql-candidates">
      {items.map((c) => (
        <Item key={c.user_id} icon="user" title={c.full_name}
          sub={`${c.active_load} việc đang làm${c.shift_id ? ' · đang có ca' : ''}`}
          right={method === 'manual' ? (selected === c.user_id ? <Badge tone="ok">Đã chọn</Badge> : <Badge tone="muted">Chọn</Badge>) : null}
          onClick={method === 'manual' ? () => onSelect(c.user_id) : undefined} />
      ))}
    </div>
  );
}

export default function QlAssign({ params }) {
  const [day, setDay] = useState(today());
  const [status, setStatus] = useState('active');
  const list = useApi('/api/clinical/assignments' + qs({ date: day, status, assignee: 'all' }));
  useLive(list.reload, 30000);

  // Phân công mới: nhập mã chỉ định -> candidates -> manual/random.
  const [newId, setNewId] = useState(params?.visit_service_id || '');
  const [newCand, setNewCand] = useState(null);   // { serviceId, items, key }
  const [newMethod, setNewMethod] = useState('manual');
  const [newAssignee, setNewAssignee] = useState(null);
  const [newReason, setNewReason] = useState('');
  const [newErr, setNewErr] = useState('');
  const [finding, setFinding] = useState(false);

  // Chi tiết/đổi/hủy một assignment.
  const [sel, setSel] = useState(null);
  const [mode, setMode] = useState('detail');     // detail | reassign | cancel
  const [reCand, setReCand] = useState(null);
  const [reMethod, setReMethod] = useState('manual');
  const [reAssignee, setReAssignee] = useState(null);
  const [reReason, setReReason] = useState('');
  const [reErr, setReErr] = useState('');
  const [reKey, setReKey] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelErr, setCancelErr] = useState('');
  const [cancelKey, setCancelKey] = useState('');

  const loadCandidates = async (id, target) => {
    const n = Number(id);
    const setErr = target === 'new' ? setNewErr : setReErr;
    if (!Number.isInteger(n) || n <= 0) { setErr('Nhập mã chỉ định hợp lệ'); return null; }
    if (!online()) { toast('Cần có mạng để tải danh sách KTV', true); return null; }
    setFinding(true); setErr('');
    try {
      const r = await api(`/api/clinical/assignments/candidates?visit_service_id=${n}`);
      const payload = { serviceId: n, items: r.items || [], key: newKey() };
      if (target === 'new') {
        setNewCand(payload); setNewMethod('manual'); setNewAssignee(payload.items[0]?.user_id ?? null);
      } else {
        setReCand(payload); setReMethod('manual'); setReAssignee(payload.items[0]?.user_id ?? null);
      }
      return payload;
    } catch (e) {
      setErr(e?.message || 'Không tải được danh sách KTV');
      return null;
    } finally { setFinding(false); }
  };

  const [assign, assigning] = useAction(async () => {
    if (!newCand) return null;
    if (!online()) { toast('Cần có mạng để phân công', true); return null; }
    if (newMethod === 'manual' && !newAssignee) { setNewErr('Chọn KTV'); return null; }
    const body = { visit_service_id: newCand.serviceId, method: newMethod, idempotency_key: newCand.key };
    if (newMethod === 'manual') body.assignee_user_id = newAssignee;
    if (newReason.trim()) body.reason = newReason.trim();
    const r = await api('/api/clinical/assignments', 'POST', body);
    toast('Đã phân công');
    return r;
  }, {
    after: (r) => { if (r) { setNewCand(null); setNewId(''); setNewReason(''); setNewErr(''); list.reload(); } },
  });

  const openDetail = (a) => { setSel(a); setMode('detail'); setReErr(''); setCancelErr(''); };
  const openReassign = (a) => {
    setSel(a); setMode('reassign'); setReReason(''); setReErr(''); setReKey(newKey()); setReCand(null);
    loadCandidates(a.visit_service_id, 're');
  };
  const openCancel = (a) => {
    setSel(a); setMode('cancel'); setCancelReason(''); setCancelErr(''); setCancelKey(newKey());
  };

  const [reassign, reassigning] = useAction(async () => {
    if (!sel || !reCand) return null;
    if (!online()) { toast('Cần có mạng để đổi KTV', true); return null; }
    if (reReason.trim().length < 3) { setReErr('Cần lý do ít nhất 3 ký tự'); return null; }
    if (reMethod === 'manual' && !reAssignee) { setReErr('Chọn KTV'); return null; }
    const body = { method: reMethod, reason: reReason.trim(), idempotency_key: reKey };
    if (reMethod === 'manual') body.assignee_user_id = reAssignee;
    const r = await api(`/api/clinical/assignments/${sel.assignment_id}/reassign`, 'POST', body);
    toast('Đã đổi KTV');
    return r;
  }, {
    after: (r) => { if (r) { setSel(null); list.reload(); } },
  });

  const [cancel, cancelling] = useAction(async () => {
    if (!sel) return null;
    if (!online()) { toast('Cần có mạng để hủy phân công', true); return null; }
    if (cancelReason.trim().length < 3) { setCancelErr('Cần lý do ít nhất 3 ký tự'); return null; }
    const r = await api(`/api/clinical/assignments/${sel.assignment_id}/cancel`, 'POST', {
      reason: cancelReason.trim(), idempotency_key: cancelKey,
    });
    toast('Đã hủy phân công');
    return r;
  }, {
    after: (r) => { if (r) { setSel(null); list.reload(); } },
  });

  const submitCancel = async () => {
    if (!online()) { toast('Cần có mạng để hủy phân công', true); return; }
    if (cancelReason.trim().length < 3) { setCancelErr('Cần lý do ít nhất 3 ký tự'); return; }
    if (await ask(`Hủy phân công của ${sel.assignee_name}?`, { title: 'Hủy phân công', ok: 'Hủy phân công', danger: true })) cancel();
  };

  return (
    <Screen title="Phân công KTV">
      <div className="pa-stack" data-role="ql-assign">
        <Card>
          <Field label="Ngày phân công"><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} data-f="date" /></Field>
          <Chips label="Trạng thái" value={status} onChange={setStatus} options={FILTERS} />
        </Card>

        <Section title="Phân công mới">
          <Card>
            <div className="pa-stack" data-role="ql-assign-new">
              <Field label="Mã chỉ định (visit_service_id)" error={newErr}>
                <Input inputMode="numeric" value={newId} onChange={(e) => setNewId(e.target.value)} placeholder="Ví dụ 45" data-f="visit-service-id" />
              </Field>
              <Btn kind="secondary" icon="search" busy={finding} onClick={() => loadCandidates(newId, 'new')} data-act="find-candidates">Tìm KTV đủ điều kiện</Btn>
              {newCand ? (
                <>
                  <Chips label="Cách chọn" value={newMethod} onChange={setNewMethod}
                    options={[{ value: 'manual', label: 'Chọn thủ công' }, { value: 'random', label: 'Ngẫu nhiên' }]} />
                  <CandidateList items={newCand.items} method={newMethod} selected={newAssignee} onSelect={setNewAssignee} />
                  <Field label="Lý do (không bắt buộc)">
                    <Textarea value={newReason} onChange={(e) => setNewReason(e.target.value)} maxLength={500} data-f="reason" />
                  </Field>
                  <Btn icon="user-check" busy={assigning} disabled={!newCand.items.length} onClick={() => assign()} data-act="assign">Phân công</Btn>
                </>
              ) : null}
            </div>
          </Card>
        </Section>

        <Section title="Danh sách phân công">
          <Load s={list}>
            {(d) => {
              const rows = d.items || [];
              if (!rows.length) return <Empty icon="users" title="Chưa có phân công" text="Nhập mã chỉ định để phân công KTV." />;
              return (
                <div className="pa-list" data-role="ql-assign-list">
                  {rows.map((a) => (
                    <Item key={a.assignment_id} icon={a.category === 'imaging' ? 'scan' : 'flask'}
                      title={`${a.full_name} · ${a.service_name}`}
                      sub={`${a.assignee_name || '—'} · ${METHOD[a.method] || a.method} · ${dmy(a.assigned_at)}`}
                      right={<Badge tone={STATUS[a.assignment_status]?.[0] || 'muted'}>{STATUS[a.assignment_status]?.[1] || a.assignment_status}</Badge>}
                      onClick={() => openDetail(a)} />
                  ))}
                </div>
              );
            }}
          </Load>
        </Section>
      </div>

      <Sheet open={!!sel} title={mode === 'reassign' ? 'Đổi KTV' : mode === 'cancel' ? 'Hủy phân công' : 'Chi tiết phân công'} onClose={() => setSel(null)}
        footer={mode === 'reassign' ? (
          <>
            <Btn kind="secondary" onClick={() => setMode('detail')}>Quay lại</Btn>
            <Btn icon="user-check" busy={reassigning} disabled={!reCand?.items.length} onClick={() => reassign()} data-act="save-reassign">Đổi KTV</Btn>
          </>
        ) : mode === 'cancel' ? (
          <>
            <Btn kind="secondary" onClick={() => setMode('detail')}>Quay lại</Btn>
            <Btn kind="danger" icon="x" busy={cancelling} onClick={submitCancel} data-act="save-cancel">Hủy phân công</Btn>
          </>
        ) : <Btn kind="secondary" onClick={() => setSel(null)}>Đóng</Btn>}>
        {sel ? (
          <div className="pa-stack" data-role="ql-assign-detail">
            <Card>
              <b>{sel.full_name} · {sel.service_name}</b>
              <p className="pa-muted">{sel.visit_code} · {sel.patient_code}{sel.order_barcode ? ` · ${sel.order_barcode}` : ''}</p>
              <p className="pa-muted">KTV: {sel.assignee_name || '—'} · {METHOD[sel.method] || sel.method}</p>
              <p className="pa-muted">Phân công {dmy(sel.assigned_at)}{sel.assigned_by_name ? ` · ${sel.assigned_by_name}` : ''}</p>
              {sel.assignment_reason ? <p className="pa-muted">Lý do: {sel.assignment_reason}</p> : null}
            </Card>
            {mode === 'detail' && sel.assignment_status === 'active' ? (
              <div className="pa-row">
                <Btn kind="secondary" icon="users" onClick={() => openReassign(sel)} data-act="reassign">Đổi KTV</Btn>
                <Btn kind="danger" icon="x" onClick={() => openCancel(sel)} data-act="cancel">Hủy phân công</Btn>
              </div>
            ) : null}
            {mode === 'reassign' ? (
              <>
                <Chips label="Cách chọn" value={reMethod} onChange={setReMethod}
                  options={[{ value: 'manual', label: 'Chọn thủ công' }, { value: 'random', label: 'Ngẫu nhiên' }]} />
                {finding ? <p className="pa-muted">Đang tải danh sách KTV…</p> : <CandidateList items={reCand?.items || []} method={reMethod} selected={reAssignee} onSelect={setReAssignee} />}
                <Field label="Lý do đổi (bắt buộc)" error={reErr}>
                  <Textarea value={reReason} onChange={(e) => { setReReason(e.target.value); setReErr(''); }} maxLength={500} data-f="reassign-reason" />
                </Field>
              </>
            ) : null}
            {mode === 'cancel' ? (
              <Field label="Lý do hủy (bắt buộc)" error={cancelErr}>
                <Textarea value={cancelReason} onChange={(e) => { setCancelReason(e.target.value); setCancelErr(''); }} maxLength={500} data-f="cancel-reason" />
              </Field>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </Screen>
  );
}