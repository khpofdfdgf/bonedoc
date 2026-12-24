// Đầu đọc mã vạch / QR cắm USB hoặc Bluetooth giả làm bàn phím: gõ cả mã rất nhanh rồi nhấn Enter.
//   useScanner((code) => ..., { enabled, minLength })   // lắng nghe cả trang, kể cả khi không có ô nào đang chọn
// Nhận diện "một đợt quét": các phím cách nhau <= GAP_MS, đủ minLength ký tự, kết thúc bằng Enter. Người gõ tay (chậm hơn) không bị coi là quét.
// Ký tự của đợt quét rơi vào ô đang chọn thì được trả về nguyên trạng (trừ ô đó chính là nơi nhận mã: hàm xử lý tự điền).
// Enter của đợt quét bị chặn nên không làm form (thu tiền) gửi đi ngoài ý muốn.
import { useEffect, useRef } from 'react';

export const GAP_MS = 45;        // khoảng cách tối đa giữa hai phím trong một đợt quét (người gõ nhanh nhất cũng chậm hơn)
export const MIN_LEN = 5;

const editable = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(el.type)) || el.isContentEditable);

// Đặt lại giá trị ô nhập theo cách React nhận biết.
function restore(el, value) {
  try {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } catch { /* ô không cho đặt lại: bỏ qua */ }
}

// Chuẩn hóa nội dung quét: bỏ khoảng trắng và ký tự điều khiển ở hai đầu.
export const cleanScan = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();

export function useScanner(onScan, { enabled = true, minLength = MIN_LEN } = {}) {
  const cb = useRef(onScan);
  cb.current = onScan;
  useEffect(() => {
    if (!enabled) return undefined;
    let buf = '', last = 0, fast = 0, el = null, before = '';
    const reset = () => { buf = ''; fast = 0; el = null; before = ''; };
    const onKey = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      const now = performance.now();
      if (e.key === 'Enter') {
        const ok = buf.length >= minLength && fast >= buf.length - 1 && now - last <= GAP_MS * 3;
        if (ok) {
          e.preventDefault(); e.stopPropagation();
          const code = buf, target = el, was = before;
          reset();
          if (editable(target) && target.value !== was && !target.hasAttribute('data-scan-target')) restore(target, was);   // trả lại ô như trước khi các ký tự quét rơi vào
          cb.current?.(code, target);
        } else reset();
        return;
      }
      if (e.key.length !== 1) return;                   // phím điều khiển (Shift, mũi tên...): không đụng vào đợt quét
      if (buf && now - last > GAP_MS) reset();           // quá chậm: đây là người gõ
      if (!buf) { el = document.activeElement; before = editable(el) ? el.value : ''; }
      else if (now - last <= GAP_MS) fast++;
      buf += e.key; last = now;
      if (fast >= 3) { e.preventDefault(); e.stopPropagation(); }   // đã chắc là máy quét: các ký tự sau không rơi vào ô nhập
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled, minLength]);
}
