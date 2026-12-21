// Quét mã QR bằng camera (BarcodeDetector, nếu trình duyệt hỗ trợ). Luôn có ô nhập tay/dán mã thay thế
// (đầu đọc mã vạch USB gõ như bàn phím nên cũng nhập được vào ô này).
// Dùng: QrScan.mount(hostEl, { label, placeholder, onText(text) }) -> { stop() }
window.QrScan = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const supported = () => 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  function mount(host, { label = 'Mã quét', placeholder = 'Quét hoặc dán mã rồi nhấn Enter', onText, camera = true } = {}) {
    let stream = null, raf = 0, stopped = false;
    host.innerHTML = `<div class="qs"><label>${esc(label)}<input class="qs-in" autocomplete="off" spellcheck="false" placeholder="${esc(placeholder)}"></label>
      ${camera && supported() ? '<button type="button" class="ghost qs-cam">Mở camera quét QR</button>' : (camera ? '<span class="muted qs-note">Trình duyệt chưa hỗ trợ quét bằng camera: nhập hoặc dán mã vào ô bên.</span>' : '')}
      <div class="qs-view" hidden><video playsinline muted width="280"></video><button type="button" class="ghost qs-stop">Đóng camera</button></div></div>`;
    const input = host.querySelector('.qs-in'), view = host.querySelector('.qs-view'), video = host.querySelector('video');
    const fire = (t) => { const v = String(t ?? '').trim(); if (v) { input.value = ''; onText?.(v); } };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fire(input.value); } });
    input.addEventListener('paste', () => setTimeout(() => { if (/[\r\n]/.test(input.value) || input.value.length > 30) fire(input.value); }, 0));
    const stopCam = () => { cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); stream = null; view.hidden = true; };
    host.querySelector('.qs-stop')?.addEventListener('click', stopCam);
    host.querySelector('.qs-cam')?.addEventListener('click', async () => {
      try {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = stream; await video.play(); view.hidden = false;
        const loop = async () => {
          if (stopped || !stream) return;
          try { const r = await det.detect(video); if (r.length) { const t = r[0].rawValue; stopCam(); return fire(t); } } catch { /* khung hình chưa sẵn sàng */ }
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch { stopCam(); window.App?.toast?.('Không mở được camera (cần cấp quyền). Hãy nhập mã bằng tay.', true); }
    });
    return { stop() { stopped = true; stopCam(); }, focus() { input.focus(); } };
  }
  return { mount, supported };
})();
