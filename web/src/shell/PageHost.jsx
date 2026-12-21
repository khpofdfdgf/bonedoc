// Nạp trang React của mục menu (web/src/pages/<khóa>.jsx, tách gói riêng, nạp khi mở). Trang nhận props { params, item }.
import { lazy, Suspense } from 'react';
import pages from 'virtual:pages';
import { ErrorBoundary, Loading } from '../ui/index.js';

const cache = new Map();
const lazyOf = (key) => {
  if (!cache.has(key)) cache.set(key, lazy(pages[key]));
  return cache.get(key);
};

export const hasReactPage = (key) => Object.prototype.hasOwnProperty.call(pages, key);

export default function PageHost({ item, params }) {
  // Máy chủ khai báo mục menu mới nhưng chưa có trang: báo rõ, không làm hỏng khung.
  if (!hasReactPage(item.key)) return <div className="card">Chưa có giao diện cho mục này ({item.key}).</div>;
  const Page = lazyOf(item.key);
  return (
    <ErrorBoundary>
      <Suspense fallback={<Loading />}>
        <div data-page={item.key}>
          <Page params={params} item={item} />
        </div>
      </Suspense>
    </ErrorBoundary>
  );
}
