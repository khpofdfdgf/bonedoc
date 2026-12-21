// Mã dùng chung của nhóm A2 (báo cáo quản trị): biểu mẫu chọn kỳ + hook tải theo bộ lọc.
import { useState } from 'react';
import { useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { qs } from '../../lib/format.js';
import { Button, Field } from '../../ui/index.js';

// Tải GET theo bộ lọc; áp dụng lại cùng bộ lọc thì tải lại. Trả [state, apply, filter].
export function useFiltered(path, initial) {
  const [q, setQ] = useState(initial);
  const st = useApi(path + qs(q));
  const apply = (o) => { if (qs(o) === qs(q)) st.reload(); else setQ(o); };
  return [st, apply, q];
}

// <PeriodForm init={{ from, to }} onApply={apply} actions={<Button>..</Button>} extra={<Field>..</Field>}>
// actions: hàm (đọc bộ lọc hiện tại của biểu mẫu) -> phần tử, để nút xuất lấy đúng giá trị đang nhập.
export function PeriodForm({ init, onApply, extra, actions, busy }) {
  return (
    <form className="toolbar" onSubmit={(e) => { e.preventDefault(); onApply(formData(e.currentTarget)); }}>
      <Field label="Từ ngày"><input name="from" type="date" defaultValue={init.from} /></Field>
      <Field label="Đến ngày"><input name="to" type="date" defaultValue={init.to} /></Field>
      {extra}
      <Button variant="pri" type="submit" icon="search" busy={busy}>Xem báo cáo</Button>
      {actions && actions((el) => formData(el.closest('form')))}
    </form>
  );
}
