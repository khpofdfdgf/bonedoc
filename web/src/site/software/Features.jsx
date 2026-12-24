// Tính năng: /phan-mem/tinh-nang (danh sách nhóm) và /phan-mem/tinh-nang/<nhóm> (Đợt 9, nhóm PM).
// Nội dung từ API công khai (platform/modules/marketing/pages.js); lần tải đầu hiện nội dung máy chủ đã dựng sẵn (PageLoading).
import { ErrorBox, NotFound, PageLoading } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { softwarePath } from '../common/route.js';
import { Frame } from './frame.jsx';
import { Icon, Shot } from './art.jsx';
import { H1Section as Section, Md, ErrorOr } from './content.jsx';

// Nhóm tính năng -> ảnh chụp màn hình tương ứng (art.jsx SHOTS)
const SHOT_OF = { 'tiep-don': 'tiep-don', 'kham-benh': 'kham-benh', 'tai-chinh': 'thu-ngan', 'nha-thuoc': 'kho-thuoc', 'app-nguoi-benh': 'app-benh-nhan', 'quan-tri': 'bao-cao' };

export function FeaturesIndex() {
  const { data, error, loading, reload } = useJSON('/api/platform/public/software/features');
  if (loading && !data) return <PageLoading />;
  return (
    <Frame current="tinh-nang" title="Tính năng phần mềm quản lý phòng khám - Bonedoc">
      <Section id="tinh-nang" title="Tính năng phần mềm quản lý phòng khám" lead="Các nhóm tính năng của Bonedoc, đúng theo những gì phần mềm đang có. Phần chạy mô phỏng hoặc cần đăng ký với nhà cung cấp được ghi rõ.">
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (
          <div className="sx-grid">
            {data.groups.map((g) => (
              <article key={g.slug} className="sx-card sw-feat" data-group={g.slug}>
                <Icon name={g.slug} /><h3><a href={softwarePath('tinh-nang', g.slug)}>{g.name}</a></h3>
                <p>{g.description}</p>
              </article>
            ))}
          </div>
        )}
        <p className="sx-row" style={{ marginTop: 20 }}>
          <a className="sx-btn" href={softwarePath('giai-phap')}>Giải pháp theo loại phòng khám</a>
          <a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Dùng thử</a>
        </p>
      </Section>
    </Frame>
  );
}

export function FeatureGroup({ slug }) {
  const { data, error, loading, reload } = useJSON('/api/platform/public/software/features/' + encodeURIComponent(slug));
  if (loading && !data) return <PageLoading />;
  if (error?.status === 404) return <NotFound />;
  return (
    <Frame current="tinh-nang" title={data?.title}>
      <Section id="nhom" title={data?.name}>
        <ErrorOr error={error} onRetry={reload} />
        {data && (
          <>
            {SHOT_OF[slug] && <figure className="sw-fig sw-fig-lead"><Shot id={SHOT_OF[slug]} sizes="(min-width: 900px) 720px, 100vw" /><figcaption>Ảnh chụp từ bản dùng thử, dữ liệu mẫu</figcaption></figure>}
            <Md html={data.html} />
            <h2 className="sx-sec-title" style={{ marginTop: 28 }}>Tính năng trong nhóm</h2>
            <ul className="sw-list" aria-label="Tính năng trong nhóm">
              {data.features.map((f) => (
                <li key={f.name}>{f.name}{f.note && <> <em>{f.partial ? 'Một phần:' : 'Lưu ý:'}</em> {f.note}</>}</li>
              ))}
            </ul>
            <h2 className="sx-sec-title" style={{ marginTop: 28 }}>Xem thêm</h2>
            <ul className="sw-list">
              {data.related.map((r) => <li key={r.slug}><a href={softwarePath('tinh-nang', r.slug)}>{r.name}</a></li>)}
              <li><a href={softwarePath('tinh-nang')}>Tất cả nhóm tính năng</a></li>
            </ul>
            <p className="sx-row" style={{ marginTop: 20 }}>
              <a className="sx-btn" href={softwarePath('bang-gia')}>Bảng giá</a>
              <a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Đăng ký dùng thử</a>
            </p>
          </>
        )}
      </Section>
    </Frame>
  );
}
