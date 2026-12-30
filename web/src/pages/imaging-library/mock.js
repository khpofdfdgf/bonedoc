// Dữ liệu giả đúng hợp đồng mục 4 để kiểm/dựng trang khi backend /api/imaging-local chưa chạy.
export const patients = [
  { id: 1, code: 'BN001', full_name: 'Nguyễn Văn An', dob: '1980-01-02', gender: 'male' },
  { id: 2, code: 'BN002', full_name: 'Trần Thị Bình', dob: '1992-05-10', gender: 'female' },
];

export const studies = [
  { id: 11, code: 'ST0011', patient_id: 1, modality: 'CT', body_part: 'Ngực', study_date: '2026-12-28', file_count: 3, patient_match: 'ok' },
  { id: 12, code: 'ST0012', patient_id: 1, modality: 'XR', body_part: 'Cẳng tay', study_date: '2026-12-27', file_count: 2, patient_match: 'mismatch' },
];

export const studyDetail = {
  study: { id: 12, code: 'ST0012', patient_id: 1, modality: 'XR', body_part: 'Cẳng tay', study_date: '2026-12-27', note: 'Đau sau té' },
  patient: patients[0],
  files: [
    { id: 101, name: 'xray-1.jpg', kind: 'image', size: 204800, instance_no: 1, patient_match: 'ok' },
    { id: 102, name: 'xray-2.dcm', kind: 'dicom', size: 1048576, instance_no: 2, patient_match: 'mismatch' },
    { id: 103, name: 'xray-3.dcm', kind: 'dicom', size: 524288, instance_no: 3, patient_match: 'unknown' },
  ],
};

export const series = {
  series: [
    { key: 'images', label: 'Ảnh JPG/PNG', modality: 'XR', files: [{ id: 101, url: '/api/imaging-local/files/101/download', name: 'xray-1.jpg', instance_no: 1, kind: 'image' }] },
    { key: '1.2.840.1', label: 'XR Cẳng tay', modality: 'XR', files: [
      { id: 102, url: '/api/imaging-local/files/102/download', name: 'xray-2.dcm', instance_no: 2, kind: 'dicom' },
      { id: 103, url: '/api/imaging-local/files/103/download', name: 'xray-3.dcm', instance_no: 3, kind: 'dicom' },
    ] },
  ],
};