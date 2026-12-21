// Hiện "Đang tải…" / lỗi / nội dung cho kết quả useApi.
//   const st = useApi('/api/x');
//   <Async state={st}>{(data) => <Table rows={data} ... />}</Async>
// Lần tải lại (reload) giữ nội dung cũ, không nháy "Đang tải…".
import { Component } from 'react';
import { ErrorBox, Loading } from './basic.jsx';

export function Async({ state, children, loading }) {
  if (state.error && state.data === undefined) return <ErrorBox error={state.error} retry={state.reload} />;
  if (state.data === undefined) return state.loading ? (loading || <Loading />) : null;
  return (
    <>
      {state.error && <ErrorBox error={state.error} retry={state.reload} />}
      {children(state.data)}
    </>
  );
}

// Bắt lỗi dựng giao diện để một trang hỏng không làm trắng cả phần mềm.
export class ErrorBoundary extends Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Lỗi giao diện', error, info?.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card warn page-crash" role="alert">
        Trang này gặp lỗi giao diện. Tải lại trang hoặc báo quản trị.
        <pre>{String(this.state.error?.message || this.state.error)}</pre>
      </div>
    );
  }
}
