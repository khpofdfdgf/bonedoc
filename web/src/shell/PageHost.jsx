// Nạp trang React của mục menu (web/src/pages/<khóa>.jsx, tách gói riêng, nạp khi mở).
// Chưa có bản React -> chạy trang cũ (LegacyView). Trang nhận props { params, item }.
import { lazy, Suspense } from 'react';
import pages from 'virtual:pages';
import { ErrorBoundary, Loading } from '../ui/index.js';
import LegacyView from './LegacyView.jsx';

const cache = new Map();
const lazyOf = (key) => {
  if (!cache.has(key)) cache.set(key, lazy(pages[key]));
  return cache.get(key);
};

export const hasReactPage = (key) => Object.prototype.hasOwnProperty.call(pages, key);

export default function PageHost({ item, params }) {
  if (!hasReactPage(item.key)) return <LegacyView id={item.key} />;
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
