// Ô "Tìm cài đặt": tìm không dấu trong danh mục mọi trang cài đặt, chỉ hiện mục người xem được mở (theo menu trong /api/me). Bấm để mở đúng trang.
import { useMemo, useState } from 'react';
import { useSession } from '../../lib/session.js';
import { go } from '../../lib/router.js';
import { Card, Empty, Field, Icon, Tag } from '../../ui/index.js';
import { searchSettings } from './settingsCatalog.js';

export function SettingsSearch({ autoFocus }) {
  const { menu } = useSession();
  const [q, setQ] = useState('');
  const allowed = useMemo(() => new Set((menu || []).map((m) => m.key)), [menu]);
  const labels = useMemo(() => Object.fromEntries((menu || []).map((m) => [m.key, m.label])), [menu]);
  const found = useMemo(() => searchSettings(q, allowed), [q, allowed]);
  const shown = q.trim() ? found.slice(0, 12) : [];
  return (
    <Card title="Tìm cài đặt" icon="search" data-card="settings-search">
      <Field label="Gõ tên cài đặt, không cần dấu (ví dụ: khoa so, sao luu, kenh thong bao)">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm cài đặt…" autoFocus={autoFocus} data-search="settings" />
      </Field>
      {q.trim() && !shown.length && <Empty text="Không thấy cài đặt nào khớp, hoặc bạn không có quyền mở trang đó." icon="search" />}
      {shown.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', display: 'grid', gap: 6 }} data-results="settings">
          {shown.map((e) => (
            <li key={e.id}>
              <button type="button" className="ghost" style={{ width: '100%', textAlign: 'left', display: 'block' }} data-hit={e.id} onClick={() => go(e.menu, e.tab ? { tab: e.tab } : undefined)}>
                <b>{e.title}</b> <Icon name="chevron-right" size={14} /> <Tag>{labels[e.menu] || e.menu}</Tag>
                <span className="muted" style={{ display: 'block' }}>{e.desc} {e.where}.</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length > shown.length && shown.length > 0 && <p className="muted">Còn {found.length - shown.length} kết quả: gõ thêm để lọc.</p>}
    </Card>
  );
}
