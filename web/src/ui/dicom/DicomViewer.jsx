// BẢN TẠM — nhóm V6 thay bằng trình xem DICOM thật (xem docs/WAVE3_BRIEF.md mục 9).
// Hợp đồng (giữ nguyên khi thay):
//   <DicomViewer series={[{ key, label, modality, files: [{ url, name, instance_no, kind: 'dicom' | 'image' }] }]}
//                load={(url) => Promise<ArrayBuffer>}   // tùy chọn: cách tải tệp (mặc định fetch có cookie + X-Requested-With)
//                height={480} />
export default function DicomViewer({ series = [] }) {
  return (
    <div className="dcm-stub" style={{ padding: 12, border: '1px dashed #999', borderRadius: 8 }}>
      <b>Trình xem ảnh đang được xây dựng.</b>
      {series.map((s) => (
        <div key={s.key}>
          {s.label || s.key} ({s.files?.length || 0} ảnh)
        </div>
      ))}
    </div>
  );
}
