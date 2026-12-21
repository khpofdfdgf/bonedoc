// Thẻ chuyển nội dung trong một trang.
//   const [tab, setTab] = useState('list');
//   <Tabs value={tab} onChange={setTab} tabs={[{ key: 'list', label: 'Danh sách', icon: 'users' }, { key: 'new', label: 'Thêm' }]} />
import { Icon } from './Icon.jsx';
import { cx } from '../lib/format.js';

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cx('tabs', className)} role="tablist">
      {tabs.filter(Boolean).map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          className={value === t.key ? 'on' : undefined}
          disabled={t.disabled}
          onClick={() => onChange(t.key)}
        >
          {t.icon && <Icon name={t.icon} size={16} />}{t.label}{t.badge != null && <span className="tag">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}
