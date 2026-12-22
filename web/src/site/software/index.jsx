// Trang web phần mềm: /phan-mem[/<trang>[/<mục>]]. Mỗi trang là một lần tải trang thật; máy chủ đã chèn tiêu đề, mô tả và nội dung dựng sẵn
// (platform/modules/marketing.js). Trang con lạ thì NotFound (máy chủ cũng trả 404).
//   ''  giới thiệu | tinh-nang[/<nhóm>] | giai-phap[/<loại>] | hoi-dap | bai-viet[/<bài>] | bang-gia | dung-thu | bao-mat | dieu-khoan
import { NotFound } from '../common/Layout.jsx';
import Home from './Home.jsx';
import Pricing from './Pricing.jsx';
import Trial from './Trial.jsx';
import Faq from './Faq.jsx';
import { Privacy, Terms } from './Legal.jsx';
import { FeaturesIndex, FeatureGroup } from './Features.jsx';
import { SolutionsIndex, Solution } from './Solutions.jsx';
import { BlogList, BlogPost } from './Blog.jsx';

const PAGES = { '': Home, 'bang-gia': Pricing, 'dung-thu': Trial, 'bao-mat': Privacy, 'dieu-khoan': Terms, 'hoi-dap': Faq };

export default function SoftwareSite({ page, sub }) {
  if (page === 'tinh-nang') return sub ? <FeatureGroup slug={sub} /> : <FeaturesIndex />;
  if (page === 'giai-phap') return sub ? <Solution slug={sub} /> : <SolutionsIndex />;
  if (page === 'bai-viet') return sub ? <BlogPost slug={sub} /> : <BlogList />;
  const Page = !sub && Object.prototype.hasOwnProperty.call(PAGES, page) ? PAGES[page] : null;
  return Page ? <Page /> : <NotFound />;
}
