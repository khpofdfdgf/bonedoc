// Giải pháp theo loại phòng khám: /phan-mem/giai-phap và /phan-mem/giai-phap/<slug> (Đợt 9, nhóm PM).
import { ErrorBox, NotFound, PageLoading } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { softwarePath } from '../common/route.js';
import { Frame } from './frame.jsx';
import { Icon } from './art.jsx';
import { H1Section as Section, Md, ErrorOr } from './content.jsx';

export function SolutionsIndex() {
  const { data, error, loading, reload } = useJSON('/api/platform/public/software/solutions');
  if (loading && !data) return <PageLoading />;
  return (
    <Frame current="giai-phap" title="Giải pháp theo loại phòng khám - Bonedoc">
      <Section id="giai-phap" title="Giải pháp theo loại phòng khám" lead="Cùng một phần mềm, chọn các nhóm tính năng phù hợp với cách phòng khám bạn làm việc.">
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (
          <div className="sx-grid">
            {data.items.map((s) => (
              <article key={s.slug} className="sx-card sw-feat" data-solution={s.slug}>
                <Icon name={s.slug} /><h3><a href={softwarePath('giai-phap', s.slug)}>{s.name}</a></h3>
                <p>{s.description}</p>
              </article>
            ))}
          </div>
        )}
      </Section>
    </Frame>
  );
}

export function Solution({ slug }) {
  const { data, error, loading, reload } = useJSON('/api/platform/public/software/solutions/' + encodeURIComponent(slug));
  if (loading && !data) return <PageLoading />;
  if (error?.status === 404) return <NotFound />;
  return (
    <Frame current="giai-phap" title={data?.title}>
      <Section id="giai-phap" title={data?.name}>
        {data && <Icon name={slug} size={56} />}
        <ErrorOr error={error} onRetry={reload} />
        {data && (
          <>
            <Md html={data.html} />
            <h2 className="sx-sec-title" style={{ marginTop: 28 }}>Phần mềm có gì cho {data.name.toLowerCase()}</h2>
            <ul className="sw-list">{data.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
            <h2 className="sx-sec-title" style={{ marginTop: 28 }}>Nhóm tính năng liên quan</h2>
            <ul className="sw-list">{data.groups.map((g) => <li key={g.slug}><a href={softwarePath('tinh-nang', g.slug)}>{g.name}</a></li>)}</ul>
            <p className="sx-row" style={{ marginTop: 20 }}>
              <a className="sx-btn" href={softwarePath('bang-gia')}>Bảng giá</a>
              <a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Đăng ký dùng thử</a>
              <a className="sx-btn" href={softwarePath('giai-phap')}>Các giải pháp khác</a>
            </p>
          </>
        )}
      </Section>
    </Frame>
  );
}
