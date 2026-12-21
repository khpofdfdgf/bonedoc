// Đọc form thành object (giống App.form của giao diện cũ, thêm xử lý radio).
// Dùng với form không điều khiển (uncontrolled):
//   <form onSubmit={(e) => { e.preventDefault(); const o = formData(e.currentTarget); ... }}>
//     <input name="full_name" defaultValue={p.full_name} />
// Quy tắc: checkbox -> true/false; number -> số hoặc null khi trống; select multiple -> mảng; radio -> giá trị đang chọn.
export function formData(f) {
  const form = f && f.currentTarget ? f.currentTarget : f;
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; else if (!(el.name in o)) o[el.name] = null; }
    else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value);
    else if (el.multiple) o[el.name] = [...el.selectedOptions].map((x) => x.value);
    else if (el.type === 'file' || el.type === 'submit' || el.type === 'button') continue;
    else o[el.name] = el.value;
  }
  return o;
}

// Đọc tệp người dùng chọn thành data URL (ảnh, PDF gửi lên máy chủ dạng JSON).
export function readAsDataUrl(file) {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error || new Error('Không đọc được tệp'));
    r.readAsDataURL(file);
  });
}

// Đọc tệp văn bản (CSV...).
export function readAsText(file, encoding = 'utf-8') {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error || new Error('Không đọc được tệp'));
    r.readAsText(file, encoding);
  });
}
