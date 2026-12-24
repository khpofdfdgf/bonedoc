// Hiện mã voucher cho thu ngân quẹt: toàn màn hình, mã QR + mã vạch Code 128 + mã chữ to; giữ màn hình sáng (Wake Lock) khi trình duyệt có.
// Nội dung mã QR và mã vạch là chính mã voucher, nên máy quét nào cũng đọc được và thu ngân gõ tay cũng được.
import { useEffect, useState } from 'react';
import { href, money, usePapi } from '../lib.js';
import { Btn, Icon, Load, Svg } from '../ui.jsx';
import { runs } from '../vc/code128.mjs';
import '../vc/vc.css';

export const tab = 'account';

export function Barcode({ text, height = 60 }) {
  let r;
  try { r = runs(text); } catch { return null; }
  const quiet = 10, w = r.width + quiet * 2;
  const d = r.runs.map((x) => `M${x.x + quiet} 0h${x.w}v${height}h-${x.w}z`).join('');
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={`Mã vạch ${text}`} data-barcode={text}>
      <rect width={w} height={height} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

// Giữ màn hình sáng; trả về 'on' | 'off' | 'none' (trình duyệt không hỗ trợ).
function useWakeLock() {
  const [st, setSt] = useState('off');
  useEffect(() => {
    if (!('wakeLock' in navigator)) { setSt('none'); return undefined; }
    let lock = null, dead = false;
    const req = async () => {
      if (dead || document.visibilityState !== 'visible') return;
      try { lock = await navigator.wakeLock.request('screen'); if (!dead) setSt('on'); lock.addEventListener?.('release', () => { if (!dead) setSt('off'); }); } catch { if (!dead) setSt('off'); }
    };
    const vis = () => { if (document.visibilityState === 'visible') req(); };
    req();
    document.addEventListener('visibilitychange', vis);
    return () => { dead = true; document.removeEventListener('visibilitychange', vis); lock?.release?.().catch?.(() => {}); };
  }, []);
  return st;
}

export default function VoucherShow({ params, profile }) {
  const t = String(params.t || ''), c = String(params.c || '');
  const st = usePapi(t && c ? `/vouchers/${encodeURIComponent(t)}/${encodeURIComponent(c)}${profile ? '?profile_id=' + profile.id : ''}` : null);
  const wake = useWakeLock();
  const close = () => { location.hash = href('vouchers'); };
  return (
    <div className="vc-show" data-voucher-show={c}>
      <Load s={st}>{(v) => {
        const usable = v.state === 'active';
        return (
          <>
            <div className="vc-show-head">
              <h1>{v.program}<small>{v.tenant_name}</small></h1>
              <button type="button" className="vc-show-x" aria-label="Đóng" onClick={close}><Icon name="x" size={24} /></button>
            </div>
            <p className="vc-show-disc">{v.discount_text}</p>
            {usable || v.state === 'paused' ? (
              <>
                {v.state === 'paused' ? <p className="vc-show-note" role="status">{v.note || 'Chương trình đang tạm dừng'}: chưa dùng được lúc này.</p> : null}
                <Svg html={v.qr_svg} className="vc-show-qr" label={`Mã QR của voucher ${v.code}`} />
                <div className="vc-bars"><Barcode text={v.code} /></div>
                <p className="vc-show-code" data-code={v.code}>{v.code}</p>
                <p className="vc-show-meta">Đưa mã này cho thu ngân quẹt{v.expires_at ? ` · Hạn dùng ${v.expires_at.split('-').reverse().join('/')}` : ''}{v.amount_vnd ? ` · Tối đa ${money(v.amount_vnd)}` : ''}</p>
              </>
            ) : (
              <p className="vc-show-note bad" role="alert">{v.state === 'used' ? 'Voucher này đã dùng, không quẹt được nữa.' : 'Voucher này đã hết hạn.'}</p>
            )}
            <ul className="vc-show-conds">{v.conditions.map((x) => <li key={x}>{x}</li>)}</ul>
            {wake === 'on' ? <p className="vc-show-awake">Màn hình đang được giữ sáng.</p> : null}
            {wake !== 'on' && usable ? <p className="vc-show-awake">Chạm vào màn hình trước khi đưa cho thu ngân để màn hình không tự tắt.</p> : null}
            <Btn kind="secondary" block onClick={close}>Đóng</Btn>
          </>
        );
      }}</Load>
    </div>
  );
}
