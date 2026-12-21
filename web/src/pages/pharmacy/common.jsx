// Mã dùng chung của nhóm P2 (nhà thuốc: bán lẻ, phát thuốc, giao thuốc, bảo hiểm, xét nghiệm gửi ngoài, chuyển tuyến, đối tác, hoa hồng).
import { useApi } from '../../lib/hooks.js';

// Thuốc kiểm soát đặc biệt: không bán lẻ, chỉ phát theo đơn có người xác nhận thứ hai
export const CONTROLLED = ['narcotic', 'psychotropic', 'precursor'];

// Tải nhiều URL cùng lúc (số URL cố định cho mỗi nơi gọi). url = null thì bỏ qua và trả undefined ở vị trí đó.
// Trả cùng dạng với useApi: { data: [..] | undefined, error, loading, reload }
export function useAll(urls) {
  const s = urls.map((u) => useApi(u)); // eslint-disable-line react-hooks/rules-of-hooks -- số phần tử cố định theo nơi gọi
  const error = s.find((x) => x.error)?.error || null;
  const ready = s.every((x, i) => !urls[i] || x.data !== undefined);
  return {
    data: ready ? s.map((x) => x.data) : undefined,
    error,
    loading: s.some((x) => x.loading),
    reload: () => s.forEach((x) => x.reload()),
  };
}

// Dòng nhỏ cuối thẻ: nhóm theo bảng cho nhãn trạng thái { mã: [tone, nhãn] }
export const tagOf = (map, k) => map[k] || ['', k];
