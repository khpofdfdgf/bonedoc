// Thông báo nhỏ góc màn hình. Gọi được ở bất cứ đâu (cả ngoài React): toast('Đã lưu'), toast('Lỗi...', true).
// <Toaster /> (trong khung) hiển thị thông báo mới nhất, giống #toast của giao diện cũ.
const subs = new Set();
let current = null;
let timer = null;

export function toast(message, isErr = false) {
  clearTimeout(timer);
  current = { message: String(message ?? ''), err: !!isErr, id: Date.now() + Math.random() };
  subs.forEach((f) => f(current));
  timer = setTimeout(() => { current = null; subs.forEach((f) => f(null)); }, isErr ? 6000 : 2500);
}

export function subscribeToast(fn) {
  subs.add(fn);
  fn(current);
  return () => subs.delete(fn);
}
