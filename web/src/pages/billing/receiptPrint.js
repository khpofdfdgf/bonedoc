// In phiếu thu viện phí trong cửa sổ in. MỌI dữ liệu chèn vào HTML đều qua esc().
import { fin, METHODS } from './common.js';
import { esc, money } from '../../lib/format.js';
import { printHtml } from '../../lib/print.js';

export function receiptHtml(p) {
  const pays = (p.payments || []).filter((x) => x.kind === 'pay');
  return `<h3 style="text-align:center">PHIẾU THU VIỆN PHÍ</h3><p style="text-align:center">${esc(p.label)} - ${esc(p.code)}</p>
    <p>Người bệnh: ${esc(p.patient?.full_name || '')}</p><hr>${(p.items || []).map((i) => `<div>${esc(i.name)} x${esc(i.qty)} <span style="float:right">${esc(money(i.patient_amount))}</span></div>`).join('')}<hr>
    <div>Tổng: ${esc(money(p.subtotal))}</div><div>BHYT chi trả: ${esc(money(p.bhyt_pay))}</div>${p.third_pay ? `<div>Bên thứ ba chi trả: ${esc(money(p.third_pay))}</div>` : ''}<div>Giảm giá: ${esc(money(p.discount))}</div>
    ${p.insurance ? `<hr><div>Bảo hiểm: ${esc(p.insurance.plan_name)} (HĐ ${esc(p.insurance.policy_no)})</div><div>Bảo hiểm chi trả: ${esc(money(p.insurance.insurer_amount))}</div><div>Người bệnh trả: ${esc(money(p.insurance.patient_amount))}</div><hr>` : ''}
    <div><b>Người bệnh phải trả: ${esc(money(p.patient_due))}</b></div><div>Đã thu: ${esc(money(p.paid))} · Còn: ${esc(money(p.outstanding))}</div><hr>
    ${pays.map((x) => `<div>${esc(METHODS[x.method] || x.method)}: ${esc(money(x.amount))}</div>`).join('')}`;
}

export async function printReceipt(id) {
  const p = await fin(`/receipts/${id}/print`);
  return printHtml(p.code, receiptHtml(p), { css: 'body{font:13px monospace;width:300px}' });
}
