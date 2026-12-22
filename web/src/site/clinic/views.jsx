// Các trang của trang web phòng khám. Mỗi view nhận { d (dữ liệu công khai), code }.
import { useMemo, useState } from 'react';
import { Section } from '../common/Layout.jsx';
import { bookingPath, clinicPath, GETAPP_PATH } from '../common/route.js';

export const mediaUrl = (code, id) => `/api/public/site/media/${id}?clinic=${encodeURIComponent(code)}`;
const money = (v) => (v > 0 ? v.toLocaleString('vi-VN') + ' ₫' : 'Liên hệ');
const dateVi = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s.split('-').reverse().join('/') : '');
const initials = (n) => String(n || '?').replace(/^(BS|ThS|TS|DS|ĐD|KTV)\.?\s*/i, '').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();
const mapLink = (addr) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr);
const Paras = ({ text }) => String(text || '').split(/\n{2,}/).map((p, i) => <p key={i} style={{ whiteSpace: 'pre-line' }}>{p}</p>);

function Hours({ list }) {
  if (!list?.length) return null;
  return (
    <table className="sx-table sc-hours"><tbody>
      {list.map((h, i) => <tr key={i}><th scope="row">{h.label}</th><td>{h.open} - {h.close}</td></tr>)}
    </tbody></table>
  );
}

function Branch({ b }) {
  return (
    <article className="sx-card sc-branch" data-sc="branch">
      <h3>{b.name}</h3>
      {b.address && <p>{b.address} <a className="sc-maplink" href={mapLink(b.address)} target="_blank" rel="noopener noreferrer">Xem bản đồ (mở trang mới)</a></p>}
      {b.phone && <p>Điện thoại: <a href={'tel:' + b.phone.replace(/[^\d+]/g, '')}>{b.phone}</a></p>}
      {b.license_no && <p className="sx-muted sx-small">Giấy phép hoạt động khám chữa bệnh: {b.license_no}</p>}
      <Hours list={b.hours} />
      {b.note && <p className="sx-muted sx-small">{b.note}</p>}
    </article>
  );
}

function Person({ p, code }) {
  return (
    <article className="sx-card sc-person" data-sc="person">
      {p.photo
        ? <img className="sc-avatar" src={mediaUrl(code, p.photo.id)} alt={p.photo.alt || p.full_name} loading="lazy" />
        : <span className="sc-avatar sc-avatar-ph" aria-hidden="true">{initials(p.full_name)}</span>}
      <div className="sc-person-body">
        <h3>{p.full_name}</h3>
        <p className="sc-person-role">{[p.title, p.specialty].filter(Boolean).join(' - ')}</p>
        {p.license_no ? <p className="sx-small">Số giấy phép hành nghề: <strong>{p.license_no}</strong></p> : <p className="sx-small sx-muted">Số giấy phép hành nghề: đang cập nhật</p>}
        {p.branch?.name && <p className="sx-small sx-muted">Cơ sở: {p.branch.name}</p>}
        {p.bio && <p className="sx-small">{p.bio}</p>}
        {p.hours.length > 0 && (
          <details className="sc-det"><summary>Lịch làm việc</summary>
            <ul>{p.hours.map((h) => <li key={h}>{h}</li>)}</ul>
          </details>
        )}
      </div>
    </article>
  );
}

function News({ news }) {
  if (!news) return null;
  return (
    <Section id="tin" title="Tin và ưu đãi" tone="soft">
      <div className="sx-grid">
        {news.items.map((n, i) => (
          <article key={i} className="sx-card" data-sc="news">
            <h3>{n.title}</h3>
            {n.date && <p className="sx-muted sx-small">{dateVi(n.date)}</p>}
            <Paras text={n.body} />
          </article>
        ))}
      </div>
      <p className="sx-muted sx-small sc-adcert">Nội dung quảng cáo đã được cơ quan y tế xác nhận. Số giấy xác nhận: {news.ad_cert_no || 'đang cập nhật'}{news.ad_cert_date ? `, ngày ${dateVi(news.ad_cert_date)}` : ''}.</p>
    </Section>
  );
}

