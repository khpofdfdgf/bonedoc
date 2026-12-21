// Cài app lên màn hình chính (PWA). BẢN TẠM — nhóm DK thay bằng bản thật (service worker, lời mời cài app).
// Hợp đồng (giữ nguyên khi thay):
//   registerPwa()      gọi một lần ở main.jsx
//   canInstall()       true khi trình duyệt cho cài (đã có sự kiện beforeinstallprompt) và app chưa cài
//   promptInstall()    hiện hộp cài của trình duyệt -> Promise<boolean>
//   isStandalone()     đang chạy như app đã cài
//   installHelp()      chuỗi hướng dẫn cài thủ công (iPhone: Chia sẻ > Thêm vào MH chính)
export function registerPwa() {}
export const canInstall = () => false;
export const promptInstall = async () => false;
export const isStandalone = () => typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
export const installHelp = () => '';
