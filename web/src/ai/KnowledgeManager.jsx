import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Button, Card, Field, FormGrid, Muted, Select, Table, Tag, toast } from '../ui/index.js';
import { useSession } from '../lib/session.js';

const SCOPE = { global: 'Dùng chung toàn nền tảng (y khoa)', clinic: 'Riêng phòng khám' };
const CATEGORY = { medical: 'Y khoa', admin: 'Hành chính', revenue: 'Doanh thu', hr: 'Nhân sự', other: 'Khác' };
const AUDIENCE = { staff: 'Nhân viên', patient: 'Bệnh nhân', all: 'Tất cả' };
const CONTRIBUTOR = ['owner', 'admin', 'manager', 'doctor', 'pharmacist', 'accountant', 'hr'];
const GLOBAL_CONTRIBUTOR = ['owner', 'admin', 'manager', 'doctor', 'pharmacist'];

export default function KnowledgeManager() {
  const { user } = useSession();
  const can = CONTRIBUTOR.some((r) => (user.roles || []).includes(r));
  const canGlobal = GLOBAL_CONTRIBUTOR.some((r) => (user.roles || []).includes(r));
  const scopeOptions = canGlobal ? SCOPE : { clinic: SCOPE.clinic };
  const list = useApi('/api/ai/knowledge');

  const [editId, setEditId] = useState(null);
  const [editItem, setEditItem] = useState(null);
  const [copySource, setCopySource] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [uploading, setUploading] = useState(false);

  // Actions
  const [addAction, adding] = useAction(async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    await api('/api/ai/knowledge', 'POST', formData(form));
    form.reset();
    toast('Đã thêm tri thức');
    list.reload();
  });

  const [deleteAction, deleting] = useAction(async (id) => {
    await api(`/api/ai/knowledge/${id}`, 'DELETE');
    toast('Đã xóa tri thức');
    list.reload();
    setDeleteId(null);
  });

  const [editAction, editing] = useAction(async (id, data) => {
    await api(`/api/ai/knowledge/${id}`, 'PUT', data);
    toast('Đã cập nhật tri thức');
    list.reload();
    setEditId(null);
    setEditItem(null);
  });

  const openEdit = async (id) => {
    try {
      const doc = await api(`/api/ai/knowledge/${id}`);
      setEditItem(doc);
      setEditId(id);
    } catch (error) {
      toast('Không tải được nội dung đầy đủ: ' + error.message);
    }
  };

  const openCopy = async (id) => {
    try {
      setCopySource(await api(`/api/ai/knowledge/${id}`));
    } catch (error) {
      toast('Không tải được nội dung đầy đủ: ' + error.message);
    }
  };

  const [copyAction, copying] = useAction(async (sourceId, data) => {
    await api('/api/ai/knowledge', 'POST', { ...data, title: `Bản sao: ${data.title}` });
    toast('Đã sao chép tri thức');
    list.reload();
    setCopySource(null);
  });

  const TEXT_FILE = /\.(txt|md|html|csv|json)$/i;

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!TEXT_FILE.test(file.name)) {
      toast('Chỉ hỗ trợ TXT, MD, HTML, CSV, JSON. PDF/DOCX/XLSX chưa được trích xuất nên không lưu.');
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast('File quá lớn (tối đa 10MB)');
      e.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const text = await readFileContent(file);
      if (text.trim().length < 20) throw new Error('File không có đủ nội dung để lưu');

      await api('/api/ai/knowledge', 'POST', {
        scope: 'clinic',
        category: 'medical',
        audience: 'staff',
        title: file.name.replace(/\.[^/.]+$/, ''),
        body: text.slice(0, 200000),
        source_name: file.name
      });

      toast('Đã upload tài liệu');
      list.reload();
    } catch (error) {
      toast('Lỗi xử lý file: ' + error.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  async function readFileContent(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          let text = String(e.target.result || '');
          if (/\.html$/i.test(file.name)) {
            const doc = new DOMParser().parseFromString(text, 'text/html');
            text = doc.body?.textContent || '';
          }
          resolve(text);
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(reader.error || new Error('Không đọc được file'));
      reader.readAsText(file, 'UTF-8');
    });
  }

  // Edit modal
  const renderEditModal = () => {
    if (!editId || !editItem) return null;
    const item = editItem;

    return (
      <div className="modal-overlay" onClick={() => setEditId(null)}>
        <div className="modal" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Sửa tri thức</h3>
            <button type="button" className="btn-close" onClick={() => setEditId(null)}>×</button>
          </div>
          <div className="modal-body">
            <form onSubmit={(e) => { e.preventDefault(); editAction(editId, formData(e.target)); }}>
              <FormGrid>
                <Field label="Phạm vi"><Select name="scope" options={scopeOptions} defaultValue={item.scope} /></Field>
                <Field label="Nhóm"><Select name="category" options={CATEGORY} defaultValue={item.category} /></Field>
                <Field label="Ai được xem"><Select name="audience" options={AUDIENCE} defaultValue={item.audience} /></Field>
                <Field label="Tiêu đề"><input name="title" defaultValue={item.title} required maxLength={200} /></Field>
                <Field label="Nguồn"><input name="source_name" defaultValue={item.source_name || ''} maxLength={120} /></Field>
                <Field label="Đường dẫn nguồn"><input name="source_url" defaultValue={item.source_url || ''} maxLength={500} placeholder="https://..." /></Field>
              </FormGrid>
              <Field label="Nội dung">
                <textarea name="body" required rows={8} maxLength={200000} defaultValue={item.body || ''} />
              </Field>
              <div className="modal-footer">
                <Button variant="outline" onClick={() => setEditId(null)}>Hủy</Button>
                <Button variant="pri" type="submit" icon="save" busy={editing}>Lưu thay đổi</Button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  };

  // Copy modal
  const renderCopyModal = () => {
    if (!copySource) return null;

    return (
      <div className="modal-overlay" onClick={() => setCopySource(null)}>
        <div className="modal" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Sao chép tri thức</h3>
            <button type="button" className="btn-close" onClick={() => setCopySource(null)}>×</button>
          </div>
          <div className="modal-body">
            <form onSubmit={(e) => { e.preventDefault(); copyAction(copySource.id, formData(e.target)); }}>
              <FormGrid>
                <Field label="Phạm vi"><Select name="scope" options={scopeOptions} defaultValue={copySource.scope} /></Field>
                <Field label="Nhóm"><Select name="category" options={CATEGORY} defaultValue={copySource.category} /></Field>
                <Field label="Ai được xem"><Select name="audience" options={AUDIENCE} defaultValue={copySource.audience} /></Field>
                <Field label="Tiêu đề"><input name="title" defaultValue={copySource.title} required maxLength={200} /></Field>
                <Field label="Nguồn"><input name="source_name" defaultValue={copySource.source_name || ''} maxLength={120} /></Field>
                <Field label="Đường dẫn nguồn"><input name="source_url" defaultValue={copySource.source_url || ''} maxLength={500} placeholder="https://..." /></Field>
              </FormGrid>
              <Field label="Nội dung">
                <textarea name="body" required rows={8} maxLength={200000} defaultValue={copySource.body || ''} />
              </Field>
              <div className="modal-footer">
                <Button variant="outline" onClick={() => setCopySource(null)}>Hủy</Button>
                <Button variant="pri" type="submit" icon="copy" busy={copying}>Sao chép</Button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  };

  // Delete confirmation modal
  const renderDeleteModal = () => {
    if (!deleteId || !list.data) return null;
    const item = list.data.items.find(x => x.id === deleteId);
    if (!item) return null;

    return (
      <div className="modal-overlay" onClick={() => setDeleteId(null)}>
        <div className="modal modal-sm" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Xác nhận xóa</h3>
            <button type="button" className="btn-close" onClick={() => setDeleteId(null)}>×</button>
          </div>
          <div className="modal-body">
            <p>Bạn có chắc muốn xóa tri thức: <strong>{item.title}</strong>?</p>
            <p className="muted">Hành động này không thể hoàn tác.</p>
          </div>
          <div className="modal-footer">
            <Button variant="outline" onClick={() => setDeleteId(null)}>Hủy</Button>
            <Button variant="danger" onClick={() => deleteAction(deleteId)} icon="trash" busy={deleting}>
              Xóa
            </Button>
          </div>
        </div>
      </div>
    );
  };

  // Table columns with actions
  const columns = [
    { key: 'title', label: 'Tiêu đề' },
    { key: 'scope', label: 'Phạm vi', render: (x) => (
      <Tag variant={x.scope === 'global' ? 'info' : 'outline'}>
        {x.scope === 'global' ? 'Toàn nền tảng' : 'Phòng khám'}
      </Tag>
    )},
    { key: 'category', label: 'Nhóm', render: (x) => CATEGORY[x.category] || x.category },
    { key: 'created_by', label: 'Người thêm' },
    { key: 'preview', label: 'Nội dung', render: (x) => <span className="muted">{x.preview}</span> },
    { key: 'actions', label: 'Thao tác', render: (x) => {
      if (!x.can_manage) return <span className="muted">-</span>;

      return (
        <div className="btn-group btn-group-sm">
          <Button variant="outline" icon="edit" size="sm" onClick={() => openEdit(x.id)} title="Sửa" />
          <Button variant="outline" icon="copy" size="sm" onClick={() => openCopy(x.id)} title="Sao chép" />
          <Button variant="outline" icon="trash" size="sm" onClick={() => setDeleteId(x.id)} title="Xóa" />
        </div>
      );
    }},
  ];

  return (
    <Card title="Tri thức RAG" icon="database">
      <div data-card="ai-knowledge">
        {/* Upload section */}
        {can && (
          <div className="knowledge-upload" style={{ marginBottom: '20px', padding: '15px', background: '#f8f9fa', borderRadius: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
              <label className="btn btn-outline" style={{ margin: 0 }}>
                <input
                  type="file"
                  accept=".txt,.md,.html,.csv,.json"
                  onChange={handleFileUpload}
                  style={{ display: 'none' }}
                  disabled={uploading}
                />
                <span className="btn-icon">📎</span>
                {uploading ? 'Đang upload...' : 'Upload tài liệu'}
              </label>
              <Muted>Hỗ trợ: TXT, MD, HTML, CSV, JSON (tối đa 10MB). PDF/DOCX/XLSX chưa trích xuất được nên bị từ chối.</Muted>
            </div>
            <p className="muted" style={{ fontSize: '14px', margin: 0 }}>
              Upload tài liệu để thêm vào tri thức AI. Nội dung text được đọc thật; định dạng không hỗ trợ sẽ bị từ chối, không lưu placeholder.
            </p>
          </div>
        )}

        {/* Knowledge list */}
        <Table
          rows={list.data?.items || []}
          rowKey="id"
          empty={<span className="muted">Chưa có tri thức</span>}
          columns={columns}
          loading={list.loading}
        />

        {/* Add form */}
        {can && (
          <div style={{ marginTop: '30px', borderTop: '1px solid #dee2e6', paddingTop: '20px' }}>
            <h4>Thêm tri thức mới</h4>
            <form onSubmit={addAction} data-form="ai-knowledge-add">
              <FormGrid>
                <Field label="Phạm vi"><Select name="scope" options={scopeOptions} defaultValue="clinic" /></Field>
                <Field label="Nhóm"><Select name="category" options={CATEGORY} defaultValue="medical" /></Field>
                <Field label="Ai được xem"><Select name="audience" options={AUDIENCE} defaultValue="staff" /></Field>
                <Field label="Tiêu đề"><input name="title" required maxLength={200} /></Field>
                <Field label="Nguồn"><input name="source_name" maxLength={120} /></Field>
                <Field label="Đường dẫn nguồn"><input name="source_url" maxLength={500} placeholder="https://..." /></Field>
              </FormGrid>
              <Field label="Nội dung">
                <textarea name="body" required rows={6} maxLength={200000} placeholder="Nhập nội dung tri thức..." />
              </Field>
              <Button variant="pri" type="submit" icon="plus" busy={adding} style={{ marginTop: '15px' }}>
                Thêm tri thức
              </Button>
              <Muted style={{ display: 'block', marginTop: '10px' }}>
                Tri thức y khoa chọn "Dùng chung" sẽ hiện cho mọi phòng khám. Doanh thu và nhân sự chỉ nên để "Riêng phòng khám".
              </Muted>
            </form>
          </div>
        )}

        {/* Modals */}
        {renderEditModal()}
        {renderCopyModal()}
        {renderDeleteModal()}

        {/* CSS for modals */}
        <style>{`
          .modal-overlay {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0,0,0,0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 1000;
          }
          .modal {
            background: white;
            border-radius: 8px;
            max-width: 800px;
            width: 90%;
            max-height: 90vh;
            overflow-y: auto;
          }
          .modal-sm {
            max-width: 500px;
          }
          .modal-header {
            padding: 20px;
            border-bottom: 1px solid #dee2e6;
            display: flex;
            justify-content: space-between;
            align-items: center;
          }
          .modal-header h3 {
            margin: 0;
          }
          .btn-close {
            background: none;
            border: none;
            font-size: 24px;
            cursor: pointer;
            color: #666;
          }
          .modal-body {
            padding: 20px;
          }
          .modal-footer {
            padding: 20px;
            border-top: 1px solid #dee2e6;
            display: flex;
            justify-content: flex-end;
            gap: 10px;
          }
          .btn-group {
            display: flex;
            gap: 5px;
          }
          .knowledge-upload {
            border: 2px dashed #dee2e6;
          }
        `}</style>
      </div>
    </Card>
  );
}