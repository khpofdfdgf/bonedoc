import { useEffect, useState } from 'react';
import { subscribeToast } from './toast.js';
import { Icon } from './Icon.jsx';

// Đặt một lần trong khung. Giữ id="toast" và lớp "err" như giao diện cũ (CSS + kịch bản kiểm tra dùng).
export function Toaster() {
  const [t, setT] = useState(null);
  useEffect(() => subscribeToast(setT), []);
  if (!t) return null;
  return (
    <div id="toast" className={t.err ? 'err' : undefined} role={t.err ? 'alert' : 'status'} aria-live={t.err ? 'assertive' : 'polite'} style={{ display: 'flex' }}>
      <Icon name={t.err ? 'alert-triangle' : 'circle-check'} />
      <span>{t.message}</span>
    </div>
  );
}
