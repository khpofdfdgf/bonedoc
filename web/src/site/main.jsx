// Trang web công khai (Đợt 6, mở rộng Đợt 9): một entry site.html, chọn phần theo đường dẫn (common/route.js):
//   /pk/<MÃ>[/...]        trang web của một phòng khám                    -> ./clinic   (nhóm PK)
//   /phan-mem[/...]       giới thiệu phần mềm, tính năng, bài viết         -> ./software (nhóm PM)
//   /huong-dan[/...]      hướng dẫn sử dụng                                -> ./guide    (nhóm HD)
//   /khao-sat/<MÃ>/<mã>   phiếu khảo sát người bệnh                        -> ./survey   (nhóm QL)
//   /tai-app              tải / cài app người bệnh                         -> ./getapp
// Mỗi phần nhận props { code, page, sub } và tự vẽ cả trang (dùng khung chung common/Layout.jsx).
// Máy chủ đã chèn sẵn nội dung đọc được vào #root (core/site-html.js); React vẽ đè.
import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './site.css';
import { matchSite } from './common/route.js';
import { NotFound, PageLoading } from './common/Layout.jsx';

const SECTIONS = {
  clinic: lazy(() => import('./clinic/index.jsx')),
  software: lazy(() => import('./software/index.jsx')),
  guide: lazy(() => import('./guide/index.jsx')),
  survey: lazy(() => import('./survey/index.jsx')),
  getapp: lazy(() => import('./getapp/index.jsx')),
};

function Root() {
  const m = matchSite(window.location.pathname);
  const Section = m && SECTIONS[m.section];
  if (!Section) return <NotFound />;
  return (
    <Suspense fallback={<PageLoading />}>
      <Section code={m.code} page={m.page} sub={m.sub} />
    </Suspense>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><Root /></StrictMode>);
