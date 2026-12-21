// Màn hình TV hàng chờ (công khai): /modules/queue_tv.html?clinic=&room=&layout=
import { createRoot } from 'react-dom/client';
import '../../styles/base.css';
import './tv.css';
import Tv from './Tv.jsx';

createRoot(document.getElementById('root')).render(<Tv />);