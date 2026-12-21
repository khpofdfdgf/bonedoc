// Hộp nhập nhanh (thay cho hộp tự dựng của trang cũ): nhiều ô, trả object qua onSubmit.
//   <FormDialog open title="Yêu cầu hoàn tiền" fields={[{ name: 'amount', label: 'Số tiền hoàn', type: 'number', required: true }]}
//     onSubmit={async (v) => {...}} onClose={() => ...} />
import { useId, useState } from 'react';
import { formData } from '../../lib/form.js';
import { Button, Field, FormGrid, Modal } from '../../ui/index.js';

export function FormDialog({ open, title, icon, fields, onSubmit, onClose, okText = 'Đồng ý', danger }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const v = formData(e.currentTarget);
    setBusy(true);
    try { await onSubmit(v); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} title={title} icon={icon} onClose={onClose}
      footer={<><Button onClick={onClose} icon="x">Hủy</Button><Button variant={danger ? 'danger' : 'pri'} type="submit" form={id} icon="check" busy={busy}>{okText}</Button></>}>
      <form id={id} onSubmit={submit}>
        <FormGrid>
          {fields.map((f, i) => (
            <Field key={f.name} label={f.label}>
              <input name={f.name} type={f.type || 'text'} defaultValue={f.value ?? ''} required={f.required} autoFocus={i === 0} min={f.min} />
            </Field>
          ))}
        </FormGrid>
      </form>
    </Modal>
  );
}
