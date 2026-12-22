// Bảng giá: đọc từ API công khai (gói đang bán). Giá trong CSDL là giá gốc; hợp đồng và hóa đơn là căn cứ cuối cùng.
import { ErrorBox, PageLoading } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { softwarePath } from '../common/route.js';
import { H1Section as Section } from './content.jsx';
import { Frame, money } from './frame.jsx';

const lim = (n, unit) => (n == null ? `Không giới hạn ${unit}` : `${n} ${unit}`);

function Plan({ p }) {
  const free = !p.price_month;
  return (
    <article className="sx-card sw-plan" data-plan={p.code}>
      <h3>{p.name}</h3>
      <p className="sw-price">{free ? 'Liên hệ' : money(p.price_month)}{!free && <small> / tháng</small>}</p>
      <p className="sw-price-year">{p.price_year ? `hoặc ${money(p.price_year)} / năm` : '\u00a0'}</p>
      <ul className="sw-lim" aria-label="Giới hạn">
        <li>{lim(p.max_regions, 'khu vực')}</li>
        <li>{lim(p.max_users, 'tài khoản nhân viên')}</li>
        <li>{lim(p.max_partners, 'tài khoản đối tác')}</li>
      </ul>
      <ul className="sw-ft" aria-label="Tính năng">{p.features.map((f) => <li key={f.key}>{f.label}</li>)}</ul>
      <a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Dùng thử trước</a>
    </article>
  );
}

export default function Pricing() {
  const { data, error, loading, reload } = useJSON('/api/platform/public/plans');
  if (loading && !data) return <PageLoading />;
  return (
    <Frame current="bang-gia" title="Bảng giá - Bonedoc">
      <Section id="bang-gia" title="Bảng giá" lead="Thuê bao theo tháng hoặc theo năm. Tất cả gói đều có hóa đơn điện tử. Cần thêm khu vực hoặc tài khoản thì liên hệ để mua thêm.">
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (data.plans.length
          ? <div className="sw-plans">{data.plans.map((p) => <Plan key={p.code} p={p} />)}</div>
          : <p className="sx-note">Bảng giá đang được cập nhật. Vui lòng <a href={softwarePath('dung-thu')}>để lại thông tin</a>, chúng tôi sẽ báo giá.</p>)}
        {data?.trial && (
          <div className="sx-card" style={{ marginTop: 20 }}>
            <h3>{data.trial.name}</h3>
            <p>Dùng thử miễn phí {data.trial.trial_days || data.trial_days} ngày, tối đa {data.trial.max_regions ?? '∞'} khu vực, {data.trial.max_users ?? '∞'} tài khoản nhân viên. Không cần thẻ thanh toán.</p>
            <a className="sx-btn" href={softwarePath('dung-thu')}>Đăng ký dùng thử</a>
          </div>
        )}
        <p className="sx-muted sx-small" style={{ marginTop: 16 }}>
          Giá tham khảo, tính bằng đồng Việt Nam. Thuế, phí dịch vụ đi kèm (nếu có) và điều kiện cụ thể được ghi trong hợp đồng và hóa đơn.
          Xem <a href={softwarePath('dieu-khoan')}>điều khoản sử dụng</a> (bản nháp).
        </p>
      </Section>
    </Frame>
  );
}
