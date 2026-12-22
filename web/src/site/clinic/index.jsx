// Trang web công khai của một phòng khám: /pk/<MÃ>[/<trang>[/<slug>]]. Trang: '' (giới thiệu), dich-vu, bac-si, tin, lien-he;
// trang con theo slug: dich-vu/<slug>, bac-si/<slug>, tin/<slug> (slug cũ đã được máy chủ chuyển hướng 301 trước khi vào đây).
// Dữ liệu từ GET /api/public/site?clinic=MÃ (chỉ bản đã xuất bản; modules/site.js). Mỗi trang là một lần tải trang thật.
import './clinic.css';
import { Page, PageLoading, SiteHeader, SiteFooter, NotFound, useTitle } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { bookingPath, clinicPath, GETAPP_PATH } from '../common/route.js';
import { Home, Services, People, Contact, NewsList, ServiceDetail, PersonDetail, NewsDetail, findSub, mediaUrl } from './views.jsx';

const PAGES = { '': Home, 'dich-vu': Services, 'bac-si': People, tin: NewsList, 'lien-he': Contact };
const SUBS = { 'dich-vu': ServiceDetail, 'bac-si': PersonDetail, tin: NewsDetail };
const TITLES = { '': '', 'dich-vu': 'Dịch vụ và bảng giá', 'bac-si': 'Người hành nghề', tin: 'Tin và ưu đãi', 'lien-he': 'Liên hệ và giờ làm việc' };

function NoSite({ code }) {
  useTitle(`Chưa có trang web - ${code}`);
  return (
    <Page header={<SiteHeader brand="Bonedoc" href="/phan-mem" />} footer={<SiteFooter />}>
      <section className="sx-sec"><div className="sx-wrap sc-empty" data-sc="no-site">
        <h1>Phòng khám này chưa có trang web</h1>
        <p className="sx-lead">Trang web của phòng khám <strong>{code}</strong> chưa được xuất bản hoặc đã được gỡ.</p>
        <p><a className="sx-btn sx-btn-pri" href={bookingPath(code)}>Đặt lịch khám</a> <a className="sx-btn" href={GETAPP_PATH + '?pk=' + encodeURIComponent(code)}>Tải app</a></p>
      </div></section>
    </Page>
  );
}

export default function ClinicSite({ code, page, sub }) {
  const st = useJSON(`/api/public/site?clinic=${encodeURIComponent(code)}`);
  const d = st.data;
  const name = d?.clinic.name;
  const item = d && sub ? findSub(d, page, sub) : null;
  const itemName = item && (item.name || item.full_name || item.title);
  useTitle(!d ? null : sub ? (item ? item.meta_title || `${itemName} - ${name}` : null) : d.seo?.[page]?.title || (TITLES[page] ? `${TITLES[page]} - ${name}` : name));
  if (st.loading) return <PageLoading />;
  if ([401, 403, 404].includes(st.error?.status)) return <NoSite code={code} />;   // 401/403: mã phòng khám không có hoặc đang tạm khóa
  if (st.error) return <Page header={<SiteHeader brand={`Phòng khám ${code}`} href={clinicPath(code)} />} footer={<SiteFooter />}><div className="sx-wrap"><div className="sx-alert" role="alert"><p>{st.error.message}</p><button type="button" className="sx-btn" onClick={st.reload}>Thử lại</button></div></div></Page>;
  const View = sub ? item && SUBS[page] : PAGES[page];
  const exists = page === 'tin' ? !!d.news : true;
  if (!View || !exists) return <NotFound title="Không tìm thấy trang" />;

  const c = d.clinic;
  const nav = [{ key: '', href: clinicPath(code), label: 'Trang chủ' }];
  if (d.services.length) nav.push({ key: 'dich-vu', href: clinicPath(code, 'dich-vu'), label: 'Dịch vụ và giá' });
  if (d.people.length) nav.push({ key: 'bac-si', href: clinicPath(code, 'bac-si'), label: 'Người hành nghề' });
  if (d.news) nav.push({ key: 'tin', href: clinicPath(code, 'tin'), label: 'Tin và ưu đãi' });
  if (d.branches.length) nav.push({ key: 'lien-he', href: clinicPath(code, 'lien-he'), label: 'Liên hệ' });
  return (
    <Page
      header={<SiteHeader brand={c.name} href={clinicPath(code)} logo={c.logo ? mediaUrl(code, c.logo.id) : undefined} nav={nav} current={page}
        cta={c.booking_enabled ? { href: bookingPath(code), label: 'Đặt lịch khám' } : undefined} />}
      footer={(
        <SiteFooter links={[{ href: GETAPP_PATH + '?pk=' + encodeURIComponent(code), label: 'Tải app người bệnh' }, ...(c.booking_enabled ? [{ href: bookingPath(code), label: 'Đặt lịch khám' }] : [])]}>
          <p className="sc-foot-name">{c.name}</p>
          {d.branches.map((b) => (
            <p key={b.id} className="sc-foot-line">
              {b.name}{b.address ? ` - ${b.address}` : ''}{b.phone ? ` - ĐT ${b.phone}` : ''}{b.license_no ? ` - Giấy phép hoạt động: ${b.license_no}` : ''}
            </p>
          ))}
          {c.ad_cert_no && <p className="sc-foot-line">Số giấy xác nhận nội dung quảng cáo: {c.ad_cert_no}</p>}
        </SiteFooter>
      )}
    >
      <View d={d} code={code} item={item} />
    </Page>
  );
}
