// Kho thuốc: tab Chuyển kho, Kiểm kê, Duyệt điều chỉnh.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { date, money } from '../../lib/format.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Modal, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox, promptBox } from '../../ui/index.js';
import { StatusTag, TabNote, useMulti } from './common.jsx';

const batchLabel = (x) => `${x.drug_name} - lô ${x.batch_no} (tồn ${x.qty_on_hand})`;

// ---------- Chuyển kho
const TR_ST = { in_transit: ['warn', 'Đang vận chuyển'], received: ['ok', 'Đã nhận'], discrepancy: ['bad', 'Chênh lệch chờ xử lý'], resolved: ['ok', 'Đã xử lý'] };

export function TransferTab({ canApprove }) {
  const { user } = useSession();
  const mine = user.branch_id || 1;
  const st = useMulti(['/api/ph/transfers', '/api/ph/branches', '/api/ph/stock']);
  const [resolving, setResolving] = useState(null);
  const [create, saving] = useAction(async (body) => api('/api/ph/transfers', 'POST', body), { ok: 'Đã lập phiếu chuyển', after: st.reload });
  const [receive] = useAction(async (id) => api(`/api/ph/transfers/${id}/receive`, 'POST', {}), { after: st.reload });
  const [resolve, resolvingBusy] = useAction(async (action, note) => api(`/api/ph/transfers/${resolving.id}/resolve`, 'POST', { action, note }), { after: () => { setResolving(null); st.reload(); } });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    if (await create({ to_branch_id: Number(f.to_branch_id), note: f.note || undefined, items: [{ batch_id: Number(f.batch_id), qty: f.qty }] })) form.reset();
  };
  return (
    <Async state={st}>
      {([list, branches, s]) => {
        const avail = s.batches.filter((x) => x.state === 'ok');
        return (
          <>
            <form className="card" onSubmit={submit}>
              <h3>Lập phiếu chuyển kho</h3>
              <FormGrid>
                <Field label="Chi nhánh nhận"><Select name="to_branch_id" options={branches.filter((x) => x.id !== mine).map((x) => [x.id, x.name])} /></Field>
                <Field label="Lô chuyển"><Select name="batch_id" options={avail.map((x) => [x.id, batchLabel(x)])} /></Field>
                <Field label="Số lượng"><input name="qty" type="number" step="any" min="0" required /></Field>
                <Field label="Ghi chú"><input name="note" /></Field>
              </FormGrid>
              <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="truck" busy={saving}>Chuyển</Button></Toolbar>
              <TabNote>Hàng đang vận chuyển không tính vào tồn của cả hai kho. Chi nhánh nhận xác nhận số thực nhận; lệch số lượng tạo phiếu chênh lệch chờ quản lý xử lý.</TabNote>
            </form>
            <Card title="Phiếu chuyển kho">
              <Table rows={list} empty="Chưa có phiếu chuyển kho" emptyIcon="truck" columns={[
                { key: 'code', label: 'Số phiếu' },
                { key: 'from_branch_id', label: 'Từ' },
                { key: 'to_branch_id', label: 'Đến' },
                { key: 'status', label: 'Trạng thái', render: (t) => <StatusTag map={TR_ST} v={t.status} /> },
                { key: 'items', label: 'Hàng', render: (t) => t.items.map((i, n) => <div key={n}>{i.drug_name} {i.batch_no} ×{i.qty}</div>) },
                { key: 'act', label: '', render: (t) => (
                  <>
                    {t.status === 'in_transit' && t.to_branch_id === mine && <Button icon="check" onClick={() => receive(t.id)}>Xác nhận nhận đủ</Button>}
                    {t.status === 'discrepancy' && canApprove && <Button onClick={() => setResolving(t)}>Xử lý chênh lệch</Button>}
                  </>
                ) },
              ]} />
            </Card>
            <ResolveModal t={resolving} busy={resolvingBusy} onClose={() => setResolving(null)} onPick={resolve} />
          </>
        );
      }}
    </Async>
  );
}

function ResolveModal({ t, busy, onClose, onPick }) {
  const [note, setNote] = useState('');
  const pick = (action) => { if (note.trim()) onPick(action, note.trim()); };
  return (
    <Modal open={!!t} title={t ? `Xử lý chênh lệch ${t.code}` : ''} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Hủy</Button>
        <Button variant="pri" busy={busy} disabled={!note.trim()} onClick={() => pick('return')}>Trả hàng thiếu về kho gửi</Button>
        <Button variant="danger" busy={busy} disabled={!note.trim()} onClick={() => pick('writeoff')}>Ghi giảm (writeoff)</Button>
      </>}>
      <Field label="Ghi chú xử lý chênh lệch"><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  );
}

