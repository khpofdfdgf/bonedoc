// Trang chủ app bệnh nhân: lời chào, nút nhanh, các thẻ thông tin.
// THẺ: web/src/patient/cards/<khóa>.jsx tự đăng ký. Mỗi thẻ:
//   export const order = 20;                                     // thứ tự trên trang chủ (nhỏ lên trước)
//   export default function X({ me, profile }) { ... return null khi không có gì để hiện }
// Mỗi thẻ tự tải dữ liệu của mình (usePapi) theo hồ sơ đang chọn.
import { useEffect, useState } from 'react';
import cards from 'virtual:patient-cards';
import { ErrorBoundary } from '../../ui/Async.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { Screen, Spinner } from '../ui.jsx';

export const tab = 'home';

const QUICK = [
  { href: '#book', icon: 'calendar-plus', label: 'Đặt khám' },
  { href: '#queue', icon: 'list-ordered', label: 'Số thứ tự' },
  { href: '#records', icon: 'file-medical', label: 'Kết quả' },
  { href: '#meds', icon: 'pill', label: 'Thuốc' },
  { href: '#link_claim', icon: 'qr', label: 'Nhận hồ sơ' },
  { href: '#my_code', icon: 'id-card', label: 'Mã của tôi' },
  { href: '#vouchers', icon: 'wallet', label: 'Ví voucher' },
];

let loaded = null;
const loadCards = () => (loaded ??= Promise.all(Object.entries(cards).map(async ([key, load]) => {
  try { const m = await load(); return { key, order: Number(m.order ?? 100), C: m.default }; } catch { return null; }
})).then((a) => a.filter((x) => x && x.C).sort((x, y) => x.order - y.order || x.key.localeCompare(y.key))));

export default function Home({ me, profile }) {
  const [list, setList] = useState(null);
  useEffect(() => { let live = true; loadCards().then((a) => { if (live) setList(a); }); return () => { live = false; }; }, []);
  const hour = new Date().getHours();
  const hi = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  return (
    <Screen title={hi}>
      <p className="pa-hello">{profile?.full_name}{profile && !profile.is_self ? ` (${profile.relation_label})` : ''}</p>
      <div className="pa-quick">
        {QUICK.map((x) => <a key={x.href} href={x.href} className="pa-quick-btn"><Icon name={x.icon} size={26} /><span>{x.label}</span></a>)}
      </div>
      {list === null ? <Spinner /> : list.map(({ key, C }) => (
        <ErrorBoundary key={key + ':' + (profile?.id ?? '')}>
          <div className="pa-cardslot" data-card={key}><C me={me} profile={profile} /></div>
        </ErrorBoundary>
      ))}
    </Screen>
  );
}
