// Mã dùng chung của nhóm P1 (kho thuốc, nhà cung cấp, danh mục thuốc, hàng hoàn, báo cáo dược).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { downloadUrl } from '../../lib/download.js';
import { Button, Tag } from '../../ui/index.js';

// Tải nhiều URL GET song song (lỗi không toast, trang hiện bằng <Async>). url rỗng/null được bỏ qua (trả null).
//   const st = useMulti(['/api/a', canX ? '/api/b' : null]);  <Async state={st}>{([a, b]) => ...}</Async>
export function useMulti(urls) {
  const key = urls.map((u) => u || '').join('|');
  const [s, setS] = useState({ data: undefined, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setS((x) => ({ ...x, loading: true, error: null }));
    Promise.all(urls.map((u) => (u ? api(u, 'GET', undefined, { quiet: true }) : Promise.resolve(null)))).then(
      (data) => { if (live) setS({ data, error: null, loading: false }); },
      (error) => { if (live) setS((x) => ({ ...x, error, loading: false })); },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...s, reload };
}

// Nút tải tệp CSV từ API (kèm cookie phiên)
export function DownloadButton({ url, name, children = 'Xuất CSV' }) {
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await downloadUrl(url, name); } catch { /* đã có toast */ } finally { setBusy(false); } };
  return <Button icon="download" busy={busy} onClick={go}>{children}</Button>;
}

// Nhãn trạng thái theo bảng { mã: [tone, chữ] }
export function StatusTag({ map, v }) {
  const m = map[v];
  return <Tag tone={m ? m[0] || undefined : undefined}>{m ? m[1] : v}</Tag>;
}

// Bỏ trường rỗng khỏi object gửi lên API
export function compact(o) {
  const r = { ...o };
  for (const k of Object.keys(r)) if (r[k] === '' || r[k] === null || r[k] === undefined) delete r[k];
  return r;
}

let uid = 0;
export const newLine = (o = {}) => ({ uid: ++uid, ...o });

// Ô số trong dòng: '' -> null
export const numVal = (v) => (v === '' ? null : Number(v));

export const TabNote = ({ children }) => <p className="muted">{children}</p>;