export function Home({ d, code }) {
  const c = d.clinic;
  const preview = d.services.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))).slice(0, 6);
  return (
    <>
      <header className={'sx-hero sc-hero' + (c.cover ? ' sc-hero-img' : '')} style={c.cover ? { backgroundImage: `linear-gradient(rgba(10,40,30,.55), rgba(10,40,30,.55)), url("${mediaUrl(code, Number(c.cover.id))}")` } : undefined} role="img" aria-label={c.cover?.alt || undefined}>
        <div className="sx-wrap">
          <h1 data-sc="name">{c.name}</h1>
          {c.tagline && <p className="sx-lead sc-tag">{c.tagline}</p>}
          <p className="sx-row">
            {c.booking_enabled && <a className="sx-btn sx-btn-pri" href={bookingPath(code)}>Đặt lịch khám</a>}
            <a className="sx-btn" href={GETAPP_PATH + '?pk=' + encodeURIComponent(code)}>Tải app</a>
          </p>
        </div>
      </header>
      {c.about && <Section id="gioi-thieu" title="Giới thiệu"><div className="sc-about"><Paras text={c.about} /></div></Section>}
      {c.gallery.length > 0 && (
        <Section id="hinh-anh" title="Hình ảnh" tone="soft">
          <div className="sc-gallery">{c.gallery.map((g) => <img key={g.id} src={mediaUrl(code, g.id)} alt={g.alt || ''} loading="lazy" />)}</div>
        </Section>
      )}
      {preview.length > 0 && (
        <Section id="dich-vu" title="Dịch vụ và giá" lead="Một số dịch vụ. Bảng giá đầy đủ ở trang Dịch vụ.">
          <div className="sx-table-wrap"><table className="sx-table"><tbody>
            {preview.map((s) => <tr key={s.id}><td>{s.name}<span className="sx-muted sx-small"> · {s.group}</span></td><td className="sc-price">{money(s.price)}</td></tr>)}
          </tbody></table></div>
          <p><a className="sx-btn" href={clinicPath(code, 'dich-vu')}>Xem bảng giá đầy đủ</a></p>
        </Section>
      )}
      {d.people.length > 0 && (
        <Section id="nguoi-hanh-nghe" title="Người hành nghề" tone="soft">
          <div className="sx-grid sc-people">{d.people.slice(0, 4).map((p) => <Person key={p.id} p={p} code={code} />)}</div>
          {d.people.length > 4 && <p><a className="sx-btn" href={clinicPath(code, 'bac-si')}>Xem tất cả ({d.people.length})</a></p>}
        </Section>
      )}
      <News news={d.news} />
      {d.branches.length > 0 && (
        <Section id="lien-he" title="Địa chỉ và giờ làm việc">
          <div className="sx-grid">{d.branches.map((b) => <Branch key={b.id} b={b} />)}</div>
        </Section>
      )}
    </>
  );
}

export function Services({ d }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    return d.services.filter((g) => !cat || g.key === cat).map((g) => ({ ...g, items: g.items.filter((i) => !t || i.name.toLowerCase().includes(t)) })).filter((g) => g.items.length);
  }, [d, q, cat]);
  return (
    <Section title="Dịch vụ và bảng giá" lead="Giá theo bảng giá đang áp dụng của phòng khám. Giá có thể thay đổi, vui lòng gọi hoặc hỏi tại quầy để biết giá chính xác.">
      <div className="sc-filter">
        <label className="sx-field"><span>Tìm dịch vụ</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ví dụ: siêu âm" data-sc="search" /></label>
        <label className="sx-field"><span>Nhóm</span>
          <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Tất cả nhóm</option>{d.services.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
        </label>
      </div>
      {groups.length === 0 && <p className="sx-muted" role="status">Không có dịch vụ phù hợp.</p>}
      {groups.map((g) => (
        <div key={g.key} className="sc-group">
          <h3>{g.label}</h3>
          <div className="sx-table-wrap"><table className="sx-table"><thead><tr><th scope="col">Dịch vụ</th><th scope="col" className="sc-price">Giá</th></tr></thead><tbody>
            {g.items.map((s) => <tr key={s.id} data-sc="service"><td>{s.name}</td><td className="sc-price">{money(s.price)}</td></tr>)}
          </tbody></table></div>
        </div>
      ))}
    </Section>
  );
}

export function People({ d, code }) {
  return (
    <Section title="Người hành nghề" lead="Danh sách người khám, chữa bệnh tại phòng khám, kèm số giấy phép hành nghề và lịch làm việc.">
      <div className="sx-grid sc-people">{d.people.map((p) => <Person key={p.id} p={p} code={code} />)}</div>
    </Section>
  );
}

export function Contact({ d, code }) {
  const c = d.clinic;
  return (
    <Section title="Liên hệ và giờ làm việc">
      <div className="sx-grid">{d.branches.map((b) => <Branch key={b.id} b={b} />)}</div>
      {c.contact_email && <p>Email phòng khám: <a href={'mailto:' + c.contact_email}>{c.contact_email}</a></p>}
      <p className="sx-row">
        {c.booking_enabled && <a className="sx-btn sx-btn-pri" href={bookingPath(code)}>Đặt lịch khám</a>}
        <a className="sx-btn" href={GETAPP_PATH + '?pk=' + encodeURIComponent(code)}>Tải app</a>
      </p>
    </Section>
  );
}
