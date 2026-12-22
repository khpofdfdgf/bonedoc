// Phần dùng chung của các trang nội dung phần mềm (tính năng, giải pháp, hỏi đáp, bài viết).
import { ErrorBox } from '../common/Layout.jsx';

// Như Section của Layout nhưng tiêu đề là h1 (mỗi trang có đúng một h1 cho máy tìm kiếm và trình đọc màn hình)
export function H1Section({ id, title, lead, children }) {
  return (
    <section id={id} className="sx-sec" aria-labelledby={title && id ? id + '-t' : undefined}>
      <div className="sx-wrap">
        {title && <h1 id={id ? id + '-t' : undefined} className="sx-sec-title">{title}</h1>}
        {lead && <p className="sx-lead">{lead}</p>}
        {children}
      </div>
    </section>
  );
}

// Nội dung Markdown máy chủ đã dựng (core/md.js: đã thoát hết, chỉ thẻ an toàn). Chỉ truyền HTML lấy từ API công khai của máy chủ.
export function Md({ html }) {
  return <div className="sx-md" dangerouslySetInnerHTML={{ __html: html || '' }} />;
}

// Lỗi tải (khác 404, trang gọi tự xử lý 404)
export function ErrorOr({ error, onRetry }) {
  return error && error.status !== 404 ? <ErrorBox error={error} onRetry={onRetry} /> : null;
}

// dd/mm/yyyy từ chuỗi ISO
export const vnDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
