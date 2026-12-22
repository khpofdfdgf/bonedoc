// Thiết lập phòng khám (chủ và quản trị): việc cần làm khi bắt đầu dùng. Trạng thái do máy chủ tính từ dữ liệu thật;
// việc phụ thuộc bên ngoài (hóa đơn điện tử, BHYT, SMS, email, Zalo) ghi "Cần nhà cung cấp". Ẩn được việc không dùng.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { go } from '../lib/router.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Icon, Stat, Stats, Tag } from '../ui/index.js';
import { SettingsSearch } from './admin/SettingsSearch.jsx';

const STATUS = { done: ['ok', 'Xong'], todo: ['warn', 'Chưa làm'], vendor: [undefined, 'Cần nhà cung cấp'] };

function TaskRow({ t, labelOf, onToggle, busy, canHide }) {   // việc nhóm An toàn: chỉ chủ phòng khám được ẩn (máy chủ chặn thật)
  const [tone, label] = STATUS[t.status] || [undefined, t.status];
  return (
    <div className="card" data-task={t.key} data-status={t.status} data-hidden={t.hidden ? '1' : undefined} style={{ margin: '6px 0', opacity: t.hidden ? 0.7 : 1 }}>
      <div className="toolbar">
        <div className="grow">
          <b>{t.title}</b>{' '}
          <Tag tone={tone} data-st={t.status}>{t.status === 'done' && <Icon name="check" size={12} />} {label}</Tag>
          {t.hidden && <> <Tag>Đã ẩn</Tag></>}
          <div className="muted">{t.desc}</div>
          {t.detail && <div className="muted" data-detail>{t.detail}</div>}
        </div>
        {t.menu
          ? <Button icon="external" variant={t.status === 'todo' ? 'pri' : 'ghost'} data-open={t.menu} onClick={() => go(t.menu, t.tab ? { tab: t.tab } : undefined)}>Mở {labelOf(t.menu)}</Button>
          : <span className="muted">Do quản trị hệ thống cài đặt</span>}
        {(t.hidden || canHide || t.group !== 'safety') && <Button variant="ghost" icon={t.hidden ? 'eye' : 'eye-off'} busy={busy === t.key} data-hide={t.key} onClick={() => onToggle(t)}>{t.hidden ? 'Hiện lại' : 'Ẩn việc này'}</Button>}
      </div>
    </div>
  );
}

export default function AdmSetup() {
  const { menu, user } = useSession();
  const canHide = !!(user?.owner || user?.kind === 'owner');
  const labelOf = (m) => menu.find((x) => x.key === m)?.label || 'trang';
  const st = useApi('/api/setup/tasks');
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState('');
  const [toggle] = useAction(async (t) => {
    setBusy(t.key);
    try { await api(`/api/setup/tasks/${encodeURIComponent(t.key)}/hidden`, 'PUT', { hidden: !t.hidden }); st.reload(); } finally { setBusy(''); }
  });
  return (
    <div data-view="adm_setup">
      <Async state={st}>
        {(d) => {
          const shown = d.tasks.filter((t) => !t.hidden), hidden = d.tasks.filter((t) => t.hidden);
          return (
            <>
              <Stats>
                <Stat label="Việc đã xong" value={d.summary.done} icon="circle-check" />
                <Stat label="Còn phải làm" value={d.summary.open} icon="clipboard-list" tone={d.summary.open ? 'warn' : undefined} />
                <Stat label="Cần nhà cung cấp" value={d.summary.vendor} icon="handshake" />
              </Stats>
              <p className="muted">Chỉ hiện việc bạn có quyền mở. Trạng thái tính từ dữ liệu thật của phòng khám và tự cập nhật khi bạn quay lại trang này.</p>
              <SettingsSearch />
              {d.groups.map((g) => {
                const rows = shown.filter((t) => t.group === g.key);
                if (!rows.length) return null;
                return (
                  <Card key={g.key} title={g.label} data-group={g.key}>
                    {rows.map((t) => <TaskRow key={t.key} t={t} labelOf={labelOf} onToggle={toggle} busy={busy} canHide={canHide} />)}
                  </Card>
                );
              })}
              {!shown.length && <Card><p>Không còn việc nào hiển thị.</p></Card>}
              {hidden.length > 0 && (
                <Card title={`Việc đã ẩn (${hidden.length})`} actions={<Button variant="ghost" data-toggle="hidden" onClick={() => setShowHidden(!showHidden)}>{showHidden ? 'Thu gọn' : 'Xem'}</Button>}>
                  {showHidden ? hidden.map((t) => <TaskRow key={t.key} t={t} labelOf={labelOf} onToggle={toggle} busy={busy} canHide={canHide} />) : <p className="muted">Việc ẩn không tính vào số "còn phải làm".</p>}
                </Card>
              )}
            </>
          );
        }}
      </Async>
    </div>
  );
}
