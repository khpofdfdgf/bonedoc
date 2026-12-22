// Trang web công khai (Đợt 6): một entry site.html, chọn phần theo đường dẫn (common/route.js):
//   /pk/<MÃ>[/...]   trang web của một phòng khám                 -> ./clinic   (nhóm PK)
//   /phan-mem[/...]  giới thiệu phần mềm, bảng giá, dùng thử       -> ./software (nhóm PM)
//   /tai-app         tải / cài app người bệnh                      -> ./getapp   (nhóm APP)
// Mỗi phần nhận props { code, page, sub } và tự vẽ cả trang (dùng khung chung common/Layout.jsx).
import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './site.css';
import { matchSite } from './common/route.js';
import { Loading, NotFound } from './common/Layout.jsx';

const SECTIONS = {
  clinic: lazy(() => import('./clinic/index.jsx')),
  software: lazy(() => import('./software/index.jsx')),
  getapp: lazy(() => import('./getapp/index.jsx')),
};

function Root() {
  const m = matchSite(window.location.pathname);
  const Section = m && SECTIONS[m.section];
  if (!Section) return <NotFound />;
  return (
    <Suspense fallback={<Loading />}>
      <Section code={m.code} page={m.page} sub={m.sub} />
    </Suspense>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><Root /></StrictMode>);
