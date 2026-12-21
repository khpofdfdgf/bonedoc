// Thư viện dùng chung của app nhân viên trên điện thoại (/m). Màn hình nhập từ đây:
//   import { api, useApi, useAction, useStaff, useSession, go, href, money, dmy, toast } from '../lib.js';
//   import { Screen, Section, Card, Item, Btn, Badge, Empty, Load, Sheet, Field, Input, Select, Check, Toggle, Chips, Svg, ask, Icon } from '../ui.js';
// API nhân viên như bản máy tính (/api/<module>/..., cookie sid, header X-Clinic tự gửi). 401 -> màn hình đăng nhập.
import { createContext, useContext } from 'react';

export { api, raw, ApiError, clinic } from '../lib/api.js';
export { useApi, useAction, useInterval, useDebounced, useStored } from '../lib/hooks.js';
export { go, href, useRoute, setParams } from '../lib/router.js';
export { money, num, date, day, dmy, today, addDays, qs, cx, esc } from '../lib/format.js';
export { useSession } from '../lib/session.js';
export { toast } from '../ui/toast.js';
export { whenText, daysUntil, ageOf } from '../patient/lib.js';

// { me, apps, app, setApp(key), reload(), logout() } do Shell.jsx cung cấp.
export const StaffCtx = createContext({ me: null, apps: [], app: null, setApp: () => {}, reload: () => {}, logout: () => {} });
export const useStaff = () => useContext(StaffCtx);

// Giờ UTC của SQLite ('YYYY-MM-DD HH:MM:SS') và giờ địa phương ('YYYY-MM-DDTHH:mm'): tsMs(s) -> ms, localStamp(s) -> 'YYYY-MM-DD HH:mm'.
export { SQLITE_UTC, tsMs, localStamp } from './time.js';

// Tuổi + giới gọn: "34 tuổi · Nam"
export const GENDER = { male: 'Nam', female: 'Nữ', other: 'Khác' };
export const ageGender = (dob, gender) => {
  if (!dob) return GENDER[gender] || '';
  const s = String(dob), y = +s.slice(0, 4), n = new Date();
  let a = n.getFullYear() - y;
  if (s.length >= 10) { const m = +s.slice(5, 7) - 1, d = +s.slice(8, 10); if (n.getMonth() < m || (n.getMonth() === m && n.getDate() < d)) a--; }
  return [a >= 0 ? `${a} tuổi` : null, GENDER[gender]].filter(Boolean).join(' · ');
};
