// Cáº¥u hÃ¬nh Vite cho giao diá»‡n React.
//   npm run build            -> web/dist (mÃ¡y chá»§ Node phá»¥c vá»¥ thÆ° má»¥c nÃ y)
//   npm run dev              -> http://127.0.0.1:5173, chuyá»ƒn /api sang mÃ¡y chá»§ á»Ÿ 127.0.0.1:3000 (Ä‘á»•i báº±ng API_TARGET)
// Biáº¿n mÃ´i trÆ°á»ng (dÃ¹ng khi kiá»ƒm tra riÃªng má»™t nhÃ³m trang, xem scripts/ui-check.js):
//   WEB_OUT=<thÆ° má»¥c>           thÆ° má»¥c ra (máº·c Ä‘á»‹nh web/dist)
//   WEB_ENTRIES=index,platform   chá»‰ dá»±ng cÃ¡c trang HTML nÃ y (index, platform, patient, staff, kiosk, track, tv, booking, site)
//   WEB_PAGES=k1,k2              chá»‰ Ä‘Æ°a cÃ¡c trang src/pages/<k>.jsx nÃ y vÃ o gÃ³i (trang khÃ¡c bÃ¡o "chÆ°a cÃ³ giao diá»‡n")
//   WEB_PLATFORM_PAGES=k1,k2     nhÆ° trÃªn cho src/platform/pages
//   WEB_PATIENT_SCREENS / WEB_PATIENT_CARDS   nhÆ° trÃªn cho app bá»‡nh nhÃ¢n (src/patient/screens, src/patient/cards)
//   WEB_STAFF_SCREENS            nhÆ° trÃªn cho app nhÃ¢n viÃªn trÃªn Ä‘iá»‡n thoáº¡i (src/staff/screens)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const ENTRIES = {
  index: 'index.html',
  platform: 'platform.html',
  patient: 'patient.html',
  staff: 'staff.html',
  kiosk: 'modules/queue_kiosk.html',
  track: 'modules/queue_track.html',
  tv: 'modules/queue_tv.html',
  booking: 'modules/reception_booking.html',
  // Trang web cÃ´ng khai (Äá»£t 6): /pk/<MÃƒ>, /phan-mem, /tai-app (mÃ¡y chá»§: core/site-html.js; giao diá»‡n: src/site)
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

// MÃ´-Ä‘un áº£o: báº£ng { khÃ³a: () => import(trang) } tá»« cÃ¡c tá»‡p <khÃ³a>.jsx á»Ÿ thÆ° má»¥c cáº¥p 1 (thÆ° má»¥c con lÃ  mÃ£ dÃ¹ng chung).
// Lá»c báº±ng biáº¿n mÃ´i trÆ°á»ng Ä‘á»ƒ má»™t trang Ä‘ang viáº¿t dá»Ÿ cá»§a nhÃ³m khÃ¡c khÃ´ng lÃ m há»ng báº£n dá»±ng kiá»ƒm tra.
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

// Khi cháº¡y dev: /platform -> platform.html, /app -> patient.html (giá»‘ng mÃ¡y chá»§ Node).
function devRoutes() {
  const alias = (req, from, to) => {
    if (req.url === from || req.url.startsWith(from + '?') || req.url.startsWith(from + '#') || req.url === from + '/') req.url = to + req.url.slice(from.length).replace(/^\//, '');
  };
  return {
    name: 'clinic-dev-routes',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        alias(req, '/platform', '/platform.html');
        alias(req, '/app', '/patient.html');
        alias(req, '/m', '/staff.html');
        // trang web cÃ´ng khai: má»i trang con dÃ¹ng site.html (giao diá»‡n Ä‘á»c location.pathname)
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
    // App bá»‡nh nhÃ¢n: mÃ n hÃ¬nh src/patient/screens/<khÃ³a>.jsx (#<khÃ³a>), tháº» trang chá»§ src/patient/cards/<khÃ³a>.jsx
    pageRegistry('virtual:patient-screens', 'src/patient/screens', 'WEB_PATIENT_SCREENS'),
    pageRegistry('virtual:patient-cards', 'src/patient/cards', 'WEB_PATIENT_CARDS'),
    // App nhÃ¢n viÃªn trÃªn Ä‘iá»‡n thoáº¡i (/m): mÃ n hÃ¬nh src/staff/screens/<khÃ³a>.jsx (#<khÃ³a>)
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
