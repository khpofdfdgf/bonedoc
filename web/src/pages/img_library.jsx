// Hình ảnh y khoa: thư viện ảnh nội bộ theo bệnh nhân (key img_library).
// Tìm/chọn bệnh nhân -> tạo/xem study -> upload DICOM/JPG/PNG -> xem bằng DicomViewer hiện có.
import { useState } from 'react';
import PatientPicker from './imaging-library/PatientPicker.jsx';
import StudyList from './imaging-library/StudyList.jsx';
import StudyDetail from './imaging-library/StudyDetail.jsx';
import s from './imaging/imaging.module.css';

export default function ImgLibrary() {
  const [patient, setPatient] = useState(null);
  const [studyId, setStudyId] = useState(null);
  return (
    <div data-page="img_library">
      {studyId ? (
        <StudyDetail id={studyId} onBack={() => setStudyId(null)} />
      ) : (
        <div className={s.twocol}>
          <PatientPicker selected={patient} onSelect={setPatient} />
          <StudyList patient={patient} onOpen={setStudyId} />
        </div>
      )}
    </div>
  );
}