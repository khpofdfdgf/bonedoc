// In một mẫu riêng (phiếu thu, thẻ bệnh nhân, đơn thuốc...) trong cửa sổ mới.
// bodyHtml là chuỗi HTML do trang tự ghép: MỌI giá trị từ dữ liệu phải qua esc() (lib/format.js).
//   printHtml(`Phiếu ${p.code}`, `<h3>PHIẾU THU</h3><p>${esc(p.patient.full_name)}</p>`, { css: 'body{font:13px monospace;width:300px}' })
// In cả trang đang xem: window.print() (CSS @media print đã ẩn thanh bên, thanh trên).
import { esc } from './format.js';
import { toast } from '../ui/toast.js';

export function printHtml(title, bodyHtml, { css = '', features = '', autoPrint = true } = {}) {
  const w = window.open('', '_blank', features);
  if (!w) { toast('Trình duyệt chặn cửa sổ in: cho phép cửa sổ bật lên rồi thử lại', true); return null; }
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>`
    + `<style>body{font-family:system-ui,"Segoe UI",Roboto,sans-serif;margin:16px;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left}${css}</style>`
    + `</head><body>${bodyHtml}</body></html>`);
  w.document.close();
  w.focus();
  if (autoPrint) w.print();
  return w;
}
