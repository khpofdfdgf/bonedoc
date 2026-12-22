// Hướng dẫn nội bộ cho admin hệ thống (rà soát Đợt 9, A-4): các nhóm "Quản trị hệ thống" và "Vận hành và cài đặt" KHÔNG có ở /huong-dan công khai.
// Địa chỉ: #guide (danh sách) và #guide/<nhóm>/<bài> (đọc bài). API (chỉ sysadmin): GET /api/platform/guide/index, /api/platform/guide/page?group=&slug=.
// HTML của bài do máy chủ dựng qua core/md.js (đã thoát hết, không có HTML thô) rồi mới đưa vào dangerouslySetInnerHTML.
import { useEffect } from 'react';
import { useApi } from '../../lib/hooks.js';
import { Async, Card } from '../../ui/index.js';
import { go, useRoute } from '../ctx.js';

const href = (g, s) => `#guide/${g}/${s}`;

const CSS = `
.pl-guide .gd-md { line-height: 1.6; max-width: 820px; }
.pl-guide .gd-md h2 { margin: 22px 0 8px; font-size: 1.15em; }
.pl-guide .gd-md h3 { margin: 16px 0 6px; font-size: 1.02em; }
.pl-guide .gd-md code { background: var(--bg-soft, rgba(127,127,127,.15)); padding: 1px 5px; border-radius: 4px; font-size: .92em; word-break: break-word; }
.pl-guide .gd-md pre { overflow-x: auto; padding: 10px; background: var(--bg-soft, rgba(127,127,127,.12)); border-radius: 6px; }
.pl-guide .gd-md table { border-collapse: collapse; display: block; overflow-x: auto; max-width: 100%; }
.pl-guide .gd-md th, .pl-guide .gd-md td { border: 1px solid var(--line, rgba(127,127,127,.35)); padding: 5px 8px; text-align: left; vertical-align: top; }
.pl-guide .gd-md th { position: static; box-shadow: none; }
.pl-guide .gd-md blockquote { margin: 10px 0; padding: 4px 12px; border-left: 3px solid var(--brand, #0a7); }
.pl-guide .gd-list { list-style: none; margin: 0; padding: 0; }
.pl-guide .gd-list li { padding: 8px 0; border-bottom: 1px solid var(--line, rgba(127,127,127,.25)); }
.pl-guide .gd-list p { margin: 2px 0 0; }
.pl-guide .gd-pn { display: flex; justify-content: space-between; gap: 12px; margin-top: 18px; flex-wrap: wrap; }
`;

function List({ d }) {
  return (
    <>
      <p className="muted">Bài dành riêng cho admin hệ thống: không hiện ở trang hướng dẫn công khai. Hướng dẫn cho phòng khám nằm ở <a href="/huong-dan" target="_blank" rel="noopener noreferrer">/huong-dan</a>.</p>
      {d.groups.map((g) => (
        <Card key={g.slug} title={g.label} icon="info">
          <ul className="gd-list" data-group={g.slug}>
            {g.articles.map((a) => <li key={a.slug}><a href={href(a.group, a.slug)}><b>{a.title}</b></a><p className="muted">{a.description}</p></li>)}
          </ul>
        </Card>
      ))}
    </>
  );
}

function Article({ group, slug, known }) {
  const st = useApi(`/api/platform/guide/page?group=${encodeURIComponent(group)}&slug=${encodeURIComponent(slug)}`);
  useEffect(() => { document.getElementById('main')?.scrollTo?.(0, 0); }, [group, slug]);
  // Bài nội bộ mở trong /platform; bài công khai (/huong-dan/...) và địa chỉ ngoài mở tab mới; #mục nhảy trong bài (không đổi địa chỉ của cổng).
  const onClick = (e) => {
    const a = e.target.closest?.('a');
    if (!a) return;
    const h = a.getAttribute('href') || '';
    const m = /^\/huong-dan\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(h);
    e.preventDefault();
    if (m && known.has(m[1] + '/' + m[2])) go('guide', m[1] + '/' + m[2]);
    else if (h.startsWith('#')) document.getElementById(h.slice(1))?.scrollIntoView?.({ block: 'start' });
    else window.open(h, '_blank', 'noopener,noreferrer');
  };
  return (
    <Async state={st}>
      {(d) => (
        <>
          <p><a href="#guide" data-back="1">← Tất cả bài hướng dẫn</a></p>
          <Card title={d.title} icon="info">
            <p className="muted">{d.group.label} · cập nhật {d.updated.split('-').reverse().join('/')}</p>
            <p>{d.description}</p>
            {d.toc.length > 0 && <nav aria-label="Mục lục"><b>Trong bài này</b><ul>{d.toc.map((t) => <li key={t.id}><a href={'#' + t.id} onClick={onClick}>{t.text}</a></li>)}</ul></nav>}
            {/* eslint-disable-next-line react/no-danger */}
            <div className="gd-md" onClick={onClick} dangerouslySetInnerHTML={{ __html: d.html }} />
            {(d.prev || d.next) && (
              <nav className="gd-pn" aria-label="Bài trước và sau">
                {d.prev ? <a href={href(d.prev.group, d.prev.slug)}>← {d.prev.title}</a> : <span />}
                {d.next && <a href={href(d.next.group, d.next.slug)}>{d.next.title} →</a>}
              </nav>
            )}
          </Card>
        </>
      )}
    </Async>
  );
}

export default function Guide() {
  const route = useRoute();
  const idx = useApi('/api/platform/guide/index');
  const m = /^([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(route.arg || '');
  return (
    <div className="pl-guide" data-view="guide">
      <style>{CSS}</style>
      <Async state={idx}>
        {(d) => {
          const known = new Set(d.groups.flatMap((g) => g.articles.map((a) => a.group + '/' + a.slug)));
          return m ? <Article group={m[1]} slug={m[2]} known={known} /> : <List d={d} />;
        }}
      </Async>
    </div>
  );
}
