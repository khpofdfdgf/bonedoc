// Trang web phần mềm: /phan-mem[/<trang>]. Mỗi trang là một lần tải trang thật; máy chủ đã chèn tiêu đề/mô tả (platform/modules/marketing.js).
//   ''  giới thiệu | bang-gia | dung-thu | bao-mat (chính sách dữ liệu) | dieu-khoan
import { NotFound } from '../common/Layout.jsx';
import Home from './Home.jsx';
import Pricing from './Pricing.jsx';
import Trial from './Trial.jsx';
import { Privacy, Terms } from './Legal.jsx';

const PAGES = { '': Home, 'bang-gia': Pricing, 'dung-thu': Trial, 'bao-mat': Privacy, 'dieu-khoan': Terms };

export default function SoftwareSite({ page }) {
  const Page = Object.prototype.hasOwnProperty.call(PAGES, page) ? PAGES[page] : null;
  return Page ? <Page /> : <NotFound />;
}
