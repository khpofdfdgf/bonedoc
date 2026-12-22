// Trang tải / cài app người bệnh: /tai-app[?pk=MÃ]. Xem docs/modules/getapp.md.
// - Mã QR do máy chủ tạo (SVG, chỉ chứa địa chỉ của chính máy chủ). Hướng dẫn cài theo hệ điều hành (tự nhận, bấm đổi được).
// - Nút "Cài app" chỉ hiện khi trình duyệt phát sự kiện beforeinstallprompt. Sự kiện này chỉ có khi trang nằm trong phạm vi manifest
//   của app (/app), nên ở /tai-app thường không có: quyết định là dẫn sang /app để cài (nút "Mở app để cài").
import { useEffect, useState } from 'react';
import { Page, SiteHeader, SiteFooter, Section, useTitle } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { APP_PATH, clinicPath } from '../common/route.js';
import { detectOs, OS_LIST, STEPS } from './os.js';
import './getapp.css';

const CODE_RE = /^[A-Za-z0-9]{2,20}$/;

export default function GetApp() {
  useTitle('Tải app Bonedoc cho người bệnh');
  const raw = new URLSearchParams(window.location.search).get('pk') || '';
  const pk = CODE_RE.test(raw) ? raw.toUpperCase() : '';
  const q = pk ? '?pk=' + encodeURIComponent(pk) : '';
  const info = useJSON('/api/platform/public/getapp' + q);
  const clinic = info.data?.clinic || null;
  const [os, setOs] = useState(() => detectOs(navigator.userAgent, navigator.maxTouchPoints));
  const [prompt, setPrompt] = useState(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setPrompt(e); };
    const onInstalled = () => { setPrompt(null); setDone(true); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const install = async () => {
    if (!prompt) return;
    prompt.prompt();
    try { const r = await prompt.userChoice; if (r?.outcome === 'accepted') setDone(true); } catch { /* người dùng đóng hộp */ }
    setPrompt(null);
  };
  const appHref = APP_PATH + q;

  return (
    <Page
      header={<SiteHeader brand="Bonedoc" href="/phan-mem" nav={clinic ? [{ key: 'pk', href: clinicPath(clinic.code), label: clinic.name }] : []} current="" />}
      footer={<SiteFooter links={[{ href: '/phan-mem', label: 'Về phần mềm Bonedoc' }]} />}
    >
      <section className="sx-hero ga-hero">
        <div className="sx-wrap ga-hero-in">
          <div className="ga-hero-text">
            <h1>App Bonedoc cho người bệnh</h1>
            <p className="sx-lead">
              {clinic ? <>Cài app để đặt khám tại <b>{clinic.name}</b>, xem kết quả, đơn thuốc và nhận nhắc lịch hẹn.</>
                : 'Đặt khám, xem kết quả, đơn thuốc và nhận nhắc lịch hẹn, tái khám ngay trên điện thoại hoặc máy tính.'}
            </p>
            <div className="sx-row ga-actions">
              {prompt && <button type="button" className="sx-btn sx-btn-pri" onClick={install}>Cài app</button>}
              <a className={'sx-btn' + (prompt ? '' : ' sx-btn-pri')} href={appHref}>{prompt ? 'Mở app trên web' : 'Mở app để cài hoặc dùng ngay'}</a>
            </div>
            {done && <p className="sx-ok" role="status">Đã cài xong. Mở app Bonedoc trên màn hình chính của bạn.</p>}
            <p className="sx-muted sx-small">Không cần tải từ cửa hàng. App cài thẳng từ trình duyệt, nhẹ và luôn là bản mới nhất.</p>
          </div>
          <figure className="ga-qr">
            <img src={'/api/platform/public/app-qr' + q} width="220" height="220" alt="Mã QR mở app Bonedoc. Quét bằng camera điện thoại." />
            <figcaption>Quét bằng camera điện thoại để mở app</figcaption>
          </figure>
        </div>
      </section>

      <Section id="cai" title="Cách cài app" lead="Chọn thiết bị của bạn.">
        <div className="ga-tabs" role="tablist" aria-label="Chọn thiết bị">
          {OS_LIST.map((o) => (
            <button key={o.key} type="button" role="tab" id={'ga-tab-' + o.key} aria-selected={os === o.key} aria-controls="ga-panel"
              className={'ga-tab' + (os === o.key ? ' on' : '')} onClick={() => setOs(o.key)}>{o.label}</button>
          ))}
        </div>
        <div className="sx-card ga-panel" role="tabpanel" id="ga-panel" aria-labelledby={'ga-tab-' + os}>
          <ol className="ga-steps">{STEPS[os].steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {STEPS[os].note && <p className="sx-note">{STEPS[os].note}</p>}
        </div>
      </Section>

      <Section id="cua-hang" tone="soft" title="Có trên cửa hàng ứng dụng không?">
        <p><b>Bản trên Google Play và App Store: đang chuẩn bị.</b> Trong lúc chờ, bạn dùng app bằng cách cài từ trình duyệt như hướng dẫn ở trên.</p>
      </Section>
    </Page>
  );
}
