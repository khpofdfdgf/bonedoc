// Cấu hình Vite cho giao diện React.
//   npm run build            -> web/dist (máy chủ Node phục vụ thư mục này)
//   npm run dev              -> http://127.0.0.1:5173, chuyển /api sang máy chủ ở 127.0.0.1:3000 (đổi bằng API_TARGET)
// Biến môi trường (dùng khi kiểm tra riêng một nhóm trang, xem scripts/ui-check.js):
//   WEB_OUT=<thư mục>           thư mục ra (mặc định web/dist)
//   WEB_ENTRIES=index,platform   chỉ dựng các trang HTML này (index, platform, patient, staff, kiosk, track, tv, booking, site)
//   WEB_PAGES=k1,k2              chỉ đưa các trang src/pages/<k>.jsx này vào gói (trang khác báo "chưa có giao diện")
//   WEB_PLATFORM_PAGES=k1,k2     như trên cho src/platform/pages
//   WEB_PATIENT_SCREENS / WEB_PATIENT_CARDS   như trên cho app bệnh nhân (src/patient/screens, src/patient/cards)
//   WEB_STAFF_SCREENS            như trên cho app nhân viên trên điện thoại (src/staff/screens)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const ENTRIES = {
  index: 'index.html',
  platform: 'platform.html',
  ide: 'ide.html',
  patient: 'patient.html',
  staff: 'staff.html',
  kiosk: 'modules/queue_kiosk.html',
  track: 'modules/queue_track.html',
  tv: 'modules/queue_tv.html',
  booking: 'modules/reception_booking.html',
  // Trang web công khai (Đợt 6): /pk/<MÃ>, /phan-mem, /tai-app (máy chủ: core/site-html.js; giao diện: src/site)
  site: 'site.html',
};
const list = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : null);

function entries() {
  const only = list(process.env.WEB_ENTRIES);
  const out = {};
  for (const [k, f] of Object.entries(ENTRIES)) {
    if (only && !only.includes(k)) continue;
    if (fs.existsSync(path.join(root, f))) out[k] = path.join(root, f);
  }
  return out;
}

// Mô-đun ảo: bảng { khóa: () => import(trang) } từ các tệp <khóa>.jsx ở thư mục cấp 1 (thư mục con là mã dùng chung).
// Lọc bằng biến môi trường để một trang đang viết dở của nhóm khác không làm hỏng bản dựng kiểm tra.
function pageRegistry(id, dirRel, envName) {
  const rid = '\0' + id;
  const dir = path.join(root, dirRel);
  const keys = () => {
    if (!fs.existsSync(dir)) return [];
    let ks = fs.readdirSync(dir).filter((f) => /^[a-z0-9_]+\.jsx$/.test(f)).map((f) => f.slice(0, -4)).sort();
    const only = list(process.env[envName]);
    if (only) ks = ks.filter((k) => only.includes(k));
    return ks;
  };
  return {
    name: 'clinic-pages:' + id,
    resolveId(s) { return s === id ? rid : null; },
    load(i) {
      if (i !== rid) return null;
      const body = keys().map((k) => `  ${JSON.stringify(k)}: () => import(${JSON.stringify('/' + dirRel + '/' + k + '.jsx')}),`).join('\n');
      return `export default {\n${body}\n};\n`;
    },
    configureServer(server) {
      const touch = (f) => {
        if (path.dirname(path.resolve(f)) !== dir) return;
        const m = server.moduleGraph.getModuleById(rid);
        if (m) { server.moduleGraph.invalidateModule(m); server.ws.send({ type: 'full-reload' }); }
      };
      server.watcher.on('add', touch);
      server.watcher.on('unlink', touch);
    },
  };
}

// Khi chạy dev: /platform -> platform.html, /app -> patient.html (giống máy chủ Node).
function devRoutes() {
  const alias = (req, from, to) => {
    if (req.url === from || req.url.startsWith(from + '?') || req.url.startsWith(from + '#') || req.url === from + '/') req.url = to + req.url.slice(from.length).replace(/^\//, '');
  };
  return {
    name: 'clinic-dev-routes',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        alias(req, '/platform', '/platform.html');
        alias(req, '/ide', '/ide.html');
        alias(req, '/app', '/patient.html');
        alias(req, '/m', '/staff.html');
        // trang web công khai: mọi trang con dùng site.html (giao diện đọc location.pathname)
        if (/^\/(pk\/[^/?#]+|phan-mem|tai-app)(\/[^?#]*)?([?#].*)?$/.test(req.url)) req.url = '/site.html';
        next();
      });
    },
  };
}

const API_TARGET = process.env.API_TARGET || 'http://127.0.0.1:3000';

export default defineConfig({
  root,
  appType: 'mpa',
  plugins: [
    react(),
    pageRegistry('virtual:pages', 'src/pages', 'WEB_PAGES'),
    pageRegistry('virtual:platform-pages', 'src/platform/pages', 'WEB_PLATFORM_PAGES'),
    // App bệnh nhân: màn hình src/patient/screens/<khóa>.jsx (#<khóa>), thẻ trang chủ src/patient/cards/<khóa>.jsx
    pageRegistry('virtual:patient-screens', 'src/patient/screens', 'WEB_PATIENT_SCREENS'),
    pageRegistry('virtual:patient-cards', 'src/patient/cards', 'WEB_PATIENT_CARDS'),
    // App nhân viên trên điện thoại (/m): màn hình src/staff/screens/<khóa>.jsx (#<khóa>)
    pageRegistry('virtual:staff-screens', 'src/staff/screens', 'WEB_STAFF_SCREENS'),
    devRoutes(),
  ],
  build: {
    outDir: process.env.WEB_OUT ? path.resolve(process.env.WEB_OUT) : path.join(root, 'dist'),
    emptyOutDir: true,
    target: 'es2020',
    minify: false,
    chunkSizeWarningLimit: 900,
    rolldownOptions: { input: entries() },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
      '/ws': { target: API_TARGET, changeOrigin: false, ws: true },
    },
  },
});
