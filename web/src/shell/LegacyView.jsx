// TẠM THỜI: chạy trang giao diện cũ trong khung React (xem legacy/shim.js). data-legacy giúp kịch bản kiểm tra đếm trang chưa chuyển.
import { useEffect, useRef } from 'react';
import { useSession } from '../lib/session.js';
import { esc } from '../lib/format.js';
import { installShim, loadLegacy, setCurrent } from '../legacy/shim.js';

export default function LegacyView({ id }) {
  const ref = useRef(null);
  const session = useSession();
  useEffect(() => {
    const el = ref.current;
    let live = true;
    const App = installShim(session);
    setCurrent(id);
    el.innerHTML = '<p class="muted">Đang tải…</p>';
    loadLegacy(id).then(async (fn) => {
      if (!live) return;
      if (!fn) { el.innerHTML = `<div class="card">Chưa có giao diện cho mục này (${esc(id)}).</div>`; return; }
      try { await fn(el, App); } catch (e) {
        console.error(e);
        if (live && (!el.innerHTML.trim() || el.textContent === 'Đang tải…')) el.innerHTML = `<div class="card warn">${esc(e.message)}</div>`;
      }
    });
    return () => { live = false; setCurrent(null); el.innerHTML = ''; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={ref} data-legacy={id} />;
}