// ---------- Kiểm kê
const SK_ST = { open: ['warn', 'Đang kiểm'], approved: ['ok', 'Đã duyệt'] };

export function StocktakeTab({ canApprove }) {
  const st = useApi('/api/ph/stocktakes');
  const [openId, setOpenId] = useState(null);
  const [kind, setKind] = useState('periodic');
  const [create, creating] = useAction(async () => api('/api/ph/stocktakes', 'POST', { kind }), { after: st.reload });
  return (
    <>
      <Toolbar>
        <Select aria-label="Loại kiểm kê" value={kind} onChange={(e) => setKind(e.target.value)} options={{ periodic: 'Định kỳ', adhoc: 'Đột xuất', blind: 'Mù (ẩn tồn hệ thống)' }} />
        <Button variant="pri" icon="plus" busy={creating} onClick={create}>Tạo đợt kiểm kê (chốt tồn)</Button>
      </Toolbar>
      <Card title="Các đợt kiểm kê">
        <Async state={st}>
          {(list) => (
            <Table rows={list} empty="Chưa có đợt kiểm kê" emptyIcon="clipboard-list" columns={[
              { key: 'code', label: 'Mã' },
              { key: 'kind', label: 'Loại' },
              { key: 'started_at', label: 'Bắt đầu', render: (s) => date(s.started_at) },
              { key: 'status', label: 'Trạng thái', render: (s) => <StatusTag map={SK_ST} v={s.status} /> },
              { key: 'act', label: '', render: (s) => <Button icon="eye" onClick={() => setOpenId(s.id)}>Mở</Button> },
            ]} />
          )}
        </Async>
      </Card>
      {openId && <StocktakeDetail key={openId} id={openId} canApprove={canApprove} onDone={() => { setOpenId(null); st.reload(); }} />}
    </>
  );
}

function StocktakeDetail({ id, canApprove, onDone }) {
  const st = useApi('/api/ph/stocktakes/' + id);
  return <Async state={st}>{(s) => <StocktakeBody s={s} canApprove={canApprove} onDone={onDone} reload={st.reload} />}</Async>;
}

function StocktakeBody({ s, canApprove, onDone, reload }) {
  const open = s.status === 'open';
  const [counts, setCounts] = useState(() => Object.fromEntries(s.items.map((i) => [i.id, { c: i.counted_qty ?? '', r: i.reason ?? '' }])));
  const set = (iid, patch) => setCounts((m) => ({ ...m, [iid]: { ...m[iid], ...patch } }));
  const saveCounts = () => api(`/api/ph/stocktakes/${s.id}/count`, 'PUT', {
    items: s.items.filter((i) => counts[i.id].c !== '').map((i) => ({ item_id: i.id, counted_qty: Number(counts[i.id].c), reason: counts[i.id].r || undefined })),
  });
  const [save, saving] = useAction(saveCounts, { ok: 'Đã lưu', after: reload });
  const [approve, approving] = useAction(async () => { await saveCounts(); return api(`/api/ph/stocktakes/${s.id}/approve`, 'POST', {}); }, { ok: (r) => `Đã điều chỉnh ${r.adjusted} lô`, after: onDone });
  return (
    <Card title={`${s.code} (${s.kind})`}>
      <Table rows={s.items} empty="Đợt kiểm kê không có dòng nào" columns={[
        { key: 'drug_name', label: 'Thuốc' },
        { key: 'batch_no', label: 'Lô' },
        { key: 'system_qty', label: 'Tồn hệ thống', num: true, render: (i) => i.system_qty ?? '—' },
        { key: 'counted', label: 'Thực tế', num: true, render: (i) => <input aria-label={`Thực tế ${i.drug_name}`} type="number" step="any" disabled={!open} value={counts[i.id].c} onChange={(e) => set(i.id, { c: e.target.value })} /> },
        { key: 'diff', label: 'Chênh lệch', num: true, render: (i) => (i.diff === null || i.diff === undefined ? '' : <Tag tone={i.diff ? 'warn' : 'ok'}>{i.diff > 0 ? '+' : ''}{i.diff}</Tag>) },
        { key: 'reason', label: 'Giải trình', render: (i) => <input aria-label={`Giải trình ${i.drug_name}`} disabled={!open} value={counts[i.id].r} onChange={(e) => set(i.id, { r: e.target.value })} /> },
      ]} />
      {open && (
        <Toolbar style={{ marginTop: 8 }}>
          <Button icon="save" busy={saving} onClick={save}>Lưu số đếm</Button>
          {canApprove && <Button variant="pri" icon="check" busy={approving} onClick={approve}>Duyệt và điều chỉnh</Button>}
        </Toolbar>
      )}
    </Card>
  );
}

