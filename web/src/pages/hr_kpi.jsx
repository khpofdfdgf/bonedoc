// KPI: mẫu theo chức danh, chu kỳ, tự đánh giá, quản lý chấm, xếp loại A/B/C và thưởng chờ duyệt.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { money } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Modal, Muted, Select, Table, Tag } from '../ui/index.js';
import { Unlinked, useDo, useLinked } from './hr-pay/common.jsx';

const ST = { draft: ['warn', 'Chờ tự đánh giá'], self_done: ['warn', 'Chờ quản lý chấm'], reviewed: ['ok', 'Đã chấm'], final: ['ok', 'Đã chốt'] };
const GRADE_TONE = { A: 'ok', B: 'warn', C: 'bad' };
const SOURCES = { manual: 'nhập tay', visits: 'số lượt khám', attendance: 'chấm công', completed_work: 'việc hoàn thành' };

export default function HrKpi() {
  const { user, hasRole, can } = useSession();
  const isHr = hasRole('hr') || hasRole('manager'), canPay = can('hr.salary.view');
  const link = useLinked();
  const cycles = useApi('/api/hr/kpi/cycles');
  const reviews = useApi('/api/hr/kpi/reviews');
  const tpls = useApi('/api/hr/kpi/templates');
  const bonus = useApi(canPay ? '/api/hr/kpi/bonus-config' : null);
  const [dlg, setDlg] = useState(null);   // { mode: 'self' | 'mgr', r, auto }
  const [run, busy] = useDo(() => { cycles.reload(); reviews.reload(); tpls.reload(); bonus.reload(); });

  const openSelf = async (r) => {
    const auto = await api(`/api/hr/kpi/reviews/${r.id}/auto`).catch(() => ({}));
    setDlg({ mode: 'self', r, auto });
  };
  const saveScores = async (e) => {
    e.preventDefault();
    const { mode, r } = dlg, b = formData(e.currentTarget), scores = {};
    for (const i of r.template.items) scores[i.id] = Number(b['s_' + i.id]);
    const ok = mode === 'self'
      ? await run(() => api(`/api/hr/kpi/reviews/${r.id}/self`, 'POST', { scores }), (x) => `Tự chấm ${x.self_total} điểm`)
      : await run(() => api(`/api/hr/kpi/reviews/${r.id}/review`, 'POST', { scores, comment: b.comment || undefined }), (x) => `${x.mgr_total} điểm, hạng ${x.grade}`);
    if (ok) setDlg(null);
  };
  const addTemplate = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    b.items = b.items.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [name, weight, target, source] = l.split(';').map((s) => s.trim());
      return { name, weight: Number(weight), target: target ? Number(target) : undefined, source: source || 'manual' };
    });
    if (await run(() => api('/api/hr/kpi/templates', 'POST', b), 'Đã tạo mẫu')) f.reset();
  };
  const addCycle = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await run(() => api('/api/hr/kpi/cycles', 'POST', formData(f)), 'Đã tạo chu kỳ')) f.reset();
  };
  const saveBonus = (e) => {
    e.preventDefault();
    run(() => api('/api/hr/kpi/bonus-config', 'PUT', formData(e.currentTarget)), 'Đã lưu');
  };

  return (
    <>
      <Card title="Phiếu đánh giá" icon="percent">
        <Async state={reviews}>
          {(rows) => (rows.length === 0 && link.ready && !link.linked && !isHr
            ? <Unlinked icon="percent" />
            : (
              <Table
                rows={rows}
                empty="Chưa có phiếu đánh giá"
                emptyIcon="percent"
                columns={[
                  { key: 'cycle', label: 'Chu kỳ', render: (r) => r.cycle.name },
                  { key: 'emp', label: 'Nhân viên', render: (r) => r.employee.full_name },
                  { key: 'tpl', label: 'Mẫu', render: (r) => r.template.name },
                  { key: 'self_total', label: 'Tự chấm', num: true, render: (r) => r.self_total ?? '' },
                  { key: 'mgr_total', label: 'Quản lý chấm', num: true, render: (r) => r.mgr_total ?? '' },
                  { key: 'grade', label: 'Hạng', render: (r) => r.grade && <Tag tone={GRADE_TONE[r.grade] || 'bad'}>{r.grade}</Tag> },
                  { key: 'status', label: 'Trạng thái', render: (r) => <Tag tone={ST[r.status]?.[0] || 'warn'}>{ST[r.status]?.[1] || r.status}</Tag> },
                  {
                    key: 'act', label: '',
                    render: (r) => {
                      const mine = r.employee.user_id === user.id;
                      return (
                        <div className="toolbar">
                          {mine && ['draft', 'self_done'].includes(r.status) && <Button variant="pri" data-act="self" disabled={busy} onClick={() => openSelf(r)}>Tự đánh giá</Button>}
                          {isHr && !mine && r.status !== 'final' && <Button variant="ghost" data-act="mgr" disabled={busy} onClick={() => setDlg({ mode: 'mgr', r, auto: {} })}>Chấm</Button>}
                          {canPay && r.status === 'reviewed' && !mine && (
                            <Button variant="pri" data-act="final" disabled={busy}
                              onClick={() => run(() => api(`/api/hr/kpi/reviews/${r.id}/finalize`, 'POST', {}), (x) => `Hạng ${x.grade}, thưởng ${money(x.bonus)} chờ duyệt (tháng ${x.month})`)}>Chốt, tạo thưởng</Button>
                          )}
                        </div>
                      );
                    },
                  },
                ]}
              />
            ))}
        </Async>
      </Card>

      {isHr && (
        <>
          <Card title="Chu kỳ">
            <Async state={cycles}>
              {(rows) => (
                <Table
                  rows={rows}
                  empty="Chưa có chu kỳ"
                  columns={[
                    { key: 'name', label: 'Tên' }, { key: 'from_date', label: 'Từ' }, { key: 'to_date', label: 'Đến' },
                    {
                      key: 'act', label: '',
                      render: (c) => <Button variant="ghost" disabled={busy} data-act="open" onClick={() => run(() => api(`/api/hr/kpi/cycles/${c.id}/open-reviews`, 'POST', {}), (x) => `Đã mở ${x.created} phiếu, ${x.skipped_no_template} nhân viên chưa có mẫu`)}>Mở phiếu cho nhân viên theo chức danh</Button>,
                    },
                  ]}
                />
              )}
            </Async>
            <form onSubmit={addCycle} id="cycle-form">
              <FormGrid>
                <Field label="Tên"><input name="name" required placeholder="Tháng 08/2027" /></Field>
                <Field label="Loại"><Select name="kind" options={[['month', 'Tháng'], ['quarter', 'Quý']]} /></Field>
                <Field label="Từ"><input type="date" name="from_date" required /></Field>
                <Field label="Đến"><input type="date" name="to_date" required /></Field>
                <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Tạo chu kỳ</Button></div>
              </FormGrid>
            </form>
          </Card>

          <Card title="Mẫu KPI theo chức danh">
            <Async state={tpls}>
              {(rows) => (rows.length
                ? rows.map((t) => <div key={t.id ?? t.position + t.name}><b>{t.position}</b>: {t.name} ({t.items.map((i) => `${i.name} ${i.weight}%`).join(', ')})</div>)
                : <Empty text="Chưa có mẫu" icon="percent" />)}
            </Async>
            <form onSubmit={addTemplate} id="tpl-form">
              <FormGrid>
                <Field label="Chức danh"><input name="position" required /></Field>
                <Field label="Tên mẫu"><input name="name" required /></Field>
                <Field label="Tiêu chí, mỗi dòng: tên;trọng số;mục tiêu;nguồn (manual|visits|attendance|completed_work). Tổng trọng số = 100">
                  <textarea name="items" rows={4} required placeholder={'Số ca khám;40;200;visits\nViệc hoàn thành;30;100;completed_work\nĐúng giờ;30;;attendance'} />
                </Field>
                <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Tạo mẫu</Button></div>
              </FormGrid>
            </form>
          </Card>
        </>
      )}

      {bonus.data && (
        <Card title="Mức thưởng theo hạng" icon="coins">
          <form onSubmit={saveBonus} id="bonus-form" key={JSON.stringify(bonus.data.amounts)}>
            <FormGrid>
              {['A', 'B', 'C'].map((g) => <Field key={g} label={`Hạng ${g} (VND)`}><input name={g} type="number" min="0" defaultValue={bonus.data.amounts[g]} /></Field>)}
              <div><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu</Button></div>
            </FormGrid>
          </form>
          <Muted>Hạng A từ {bonus.data.grades.A} điểm, B từ {bonus.data.grades.B} điểm. Thưởng được tạo ở trạng thái chờ duyệt trong trang Thưởng/Chuyên cần/Ứng.</Muted>
        </Card>
      )}

      <Modal
        open={!!dlg}
        title={dlg ? (dlg.mode === 'self' ? 'Tự đánh giá' : `Chấm KPI: ${dlg.r.employee.full_name}`) : ''}
        onClose={() => setDlg(null)}
        footer={<><Button onClick={() => setDlg(null)}>Hủy</Button><Button variant="pri" type="submit" form="kpi-score" busy={busy}>Lưu điểm</Button></>}
      >
        {dlg && (
          <form id="kpi-score" onSubmit={saveScores}>
            <Muted>Điểm mỗi tiêu chí từ 0 đến 100, tổng điểm tính theo trọng số.</Muted>
            {dlg.r.template.items.map((i) => {
              const a = dlg.auto[i.id];
              const def = dlg.mode === 'self' ? dlg.r.self_scores[i.id] : (dlg.r.mgr_scores[i.id] ?? dlg.r.self_scores[i.id]);
              return (
                <Field key={i.id} className="stack" label={`${i.name} (trọng số ${i.weight}%${i.source && i.source !== 'manual' ? ', nguồn: ' + (SOURCES[i.source] || i.source) : ''})`}
                  hint={a ? (a.pre_contract ? 'Chưa áp dụng: kỳ trước ngày bắt đầu ghi nhận việc hoàn thành' : `Gợi ý tự động: ${a.value}${a.score != null ? ' → ' + a.score + ' điểm' : ''}${a.partial ? ' (kỳ có dữ liệu một phần)' : ''}`) : undefined}>
                  <input name={'s_' + i.id} type="number" min="0" max="100" step="any" required defaultValue={def ?? (a?.score ?? '')} data-source={i.source || 'manual'} />
                </Field>
              );
            })}
            {dlg.mode === 'mgr' && <Field className="stack" label="Nhận xét"><textarea name="comment" rows={3} /></Field>}
          </form>
        )}
      </Modal>
    </>
  );
}
