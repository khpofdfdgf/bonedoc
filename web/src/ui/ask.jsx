// Hộp hỏi thay cho confirm()/prompt() của trình duyệt. Trả Promise, gọi được ở bất cứ đâu.
//   if (!(await confirmBox('Xóa mục này?', { danger: true }))) return;
//   const reason = await promptBox('Lý do hủy', { required: true, multiline: true }); if (reason == null) return;
// promptBox trả chuỗi (đã trim) hoặc null khi bấm Hủy. <AskHost /> đặt một lần trong khung.
import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal.jsx';
import { Button } from './basic.jsx';

const subs = new Set();
let queue = [];
const emit = () => subs.forEach((f) => f(queue[0] || null));

function ask(kind, message, opts = {}) {
  return new Promise((resolve) => {
    queue.push({ kind, message, opts, resolve, id: Math.random() });
    emit();
  });
}

export const confirmBox = (message, opts) => ask('confirm', message, opts);
export const promptBox = (message, opts) => ask('prompt', message, opts);

export function AskHost() {
  const [cur, setCur] = useState(null);
  const [val, setVal] = useState('');
  const [err, setErr] = useState('');
  const inRef = useRef(null);
  const okRef = useRef(null);
  useEffect(() => { subs.add(setCur); setCur(queue[0] || null); return () => subs.delete(setCur); }, []);
  useEffect(() => {
    if (!cur) return;
    setVal(cur.opts.value != null ? String(cur.opts.value) : '');
    setErr('');
    setTimeout(() => (cur.kind === 'prompt' ? inRef.current : okRef.current)?.focus(), 30);
  }, [cur]);
  if (!cur) return null;
  const { kind, message, opts } = cur;
  const done = (result) => { queue = queue.slice(1); cur.resolve(result); emit(); };
  const submit = (e) => {
    e?.preventDefault();
    if (kind === 'confirm') return done(true);
    const v = val.trim();
    if (opts.required && !v) { setErr('Cần nhập nội dung'); inRef.current?.focus(); return; }
    if (opts.pattern && v && !new RegExp(opts.pattern).test(v)) { setErr(opts.patternMessage || 'Giá trị chưa đúng định dạng'); return; }
    done(v);
  };
  const cancel = () => done(kind === 'confirm' ? false : null);
  const Input = opts.multiline ? 'textarea' : 'input';
  return (
    <Modal open key={cur.id} title={opts.title || (kind === 'confirm' ? 'Xác nhận' : 'Nhập thông tin')} icon={opts.danger ? 'alert-triangle' : kind === 'confirm' ? 'info' : 'edit'} onClose={cancel}
      footer={<>
        <Button onClick={cancel}>{opts.cancelText || 'Hủy'}</Button>
        <Button ref={okRef} variant={opts.danger ? 'danger' : 'pri'} icon={opts.danger ? 'trash' : 'check'} type="submit" form="ask-form">{opts.okText || 'Đồng ý'}</Button>
      </>}>
      <form id="ask-form" onSubmit={submit} noValidate>
        <p style={{ marginTop: 0, whiteSpace: 'pre-wrap' }}>{message}</p>
        {kind === 'prompt' && (
          <label className="stack">
            {opts.label}
            <Input ref={inRef} value={val} onChange={(e) => { setVal(e.target.value); setErr(''); }} type={opts.multiline ? undefined : opts.type || 'text'}
              placeholder={opts.placeholder} maxLength={opts.maxLength} inputMode={opts.inputMode} />
          </label>
        )}
        {err && <div className="field-err" role="alert">{err}</div>}
      </form>
    </Modal>
  );
}
