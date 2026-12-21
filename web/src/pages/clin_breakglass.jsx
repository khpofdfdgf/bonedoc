// Tab "Truy cập khẩn cấp": quản lý xem lại các lượt "phá kính" vào hồ sơ bệnh án (vai trò manager, quyền clinical.break_glass).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { date } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Select, Stat, Stats, Table, Tag, Toolbar } from '../ui/index.js';

const A = '/api/clinical';

function ReviewForm({ g, onDone }) {
  const [save, busy] = useAction((o) => api(`${A}/break-glass/${g.id}/review`, 'POST', o), { ok: 'Đã ghi nhận', after: onDone });
  return (
    <form className="toolbar" style={{ margin: 0 }} onSubmit={(e) => { e.preventDefault(); save(formData(e.currentTarget)); }}>
      <Select name="outcome" aria-label="Kết quả xem xét" options={[['justified', 'Hợp lý'], ['violation', 'Vi phạm']]} />
      <input name="note" placeholder="Nhận xét" required aria-label="Nhận xét" />
      <Button type="submit" icon="check" iconSize={14} busy={busy}>Lưu</Button>
    </form>
  );
}

export default function ClinBreakglass() {
  const [pending, setPending] = useState(false);
  const st = useApi(`${A}/break-glass${pending ? '?pending=1' : ''}`);
  return (
    <div data-page="clin_breakglass">
      <Async state={st}>
        {(rows) => {
          const open = rows.filter((g) => !g.reviewed_at).length;
          return (
            <>
              <Stats>
                <Stat label="Lượt truy cập khẩn cấp" value={rows.length} />
                <Stat label="Chờ xem xét" value={<span style={open ? { color: 'var(--bad)' } : undefined}>{open}</span>} />
              </Stats>
              <Toolbar>
                <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} /> Chỉ hiện lượt chưa xem xét
                </label>
                <Button variant="ghost" icon="refresh" onClick={st.reload}>Làm mới</Button>
              </Toolbar>
              <Card>
                <Table rows={rows} empty={<Empty text="Chưa có lượt truy cập khẩn cấp" icon="shield" />} columns={[
                  { key: 'granted_at', label: 'Lúc', render: (g) => date(g.granted_at) },
                  { key: 'user_name', label: 'Người truy cập' },
                  { key: 'patient_name', label: 'Bệnh nhân', render: (g) => <>{g.patient_name} <span className="muted">{g.patient_code}</span></> },
                  { key: 'reason', label: 'Lý do' },
                  { key: 'expires_at', label: 'Hết hạn', render: (g) => date(g.expires_at) },
                  { key: 'review', label: 'Xem xét', render: (g) => (g.reviewed_at
                    ? <><Tag tone={g.review_outcome === 'violation' ? 'bad' : 'ok'}>{g.review_outcome === 'violation' ? 'Vi phạm' : 'Hợp lý'}</Tag> {g.review_note}</>
                    : <ReviewForm g={g} onDone={st.reload} />) },
                ]} />
              </Card>
            </>
          );
        }}
      </Async>
    </div>
  );
}
