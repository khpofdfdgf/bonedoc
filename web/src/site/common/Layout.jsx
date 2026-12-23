// Khung chung của trang web công khai: đầu trang (thương hiệu + menu), thân, chân trang, khối nội dung, trạng thái tải/lỗi.
// Mỗi phần (clinic / software / getapp) tự truyền thương hiệu và menu của mình. Lớp CSS chung có tiền tố sx- (site.css);
// mỗi phần dùng tiền tố riêng trong tệp CSS của mình: sc- (phòng khám), sw- (phần mềm), ga- (tải app).
import { useEffect, useState } from 'react';
import { SSR_HTML } from './ssr.js';

// Tiêu đề tab trình duyệt (máy chủ đã chèn sẵn tiêu đề cho máy tìm kiếm; gọi lại khi nội dung tải xong).
export function useTitle(title) { useEffect(() => { if (title) document.title = title; }, [title]); }

function Mark() {
  return (
    <svg className="sx-mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="#fff" />
    </svg>
  );
}

// nav: [{ key, href, label }] ; current: key đang mở ; cta: { href, label } nút nổi bật bên phải
// top: { label, links: [{ key, href, label }] } dải mảnh trên đầu trang (vd. Đăng nhập: Phòng khám, Bệnh nhân), cuộn đi cùng trang
export function SiteHeader({ brand, href = '/', logo, nav = [], current, cta, top }) {
  const [open, setOpen] = useState(false);
  return (
    <>
    {top && top.links?.length > 0 && (
      <div className="sx-top">
        <nav className="sx-wrap sx-top-in" aria-label={String(top.label || 'Liên kết nhanh').replace(/:$/, '')}>
          {top.label && <span className="sx-top-label">{top.label}</span>}
          {top.links.map((l) => <a key={l.key || l.href} className="sx-top-btn" href={l.href} data-top={l.key}>{l.label}</a>)}
        </nav>
      </div>
    )}
    <header className="sx-head">
      <div className="sx-wrap sx-head-in">
        <a className="sx-brand" href={href}>
          {logo ? <img src={logo} alt="" className="sx-logo" /> : <Mark />}
          <span className="sx-brand-name">{brand}</span>
        </a>
        {(nav.length > 0 || cta) && (
          <button type="button" className="sx-menu-btn" aria-expanded={open} aria-controls="sx-nav" onClick={() => setOpen((v) => !v)}>
            <span aria-hidden="true">☰</span> Menu
          </button>
        )}
        <nav id="sx-nav" className={'sx-nav' + (open ? ' open' : '')} aria-label="Các trang">
          {nav.map((n) => <a key={n.key || n.href} href={n.href} aria-current={current && current === n.key ? 'page' : undefined}>{n.label}</a>)}
          {cta && <a className="sx-btn sx-btn-pri" href={cta.href}>{cta.label}</a>}
        </nav>
      </div>
    </header>
    </>
  );
}

// links: [{ href, label }] ; children: thông tin pháp lý (tên đơn vị, địa chỉ, giấy phép...)
export function SiteFooter({ children, links = [] }) {
  return (
    <footer className="sx-foot">
      <div className="sx-wrap">
        {children}
        {links.length > 0 && <nav className="sx-foot-links" aria-label="Liên kết">{links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}</nav>}
        <p className="sx-foot-by">Phát triển trên nền tảng <a href="/">Bonedoc</a></p>
      </div>
    </footer>
  );
}

export function Page({ header, footer, children }) {
  return (
    <>
      <a className="sx-skip" href="#sx-main">Bỏ qua menu</a>
      {header}
      <main id="sx-main" className="sx-main" tabIndex={-1}>{children}</main>
      {footer}
    </>
  );
}

// Khối nội dung có tiêu đề. tone: 'soft' (nền nhạt) | 'brand' (nền màu thương hiệu) | undefined
export function Section({ id, title, lead, tone, children, className = '' }) {
  return (
    <section id={id} className={`sx-sec${tone ? ' sx-sec-' + tone : ''} ${className}`.trim()} aria-labelledby={title && id ? id + '-t' : undefined}>
      <div className="sx-wrap">
        {title && <h2 id={id ? id + '-t' : undefined} className="sx-sec-title">{title}</h2>}
        {lead && <p className="sx-lead">{lead}</p>}
        {children}
      </div>
    </section>
  );
}

export function Loading({ text = 'Đang tải…' }) {
  return <div className="sx-wrap sx-loading" role="status">{text}</div>;
}

// Màn chờ của CẢ TRANG (lần tải đầu): hiện nội dung máy chủ đã dựng sẵn (common/ssr.js) nếu có, không thì "Đang tải…".
// Chỉ dùng cho lần tải đầu của trang, không dùng cho khối nhỏ bên trong (sẽ hiện lặp cả trang).
export function PageLoading() {
  if (!SSR_HTML) return <Loading />;
  return <div aria-busy="true" dangerouslySetInnerHTML={{ __html: SSR_HTML }} />;
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="sx-wrap">
      <div className="sx-alert" role="alert">
        <p>{error?.message || 'Có lỗi xảy ra.'}</p>
        {onRetry && <button type="button" className="sx-btn" onClick={onRetry}>Thử lại</button>}
      </div>
    </div>
  );
}

export function NotFound({ title = 'Không tìm thấy trang', children }) {
  useTitle(title + ' - Bonedoc');
  return (
    <Page header={<SiteHeader brand="Bonedoc" href="/" />} footer={<SiteFooter />}>
      <Section title={title}>
        {children || <p>Địa chỉ này không có hoặc đã đổi. <a href="/">Về trang Bonedoc</a></p>}
      </Section>
    </Page>
  );
}
