// Trang theo dõi số thứ tự (công khai): /modules/queue_track.html?t=<mã>&clinic=<mã phòng khám>
import { createRoot } from 'react-dom/client';
import '../../styles/base.css';
import './track.css';
import Track from './Track.jsx';

createRoot(document.getElementById('root')).render(<Track />);