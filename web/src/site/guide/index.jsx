// Hướng dẫn sử dụng: /huong-dan[/<nhóm>[/<bài>]] (Đợt 9, nhóm HD).
// KHUNG TẠM của điều phối: nhóm HD thay bằng trang thật (trang chủ có ô tìm và nhóm theo vai trò, trang nhóm, trang bài có mục lục).
// Máy chủ: platform/modules/guide.js (đọc docs/guide/**/*.md, API /api/platform/public/guide/..., nội dung dựng sẵn cho máy tìm kiếm).
import { NotFound } from '../common/Layout.jsx';

export default function GuideSite() {
  return <NotFound title="Hướng dẫn sử dụng đang được soạn" />;
}