// ---------- Duyệt điều chỉnh tồn kho
const ADJ_ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'] };

export function AdjustTab({ canApprove }) {
  const { user } = useSession();
  const st = useMulti(['/api/ph/adjustments/requests', '/api/ph/stock?all=1']);
  const [create, saving] = useAction(async (body) => api('/api/ph/adjustments', 'POST', body), { ok: (r) => (r.status === 'pending' ? 'Đã gửi yêu cầu chờ duyệt' : 'Đã điều chỉnh'), after: st.reload });
  const [approve] = useAction(async (id) => {
    if (!(await confirmBox('Duyệt yêu cầu và điều chỉnh tồn kho?'))) return false;
    await api(`/api/ph/adjustments/requests/${id}/approve`, 'POST', {});
    return true;
  }, { after: (ok) => { if (ok) st.reload(); } });
  const [reject] = useAction(async (id) => {
    const note = await promptBox('Lý do từ chối:', { required: true });
    if (note == null) return false;
    await api(`/api/ph/adjustments/requests/${id}/reject`, 'POST', { note });
    return true;
  }, { after: (ok) => { if (ok) st.reload(); } });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    if (await create({ batch_id: Number(f.batch_id), qty_delta: f.qty_delta, reason: f.reason })) form.reset();
  };
  return (
    <Async state={st}>
      {([list, s]) => (
        <>
          <Stats><Stat label="Chờ duyệt" value={list.filter((x) => x.status === 'pending').length} /></Stats>
          <form className="card" onSubmit={submit}>
            <h3>Lập yêu cầu điều chỉnh tồn</h3>
            <FormGrid>
              <Field label="Lô"><Select name="batch_id" options={s.batches.map((x) => [x.id, batchLabel(x)])} /></Field>
              <Field label="Chênh lệch (+ tăng, − giảm)"><input name="qty_delta" type="number" step="any" required /></Field>
              <Field label="Lý do"><input name="reason" required /></Field>
            </FormGrid>
            <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Gửi yêu cầu</Button></Toolbar>
            <TabNote>Điều chỉnh giảm, tăng vượt hạn mức hoặc thuốc KSĐB cần quản lý khác người lập duyệt; tăng nhỏ thuốc thường áp dụng ngay.</TabNote>
          </form>
          <Card title="Yêu cầu điều chỉnh tồn kho">
            <Table rows={list} empty="Chưa có yêu cầu điều chỉnh" emptyIcon="clipboard-list" columns={[
              { key: 'code', label: 'Mã' },
              { key: 'at', label: 'Thời điểm', render: (x) => date(x.at) },
              { key: 'drug', label: 'Thuốc', render: (x) => <>{x.drug_name} {x.controlled ? <Tag tone="bad">KSĐB</Tag> : null}</> },
              { key: 'batch_no', label: 'Lô' },
              { key: 'delta', label: 'Chênh lệch', num: true, render: (x) => `${x.qty_delta > 0 ? '+' : ''}${x.qty_delta} ${x.unit}` },
              { key: 'value', label: 'Giá trị', num: true, render: (x) => money(x.value) },
              { key: 'reason', label: 'Lý do' },
              { key: 'created_by_name', label: 'Người lập' },
              { key: 'status', label: 'Trạng thái', render: (x) => <StatusTag map={ADJ_ST} v={x.status} /> },
              { key: 'act', label: '', render: (x) => {
                if (x.status !== 'pending') return x.decision_note || '';
                if (!canApprove) return '';
                if (x.created_by === user.id) return <span className="muted">Không tự duyệt</span>;
                return (
                  <>
                    <Button variant="pri" icon="check" onClick={() => approve(x.id)}>Duyệt</Button>{' '}
                    <Button variant="danger" icon="x" onClick={() => reject(x.id)}>Từ chối</Button>
                  </>
                );
              } },
            ]} />
          </Card>
        </>
      )}
    </Async>
  );
}
