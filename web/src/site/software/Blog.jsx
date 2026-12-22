// Bài viết: /phan-mem/bai-viet (danh sách, phân trang ?trang=N) và /phan-mem/bai-viet/<slug> (Đợt 9, nhóm PM).
// Nội dung bài do máy chủ dựng từ Markdown (core/md.js); chỉ bài đã xuất bản mới có.
import { useEffect } from 'react';
import { ErrorBox, NotFound, PageLoading } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { softwarePath } from '../common/route.js';
import { Frame } from './frame.jsx';
import { H1Section as Section, Md, ErrorOr, vnDate } from './content.jsx';

const pageNo = () => { const n = Number(new URLSearchParams(window.location.search).get('trang')); return Number.isInteger(n) && n >= 1 && n <= 10000 ? n : 1; };

export function BlogList() {
  const page = pageNo();
  const { data, error, loading, reload } = useJSON(`/api/platform/public/posts?size=10&page=${page}`);
  if (loading && !data) return <PageLoading />;
  const link = (n) => (n <= 1 ? softwarePath('bai-viet') : `${softwarePath('bai-viet')}?trang=${n}`);
  return (
    <Frame current="bai-viet" title="Bài viết - Bonedoc">
      <Section id="bai-viet" title="Bài viết" lead="Bài viết về quản lý phòng khám và cách dùng Bonedoc.">
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (data.items.length === 0
          ? <p className="sx-note">Chưa có bài viết nào.</p>
          : (
            <div className="sx-grid">
              {data.items.map((p) => (
                <article key={p.slug} className="sx-card sw-feat" data-post={p.slug}>
                  <h3><a href={softwarePath('bai-viet', p.slug)}>{p.title}</a></h3>
                  <p className="sx-small sx-muted">{vnDate(p.published_at)}</p>
                  <p>{p.description}</p>
                </article>
              ))}
            </div>
          ))}
        {data && data.pages > 1 && (
          <nav className="sw-pager sx-row" aria-label="Phân trang" style={{ marginTop: 20 }}>
            {data.page > 1 && <a className="sx-btn" href={link(data.page - 1)} rel="prev">Trang trước</a>}
            <span className="sx-muted">Trang {data.page} / {data.pages}</span>
            {data.page < data.pages && <a className="sx-btn" href={link(data.page + 1)} rel="next">Trang sau</a>}
          </nav>
        )}
      </Section>
    </Frame>
  );
}

export function BlogPost({ slug }) {
  const { data, error, loading, reload } = useJSON('/api/platform/public/posts/' + encodeURIComponent(slug));
  const to = data?.redirect;
  useEffect(() => { if (typeof to === 'string' && to.startsWith('/phan-mem/bai-viet/')) window.location.replace(to); }, [to]);
  if ((loading && !data) || to) return <PageLoading />;
  if (error?.status === 404) return <NotFound />;
  return (
    <Frame current="bai-viet" title={data?.seo_title || (data ? `${data.title} - Bonedoc` : undefined)}>
      <Section id="bai" title={data?.title}>
        <ErrorOr error={error} onRetry={reload} />
        {data && (
          <article>
            <p className="sx-small sx-muted">
              Đăng ngày {vnDate(data.published_at)}
              {vnDate(data.modified_at) && vnDate(data.modified_at) !== vnDate(data.published_at) ? `, cập nhật ${vnDate(data.modified_at)}` : ''}
            </p>
            {data.cover_url && <p><img className="sw-cover" src={data.cover_url} alt={data.title} loading="lazy" decoding="async" /></p>}
            <Md html={data.html} />
            <p className="sx-row" style={{ marginTop: 28 }}>
              <a className="sx-btn" href={softwarePath('bai-viet')}>Tất cả bài viết</a>
              <a className="sx-btn" href={softwarePath('tinh-nang')}>Tính năng</a>
              <a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Đăng ký dùng thử</a>
            </p>
          </article>
        )}
      </Section>
    </Frame>
  );
}
