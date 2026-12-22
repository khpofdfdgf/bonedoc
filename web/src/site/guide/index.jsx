// Hướng dẫn sử dụng: /huong-dan[/<nhóm>[/<bài>]] (Đợt 9, nhóm HD).
// Máy chủ: platform/modules/guide.js (đọc docs/guide/**/*.md; API /api/platform/public/guide/...; nội dung dựng sẵn cho máy tìm kiếm).
// HTML của bài chỉ lấy từ API (đã qua core/md.js) rồi mới đưa vào dangerouslySetInnerHTML.
import { useEffect, useState } from 'react';
import { ErrorBox, NotFound, Page, PageLoading, Section, SiteFooter, SiteHeader, useTitle } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { GETAPP_PATH, guidePath, softwarePath } from '../common/route.js';
import './guide.css';

const API = '/api/platform/public/guide';
const BRAND = 'Bonedoc';
const NAV = [
  { key: 'guide', href: guidePath(), label: 'Hướng dẫn' },
  { key: 'software', href: softwarePath(), label: 'Phần mềm' },
  { key: 'app', href: GETAPP_PATH, label: 'Tải app' },
];

function Frame({ title, children }) {
  useTitle(title);
  return (
    <Page
      header={<SiteHeader brand={BRAND} href={softwarePath()} nav={NAV} current="guide" />}
      footer={<SiteFooter links={[{ href: guidePath(), label: 'Hướng dẫn sử dụng' }, { href: softwarePath('bao-mat'), label: 'Chính sách dữ liệu cá nhân' }, { href: GETAPP_PATH, label: 'Tải app người bệnh' }]} />}
    >
      {children}
    </Page>
  );
}

function Crumbs({ items }) {
  return (
    <nav className="hd-crumbs" aria-label="Đường dẫn">
      {items.map(([label, href], i) => <span key={label}>{i > 0 ? ' › ' : ''}{href ? <a href={href}>{label}</a> : label}</span>)}
    </nav>
  );
}

const link = (a) => guidePath(a.group, a.slug);

