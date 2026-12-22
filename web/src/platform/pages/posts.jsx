// Bài viết trên trang phần mềm (/phan-mem/bai-viet): soạn, xuất bản, gỡ (Đợt 9, nhóm PM).
// KHUNG TẠM của điều phối: nhóm PM thay bằng trang thật (danh sách, soạn Markdown, slug, tiêu đề / mô tả SEO, ảnh bìa, nhật ký).
// Máy chủ: platform/modules/blog.js.
import { Empty } from '../../ui/index.js';

export default function Posts() {
  return <div className="card"><Empty text="Trang Bài viết đang được làm." icon="edit" /></div>;
}
