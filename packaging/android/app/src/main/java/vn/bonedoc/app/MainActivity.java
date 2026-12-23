package vn.bonedoc.app;

// App Android của Bonedoc: giao diện (bản React đã dựng) nằm sẵn trong app (assets/web/), app chỉ gọi máy chủ để lấy dữ liệu (/api/...).
// Mọi yêu cầu tới địa chỉ máy chủ: tệp có trong assets/web/ (trang /m/, /app, /assets/...) trả ngay từ app, còn lại đi lên máy chủ.
// Vẫn đúng gốc của máy chủ nên cookie đăng nhập, CSP, chống CSRF giống hệt bản web.
// Bản giao diện trong app khác bản máy chủ đang chạy (GET /api/platform/public/build) thì lấy giao diện từ máy chủ, để khớp API.
// Không dùng thư viện ngoài: chỉ Android SDK. Dựng: node scripts/build-android.js (xem docs/packaging/android.md).

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final int REQ_FILE = 1, REQ_CAMERA = 2, REQ_LOCATION = 3;
    private static final long MAX_SAVE_BYTES = 50L * 1024 * 1024;
    private static final Pattern ORIGIN_RE = Pattern.compile("^https?://[A-Za-z0-9.-]+(:\\d{1,5})?$");
    private static final Pattern BUILD_ID = Pattern.compile("^[0-9a-f]{16}$");
    // checkServer: địa chỉ trả lời mà không phải máy chủ Bonedoc (vd. youtube.com). App không mở trang đó.
    private static final String NOT_BONEDOC = "!";

    // Tải tệp blob:/data: (CSV, PDF tạo trong trang): chuyển sang app lưu vào Tải xuống. Gắn lại mỗi lần trang tải xong.
    private static final String DOWNLOAD_SHIM = "(function(){if(window.__bdDl)return;window.__bdDl=1;"
        + "var save=function(a){var n=a.getAttribute('download')||'tep';fetch(a.href).then(function(r){return r.blob();}).then(function(b){"
        + "var fr=new FileReader();fr.onload=function(){BonedocNative.saveFile(n,b.type||'application/octet-stream',String(fr.result).split(',')[1]||'');};fr.readAsDataURL(b);})"
        + ".catch(function(){BonedocNative.toast('Không tải được tệp');});};"
        + "var orig=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){"
        + "if(this.hasAttribute('download')&&/^(blob|data):/.test(this.href)){save(this);return;}return orig.call(this);};"
        + "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[download]');"
        + "if(a&&/^(blob|data):/.test(a.href)){e.preventDefault();save(a);}},true);})();";

    private WebView web;
    private Uri origin;
    private String startPath;
    private String bundleId;
    private final Map<String, String> entries = new HashMap<>();
    private final Map<String, String> mime = new HashMap<>();
    private final Map<String, String> headers = new HashMap<>();
    private final Set<String> files = new HashSet<>();
    private volatile boolean useBundle = false;
    private volatile boolean pageOnServer = false;
    private volatile boolean serverOk = false;   // đã kiểm: đúng máy chủ Bonedoc (hoặc không tới được)
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraOutput;
    private PermissionRequest pendingCamera;
    private GeolocationPermissions.Callback pendingGeo;
    private String pendingGeoOrigin;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        origin = Uri.parse(serverOrigin());
        startPath = getString(R.string.start_path);
        loadBundle();
        web = new WebView(this);
        // Android 15 vẽ app tràn dưới thanh trạng thái / thanh điều hướng: chừa chỗ đúng bằng các thanh (và bàn phím) để trang không bị che.
        // Thanh trạng thái: màu đầu trang của app; thanh điều hướng dưới: trắng như thanh tab.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(android.graphics.Color.WHITE);
        final View statusBg = new View(this);
        statusBg.setBackgroundColor(getColor(R.color.colorPrimary));
        root.addView(statusBg, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, 0, Gravity.TOP));
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop(); r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, 0, r, b);
            FrameLayout.LayoutParams sp = (FrameLayout.LayoutParams) statusBg.getLayoutParams();
            sp.height = t; statusBg.setLayoutParams(sp);
            FrameLayout.LayoutParams wp = (FrameLayout.LayoutParams) web.getLayoutParams();
            wp.topMargin = t; web.setLayoutParams(wp);
            return insets;
        });
        setContentView(root);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setGeolocationEnabled(true);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + " BonedocApp/" + getString(R.string.app_version));
        CookieManager.getInstance().setAcceptCookie(true);
        web.addJavascriptInterface(new Native(), "BonedocNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, ua, disposition, type, length) -> download(url, ua, disposition, type));
        final String first = linkFrom(getIntent());
        // Hỏi máy chủ ở luồng nền rồi mới mở trang (tối đa ~4 giây; mất mạng thì dùng bản trong app).
        // Không phải máy chủ Bonedoc: không mở trang đó, chỉ hiện trang báo lỗi.
        new Thread(() -> {
            final String id = checkServer(origin.toString());
            runOnUiThread(() -> {
                if (web == null || isFinishing() || isDestroyed()) return;
                if (NOT_BONEDOC.equals(id)) {
                    showPage("Đây không phải máy chủ Bonedoc", "App chỉ mở máy chủ Bonedoc của phòng khám. Hãy đổi địa chỉ máy chủ.");
                    return;
                }
                serverOk = true;
                useBundle = bundleId != null && (id == null || bundleId.equals(id));
                web.loadUrl(first != null ? first : origin + startPath);
            });
        }).start();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String u = linkFrom(intent);
        if (u != null && web != null && serverOk) web.loadUrl(u);
    }

    // Liên kết mở từ ngoài (thông báo, tin nhắn) tới đúng máy chủ thì mở trong app.
    private String linkFrom(Intent intent) {
        Uri d = intent != null ? intent.getData() : null;
        return d != null && sameOrigin(d) ? d.toString() : null;
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();   // giữ phiên đăng nhập khi hệ thống tắt app
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.stopLoading(); web.destroy(); web = null; }
        super.onDestroy();
    }

    // ---------- địa chỉ máy chủ ----------
    private SharedPreferences prefs() { return getSharedPreferences("bonedoc", MODE_PRIVATE); }

    private String serverOrigin() {
        String saved = prefs().getString("server", null);
        return saved != null && ORIGIN_RE.matcher(saved).matches() ? saved : getString(R.string.server_origin);
    }

    private void askServer() { askServer(origin.toString()); }

    // Chỉ lưu địa chỉ của máy chủ Bonedoc. Chưa tới được (máy chủ tắt, mạng chưa thông) thì hỏi có lưu không.
    private void askServer(String current) {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(current);
        new AlertDialog.Builder(this)
            .setTitle("Địa chỉ máy chủ")
            .setMessage("Ví dụ: https://phongkham.vn")
            .setView(input)
            .setPositiveButton("Lưu", (d, w) -> {
                final String v = input.getText().toString().trim().replaceAll("/+$", "");
                if (!ORIGIN_RE.matcher(v).matches()) { toast("Địa chỉ chưa đúng (dạng https://ten-mien.vn)"); return; }
                toast("Đang kiểm tra máy chủ...");
                new Thread(() -> {
                    final String id = checkServer(v);
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        if (NOT_BONEDOC.equals(id)) { toast(v + " không phải máy chủ Bonedoc"); askServer(v); return; }
                        if (id != null) { saveServer(v); return; }
                        new AlertDialog.Builder(this)
                            .setTitle("Chưa kết nối được máy chủ")
                            .setMessage(v + "\nMáy chủ có thể đang tắt hoặc mạng chưa thông. Vẫn lưu địa chỉ này?")
                            .setPositiveButton("Vẫn lưu", (d2, w2) -> saveServer(v))
                            .setNegativeButton("Nhập lại", (d2, w2) -> askServer(v))
                            .show();
                    });
                }).start();
            })
            .setNegativeButton("Hủy", null)
            .show();
    }

    private void saveServer(String v) {
        prefs().edit().putString("server", v).apply();
        recreate();
    }

    private int portOf(Uri u) {
        if (u.getPort() != -1) return u.getPort();
        return "https".equals(u.getScheme()) ? 443 : 80;
    }

    private boolean sameOrigin(Uri u) {
        return u != null && origin.getScheme().equals(u.getScheme()) && origin.getHost() != null
            && origin.getHost().equalsIgnoreCase(u.getHost()) && portOf(origin) == portOf(u);
    }

    // ---------- giao diện đóng sẵn ----------
    private void loadBundle() {
        try (InputStream in = getAssets().open("web/bundle.json")) {
            JSONObject o = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8));
            bundleId = o.optString("id", null);
            putAll(o.getJSONObject("entries"), entries);
            putAll(o.getJSONObject("mime"), mime);
            putAll(o.getJSONObject("headers"), headers);
            headers.remove("Content-Type");
            JSONArray f = o.getJSONArray("files");
            for (int i = 0; i < f.length(); i++) files.add(f.getString(i));
        } catch (Exception e) {
            bundleId = null;   // thiếu giao diện đóng sẵn: lấy giao diện từ máy chủ
        }
    }

    private static void putAll(JSONObject o, Map<String, String> m) throws Exception {
        Iterator<String> it = o.keys();
        while (it.hasNext()) { String k = it.next(); m.put(k, o.getString(k)); }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toByteArray();
    }

    // Hỏi máy chủ GET /api/platform/public/build. Máy chủ Bonedoc trả 200 {"web":"<16 hex>"} hoặc {"web":null} (chưa dựng giao diện).
    // Trả về: mã bản giao diện máy chủ ("" nếu null); NOT_BONEDOC nếu trả lời khác (trang web khác, 404, chuyển hướng);
    // null nếu không tới được hoặc lỗi 5xx (máy chủ tắt sau proxy): dùng giao diện trong app.
    private String checkServer(String o) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(o + "/api/platform/public/build").openConnection();
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", "BonedocApp/" + getString(R.string.app_version));
            c.setRequestProperty("Accept", "application/json");
            int st = c.getResponseCode();
            if (st >= 500) return null;
            if (st != 200) return NOT_BONEDOC;
            try (InputStream in = c.getInputStream()) {
                JSONObject j = new JSONObject(new String(readUpTo(in, 4096), StandardCharsets.UTF_8).trim());
                if (!j.has("web")) return NOT_BONEDOC;
                if (j.isNull("web")) return "";
                String id = j.optString("web", "");
                return BUILD_ID.matcher(id).matches() ? id : NOT_BONEDOC;
            }
        } catch (IOException e) {
            return null;
        } catch (Exception e) {
            return NOT_BONEDOC;   // trả lời nhưng không phải JSON của Bonedoc
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static byte[] readUpTo(InputStream in, int max) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[1024];
        int n;
        while (b.size() < max && (n = in.read(buf, 0, Math.min(buf.length, max - b.size()))) > 0) b.write(buf, 0, n);
        return b.toByteArray();
    }

    // Trang báo lỗi của app (không phải trang của máy chủ): Thử lại (kiểm lại máy chủ) / Đổi địa chỉ máy chủ.
    private void showPage(String title, String text) {
        if (web == null) return;
        String html = "<!doctype html><html lang=\"vi\" style=\"background:#fff;color-scheme:light\"><meta charset=\"utf-8\"><meta name=\"color-scheme\" content=\"light\">"
            + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
            + "<body style=\"font:16px system-ui,sans-serif;margin:48px 20px;background:#fff;color:#1c2429\"><h2>" + android.text.TextUtils.htmlEncode(title) + "</h2>"
            + "<p>" + android.text.TextUtils.htmlEncode(origin.toString()) + "</p><p>" + android.text.TextUtils.htmlEncode(text) + "</p>"
            + "<p><button onclick=\"BonedocNative.retry()\" style=\"padding:10px 18px\">Thử lại</button> "
            + "<button onclick=\"BonedocNative.server()\" style=\"padding:10px 18px\">Đổi địa chỉ máy chủ</button></p></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    // Đường dẫn -> tệp trong assets/web/, hoặc null (đi lên máy chủ).
    private String fileFor(String path) {
        if (path == null) return null;
        String rel = entries.get(path);
        if (rel == null) {
            if (path.length() < 2 || path.charAt(0) != '/' || path.endsWith("/") || path.contains("..") || path.startsWith("/api/")) return null;
            rel = path.substring(1);
            if (rel.equals("bundle.json")) return null;
        }
        return files.contains(rel) ? rel : null;
    }

    private WebResourceResponse bundled(WebResourceRequest req) {
        if (!useBundle || !"GET".equals(req.getMethod()) || !sameOrigin(req.getUrl())) return null;
        String rel = fileFor(req.getUrl().getPath());
        if (rel == null) return null;
        try {
            int dot = rel.lastIndexOf('.');
            String ct = dot >= 0 ? mime.get(rel.substring(dot)) : null;
            if (ct == null) ct = "application/octet-stream";
            String type = ct.split(";")[0].trim(), enc = ct.contains("charset=") ? "utf-8" : null;
            Map<String, String> h = new HashMap<>(headers);
            h.put("Cache-Control", "no-cache");
            return new WebResourceResponse(type, enc, 200, "OK", h, getAssets().open("web/" + rel));
        } catch (IOException e) {
            return null;
        }
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) { return bundled(req); }

        // Trang của máy chủ mở trong app; địa chỉ khác (Zalo, bản đồ, điện thoại, email) mở bằng app khác.
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (sameOrigin(u)) return false;
            openExternal(u);
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            pageOnServer = url != null && sameOrigin(Uri.parse(url));
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (url != null && sameOrigin(Uri.parse(url))) view.evaluateJavascript(DOWNLOAD_SHIM, null);
        }

        // Không tới được máy chủ khi lấy trang (giao diện từ máy chủ): trang báo lỗi có Thử lại / Đổi địa chỉ.
        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (!req.isForMainFrame()) return;
            showPage("Không kết nối được máy chủ", "Kiểm tra mạng rồi thử lại.");
        }
    }

    private class Chrome extends WebChromeClient {
        // Camera (quét mã, chụp ảnh giao hàng) chỉ cho trang của máy chủ.
        @Override
        public void onPermissionRequest(PermissionRequest r) {
            runOnUiThread(() -> {
                boolean wantsCamera = false;
                for (String res : r.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) wantsCamera = true;
                if (!wantsCamera || !sameOrigin(r.getOrigin())) { r.deny(); return; }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else { pendingCamera = r; requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA); }
            });
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String o, GeolocationPermissions.Callback cb) {
            if (!sameOrigin(Uri.parse(o))) { cb.invoke(o, false, false); return; }
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) { cb.invoke(o, true, false); return; }
            pendingGeo = cb; pendingGeoOrigin = o;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
        }

        // Chọn tệp / ảnh để tải lên. Ảnh: thêm lựa chọn chụp bằng camera (Android 10 trở lên, ảnh lưu vào Thư viện).
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;
            cameraOutput = null;
            Intent pick = params.createIntent();
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            Intent chooser = Intent.createChooser(pick, "Chọn tệp");
            boolean image = false;
            for (String t : params.getAcceptTypes()) if (t != null && t.startsWith("image")) image = true;
            if (image && Build.VERSION.SDK_INT >= 29 && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Images.Media.DISPLAY_NAME, "bonedoc-" + System.currentTimeMillis() + ".jpg");
                cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                cameraOutput = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (cameraOutput != null) {
                    Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, cameraOutput);
                    chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
                }
            }
            try {
                startActivityForResult(chooser, REQ_FILE);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                toast("Máy không có ứng dụng chọn tệp");
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req != REQ_FILE || fileCallback == null) return;
        Uri[] picked = WebChromeClient.FileChooserParams.parseResult(result, data);
        if (picked == null && result == RESULT_OK && cameraOutput != null) picked = new Uri[]{cameraOutput};
        else if (picked == null && cameraOutput != null) getContentResolver().delete(cameraOutput, null, null);   // bỏ ảnh trống khi người dùng hủy
        fileCallback.onReceiveValue(picked);
        fileCallback = null;
        cameraOutput = null;
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_CAMERA && pendingCamera != null) {
            if (ok) pendingCamera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else pendingCamera.deny();
            pendingCamera = null;
        } else if (req == REQ_LOCATION && pendingGeo != null) {
            pendingGeo.invoke(pendingGeoOrigin, ok, false);
            pendingGeo = null;
        }
    }

    private void openExternal(Uri u) {
        String s = u.getScheme();
        if (s == null || !(s.equals("http") || s.equals("https") || s.equals("tel") || s.equals("mailto") || s.equals("geo") || s.equals("zalo"))) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { toast("Không có ứng dụng mở được liên kết này"); }
    }

    // Tệp tải từ máy chủ (http/https): dùng DownloadManager, kèm cookie đăng nhập. blob:/data: do DOWNLOAD_SHIM chuyển sang saveFile.
    private void download(String url, String ua, String disposition, String type) {
        Uri u = Uri.parse(url);
        if (!sameOrigin(u)) { openExternal(u); return; }
        String name = URLUtil.guessFileName(url, disposition, type);
        DownloadManager.Request r = new DownloadManager.Request(u);
        String cookie = CookieManager.getInstance().getCookie(url);
        if (cookie != null) r.addRequestHeader("Cookie", cookie);
        r.addRequestHeader("User-Agent", ua)
            .setTitle(name)
            .setMimeType(type)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        if (Build.VERSION.SDK_INT >= 29) r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        else r.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
        ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
        toast("Đang tải về: " + name);
    }

    private void toast(String m) { runOnUiThread(() -> Toast.makeText(this, m, Toast.LENGTH_LONG).show()); }

    // Cầu nối cho trang (chỉ trang của máy chủ đang mở trong app, và trang báo lỗi của app).
    private class Native {
        @JavascriptInterface
        public void saveFile(String name, String type, String b64) {
            if (!pageOnServer) return;
            try {
                byte[] data = Base64.decode(b64, Base64.DEFAULT);
                if (data.length > MAX_SAVE_BYTES) { toast("Tệp quá lớn"); return; }
                String safe = String.valueOf(name).replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
                if (safe.isEmpty() || safe.length() > 120) safe = "tep";
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    cv.put(MediaStore.Downloads.MIME_TYPE, type);
                    Uri dst = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (dst == null) throw new IOException("không tạo được tệp");
                    try (OutputStream out = getContentResolver().openOutputStream(dst)) { out.write(data); }
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) throw new IOException("không có bộ nhớ");
                    try (FileOutputStream out = new FileOutputStream(new File(dir, safe))) { out.write(data); }
                }
                toast("Đã lưu vào Tải xuống: " + safe);
            } catch (Exception e) {
                toast("Không lưu được tệp");
            }
        }

        @JavascriptInterface
        public void toast(String m) { MainActivity.this.toast(String.valueOf(m)); }

        @JavascriptInterface
        public void retry() { runOnUiThread(MainActivity.this::recreate); }   // mở lại app: kiểm lại máy chủ rồi mới mở trang

        @JavascriptInterface
        public void server() { runOnUiThread(MainActivity.this::askServer); }
    }
}
