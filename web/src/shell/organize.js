// Sắp menu theo nhóm nghiệp vụ (giống App.organize của giao diện cũ).
// Mục có trong bảng map (ui/icons.js): theo thứ tự khai báo ở đó. Mục khác: theo nhóm/module + trường order của menu.
import { paths, map, groups, DEFAULT } from '../ui/icons.js';

export function organize(menu) {
  const order = Object.keys(map);
  const info = (m) => {
    const k = map[m.key];
    if (k) return { gid: k[0], icon: k[1], pos: order.indexOf(m.key) };
    const g = groups.find((x) => x.id === m.group) || groups.find((x) => x.modules.includes(m.module));
    return { gid: g ? g.id : 'other', icon: m.icon && paths[m.icon] ? m.icon : DEFAULT, pos: 1e5 + (Number(m.order) || 0) };
  };
  const out = [...groups, { id: 'other', label: 'Khác' }].map((g) => ({ id: g.id, label: g.label, items: [] }));
  menu.forEach((m, n) => {
    const x = info(m);
    out.find((g) => g.id === x.gid).items.push({ ...m, icon: x.icon, pos: x.pos, n });
  });
  for (const g of out) g.items.sort((a, b) => a.pos - b.pos || a.n - b.n);
  return out.filter((g) => g.items.length);
}