// Ô tìm: gõ xong 300 ms mới gọi máy chủ; kết quả là liên kết thật (<a href>).
function Search() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const { data, error, loading } = useJSON(q.length >= 2 ? `${API}/search?q=${encodeURIComponent(q)}` : null);
  const results = data?.results || [];
  return (
    <div>
      <form className="hd-search" role="search" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); }}>
        <label htmlFor="hd-q" className="hd-sr">Tìm trong hướng dẫn</label>
        <input id="hd-q" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tìm hướng dẫn, ví dụ: đổi mật khẩu" autoComplete="off" maxLength={100} />
        <button type="submit" className="sx-btn sx-btn-pri">Tìm</button>
      </form>
      <div aria-live="polite">
        {q.length >= 2 && loading && <p className="hd-empty">Đang tìm…</p>}
        {error && <p className="hd-empty">{error.message}</p>}
        {q.length >= 2 && data && !results.length && <p className="hd-empty">Không có bài nào khớp "{data.q}". Thử từ khóa ngắn hơn.</p>}
        {results.length > 0 && (
          <ul className="hd-results" aria-label="Kết quả tìm kiếm">
            {results.map((r) => (
              <li key={r.url}>
                <a href={r.url}><b>{r.title}</b> <small>· {groupLabel(r)}</small><p>{r.snippet}</p></a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
// Kết quả tìm chỉ có mã nhóm; tên nhóm lấy từ mục lục khi đã có, không thì hiện mã.
let GROUPS = {};
const groupLabel = (r) => GROUPS[r.group] || r.group;

function ArticleList({ items }) {
  return <ul>{items.map((a) => <li key={link(a)}><a href={link(a)}>{a.title}</a></li>)}</ul>;
}

function Home() {
  const { data, error, loading, reload } = useJSON(`${API}/index`);
  const [role, setRole] = useState(null);
  if (loading && !data) return <PageLoading />;
  if (error) return <Frame title="Hướng dẫn sử dụng"><ErrorBox error={error} onRetry={reload} /></Frame>;
  GROUPS = Object.fromEntries(data.groups.map((g) => [g.slug, g.label]));
  const cur = data.roles.find((r) => r.code === role);
  return (
    <Frame title={`Hướng dẫn sử dụng - ${BRAND}`}>
      <div className="hd-hero">
        <div className="sx-wrap">
          <h1>Hướng dẫn sử dụng</h1>
          <p>Từng bước cho chủ phòng khám, nhân viên, đối tác và người bệnh. Chọn vai trò của bạn, chọn mục, hoặc gõ điều bạn cần làm.</p>
          <Search />
        </div>
      </div>
      {!data.total ? <Section title="Chưa có bài hướng dẫn"><p className="hd-empty">Các bài hướng dẫn đang được soạn.</p></Section> : (
        <>
          <Section id="hd-roles" title="Theo vai trò của bạn">
            <ul className="hd-roles">
              {data.roles.map((r) => (
                <li key={r.code}><button type="button" className="hd-chip" aria-pressed={role === r.code} onClick={() => setRole(role === r.code ? null : r.code)}>{r.label} ({r.articles.length})</button></li>
              ))}
            </ul>
            {cur && <div className="hd-card" aria-live="polite"><h3>{cur.label}</h3><ArticleList items={cur.articles} /></div>}
          </Section>
          <Section id="hd-groups" title="Theo mục" tone="soft">
            <div className="hd-grid">
              {data.groups.map((g) => (
                <div className="hd-card" key={g.slug}>
                  <h3><a href={guidePath(g.slug)}>{g.label}</a></h3>
                  <ArticleList items={g.articles} />
                </div>
              ))}
            </div>
          </Section>
        </>
      )}
    </Frame>
  );
}

function Group({ group }) {
  const { data, error, loading, reload } = useJSON(`${API}/index`);
  if (loading && !data) return <PageLoading />;
  if (error) return <Frame title="Hướng dẫn sử dụng"><ErrorBox error={error} onRetry={reload} /></Frame>;
  const g = data.groups.find((x) => x.slug === group);
  if (!g) return <NotFound title="Không có nhóm hướng dẫn này"><p><a href={guidePath()}>Về trang hướng dẫn</a></p></NotFound>;
  return (
    <Frame title={`${g.label} - Hướng dẫn ${BRAND}`}>
      <Section>
        <Crumbs items={[[BRAND, softwarePath()], ['Hướng dẫn', guidePath()]]} />
        <h1>{g.label}</h1>
        <ul className="hd-list">
          {g.articles.map((a) => <li key={a.slug}><a href={link(a)}>{a.title}</a><p>{a.description}</p></li>)}
        </ul>
      </Section>
    </Frame>
  );
}

function Article({ group, slug }) {
  const { data: d, error, loading, reload } = useJSON(`${API}/page?group=${encodeURIComponent(group)}&slug=${encodeURIComponent(slug)}`);
  if (loading && !d) return <PageLoading />;
  if (error?.status === 404) return <NotFound title="Không có bài hướng dẫn này"><p><a href={guidePath()}>Về trang hướng dẫn</a></p></NotFound>;
  if (error) return <Frame title="Hướng dẫn sử dụng"><ErrorBox error={error} onRetry={reload} /></Frame>;
  return (
    <Frame title={`${d.title} - Hướng dẫn ${BRAND}`}>
      <Section>
        <Crumbs items={[[BRAND, softwarePath()], ['Hướng dẫn', guidePath()], [d.group.label, guidePath(d.group.slug)]]} />
        <h1>{d.title}</h1>
        <p className="sx-lead">{d.description}</p>
        <div className="hd-meta">
          {d.role_labels.map((r) => <span className="hd-tag" key={r}>{r}</span>)}
          <span>Cập nhật {d.updated.split('-').reverse().join('/')}</span>
          <button type="button" className="sx-btn hd-noprint" onClick={() => window.print()}>In bài này</button>
        </div>
        <div className="hd-article">
          {d.toc.length > 0 && (
            <nav className="hd-toc" aria-label="Mục lục">
              <b>Trong bài này</b>
              <ul>{d.toc.map((t) => <li key={t.id} className={t.level === 3 ? 'l3' : undefined}><a href={'#' + t.id}>{t.text}</a></li>)}</ul>
            </nav>
          )}
          {/* d.html do máy chủ dựng qua core/md.js: đã thoát hết, không có HTML thô */}
          <div className="sx-md" dangerouslySetInnerHTML={{ __html: d.html }} />
        </div>
        {(d.prev || d.next) && (
          <nav className="hd-pn" aria-label="Bài trước và sau">
            {d.prev ? <a href={link(d.prev)}><small>← Bài trước</small>{d.prev.title}</a> : <span />}
            {d.next && <a className="next" href={link(d.next)}><small>Bài sau →</small>{d.next.title}</a>}
          </nav>
        )}
      </Section>
    </Frame>
  );
}

export default function GuideSite({ page, sub }) {
  if (!page) return <Home />;
  if (!sub) return <Group group={page} />;
  return <Article group={page} slug={sub} />;
}
