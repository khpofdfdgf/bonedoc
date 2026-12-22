// Ô nhập đúng kiểu cho cấu hình chung: chữ, đoạn dài, SĐT, email, địa chỉ web, số, giờ, chọn, bật / tắt.
// Kiểu và giới hạn do máy chủ khai báo (modules/setup/config-schema.js) và gửi kèm ở GET /api/adm/config (fields). Máy chủ vẫn kiểm lại từng ô;
// lỗi trả về { field } nên hiện đúng dưới ô sai (errors[tên khóa]).
import { Field } from '../../ui/index.js';

const INPUT = {
  text: { type: 'text' }, phone: { type: 'tel', inputMode: 'tel', autoComplete: 'off' }, email: { type: 'email', inputMode: 'email', autoComplete: 'off' },
  url: { type: 'url', inputMode: 'url', autoComplete: 'off', placeholder: 'https://' }, int: { type: 'text', inputMode: 'numeric' }, time: { type: 'time' },
};

// Một ô. meta = fields[khóa]; value = giá trị đang có; extra = nội dung thêm sau nhãn (vd. thẻ "Ghi đè").
export function SettingField({ name, meta, value, disabled, error, extra }) {
  const m = meta || { type: 'text', label: name };
  const label = <>{m.label}{m.unit && !String(m.label).includes('(') ? ` (${m.unit})` : ''} {extra}</>;
  const hint = m.type === 'int' && (m.min != null || m.maxN != null) ? `${m.desc ? m.desc + ' ' : ''}Từ ${m.min ?? 0} đến ${m.maxN ?? '…'}.` : m.desc || undefined;
  const common = { name, disabled, 'aria-invalid': error ? true : undefined, 'data-setting': name };
  let control;
  if (m.type === 'textarea') control = <textarea {...common} rows={3} maxLength={m.max} defaultValue={value ?? ''} />;
  else if (m.type === 'select') {
    const opts = [...(m.options || [])];
    if (value && !opts.some(([v]) => v === value)) opts.push([value, value]);   // giá trị cũ ngoài danh sách vẫn hiện, không bị mất
    control = <select {...common} defaultValue={value ?? ''}><option value="">(chưa chọn)</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  } else if (m.type === 'bool') control = <select {...common} defaultValue={value ?? ''}><option value="">(chưa chọn)</option><option value="1">Bật</option><option value="0">Tắt</option></select>;
  else control = <input {...common} {...(INPUT[m.type] || INPUT.text)} maxLength={m.max} defaultValue={value ?? ''} />;
  return <Field label={label} hint={hint} error={error} style={m.type === 'textarea' ? { gridColumn: '1 / -1' } : undefined}>{control}</Field>;
}

// Nhóm các khóa theo mục (Thông tin phòng khám, Mẫu in...) giữ thứ tự khai báo.
export function groupFields(keys, fields) {
  const groups = [];
  for (const k of Object.keys(keys)) {
    const g = fields?.[k]?.group || 'Khác';
    let x = groups.find((y) => y.name === g);
    if (!x) groups.push(x = { name: g, keys: [] });
    x.keys.push(k);
  }
  return groups;
}
