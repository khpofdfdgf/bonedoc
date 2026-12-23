// Bonedoc.exe: app Windows của Bonedoc. Giao diện (bản React đã dựng) nằm sẵn trong thư mục web\ cạnh app;
// app chỉ gọi máy chủ của phòng khám để lấy dữ liệu (/api/...). Hiển thị bằng WebView2 (bộ hiển thị Edge có sẵn trên Windows 10/11).
// Mọi yêu cầu tới địa chỉ máy chủ: tệp có trong web\ (trang /quan-ly, /assets/...) thì trả ngay từ máy, còn lại đi lên máy chủ.
// Vẫn đúng gốc của máy chủ nên cookie đăng nhập, CSP và chống CSRF giống hệt bản web.
// Bản giao diện trong app khác bản máy chủ đang chạy (GET /api/platform/public/build) thì lấy giao diện từ máy chủ, để khớp API.
// App chỉ mở máy chủ Bonedoc: địa chỉ trả lời mà không phải Bonedoc (vd. youtube.com) thì không lưu, không mở, chỉ hiện trang báo lỗi.
// Biên dịch: csc.exe .NET Framework 4 (C# 5) + Microsoft.Web.WebView2 (NuGet, tải và kiểm mã băm lúc dựng): node scripts/build-windows.js
//   Bonedoc.exe                  mở app (lần đầu hỏi địa chỉ máy chủ)
//   Bonedoc.exe --cai-dat        hỏi lại địa chỉ máy chủ rồi mở
//   Bonedoc.exe --url <địa chỉ>  dùng địa chỉ này (và lưu lại)
//   Bonedoc.exe --in-lenh        in địa chỉ sẽ mở, bản giao diện, bản WebView2; không mở cửa sổ (để kiểm tự động)
//   Bonedoc.exe --kiem-may-chu   như --in-lenh, thêm dòng MAY-CHU BONEDOC <mã bản|KHONG-CO> | KHAC [gốc chuyển tới] | KHONG-TOI
// Trong app: Alt+Space > "Đổi địa chỉ máy chủ...". F5 tải lại, Ctrl + / Ctrl - phóng to, thu nhỏ.
// Biến môi trường khi kiểm: BONEDOC_CAU_HINH = thư mục chứa settings.json, BONEDOC_HO_SO = thư mục dữ liệu WebView2.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Bonedoc
{
    internal static class Program
    {
        internal const string StaffPath = "/quan-ly";   // phần mềm nhân viên (gốc / là trang giới thiệu)

        // Dạng http(s)://tên-miền[:cổng], không có đường dẫn.
        private static readonly Regex UrlRe = new Regex(@"^https?://[A-Za-z0-9.-]+(:\d{1,5})?$", RegexOptions.CultureInvariant);

        internal static string AppDir { get { return Path.GetDirectoryName(Application.ExecutablePath); } }

        internal static string Normalize(string s)
        {
            s = (s ?? "").Trim();
            while (s.EndsWith("/")) s = s.Substring(0, s.Length - 1);
            return s;
        }

        internal static bool ValidUrl(string s)
        {
            if (!UrlRe.IsMatch(s)) return false;
            int i = s.IndexOf("://", StringComparison.Ordinal) + 3;
            string host = s.Substring(i);
            int c = host.IndexOf(':');
            if (c >= 0)
            {
                int port;
                if (!int.TryParse(host.Substring(c + 1), out port) || port < 1 || port > 65535) return false;
                host = host.Substring(0, c);
            }
            return host.Length > 0 && !host.StartsWith(".") && !host.StartsWith("-");
        }

        private static string ConfigDir()
        {
            string d = Environment.GetEnvironmentVariable("BONEDOC_CAU_HINH");
            if (!string.IsNullOrEmpty(d)) return d;
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Bonedoc");
        }

        internal static string ProfileDir()
        {
            string d = Environment.GetEnvironmentVariable("BONEDOC_HO_SO");
            if (!string.IsNullOrEmpty(d)) return d;
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Bonedoc\WebView2");
        }

        private static string SettingsFile() { return Path.Combine(ConfigDir(), "settings.json"); }

        // settings.json: {"url":"https://..."}
        private static string LoadUrl()
        {
            try
            {
                string f = SettingsFile();
                if (!File.Exists(f)) return null;
                Match m = Regex.Match(File.ReadAllText(f, Encoding.UTF8), "\"url\"\\s*:\\s*\"([^\"]*)\"");
                if (!m.Success) return null;
                string u = Normalize(m.Groups[1].Value);
                return ValidUrl(u) ? u : null;
            }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }

        internal static void SaveUrl(string url)
        {
            Directory.CreateDirectory(ConfigDir());
            File.WriteAllText(SettingsFile(), "{\"url\":\"" + url + "\"}\r\n", new UTF8Encoding(false));
        }

        // Thư mục WebView2Loader.dll theo kiến trúc tiến trình: runtimes\win-x64|win-x86|win-arm64\native.
        private static string LoaderDir()
        {
            string arch = Environment.Is64BitProcess ? "win-x64" : "win-x86";
            if (string.Equals(Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE"), "ARM64", StringComparison.OrdinalIgnoreCase)) arch = "win-arm64";
            return Path.Combine(AppDir, "runtimes", arch, "native");
        }

        // Bản WebView2 Runtime trên máy, null nếu chưa cài.
        internal static string WebView2Version()
        {
            try { return CoreWebView2Environment.GetAvailableBrowserVersionString(); }
            catch (Exception) { return null; }
        }

        internal static string AppVersion()
        {
            object[] a = Assembly.GetExecutingAssembly().GetCustomAttributes(typeof(AssemblyInformationalVersionAttribute), false);
            return a.Length > 0 ? ((AssemblyInformationalVersionAttribute)a[0]).InformationalVersion : "0";
        }

        // Thân trả lời của máy chủ Bonedoc: {"web":"<16 hex>"} hoặc {"web":null} (máy chủ chưa dựng giao diện).
        private static readonly Regex BuildRe = new Regex("^\\s*\\{.*\"web\"\\s*:\\s*(?:\"([0-9a-f]{16})\"|null).*\\}\\s*$", RegexOptions.CultureInvariant | RegexOptions.Singleline);

        // Hỏi máy chủ GET /api/platform/public/build.
        //   Bonedoc:     200 + thân như trên. WebId = bản giao diện máy chủ đang phục vụ (khác bản trong app thì lấy giao diện từ máy chủ).
        //   NotBonedoc:  trả lời khác (trang web khác, 404, chuyển hướng): app không mở trang đó.
        //   Unreachable: không tới được, hoặc lỗi 5xx (máy chủ tắt sau proxy): dùng giao diện trong app, từng việc báo mất mạng.
        internal static ServerCheck Check(string origin)
        {
            ServerCheck c = new ServerCheck();
            c.Kind = ServerKind.Unreachable;
            try { ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072 | (SecurityProtocolType)12288; }
            catch (Exception) { try { ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; } catch (Exception) { } }
            try
            {
                HttpWebRequest r = (HttpWebRequest)WebRequest.Create(origin + "/api/platform/public/build");
                r.Timeout = 4000; r.ReadWriteTimeout = 4000; r.AllowAutoRedirect = false;
                r.UserAgent = "BonedocApp/" + AppVersion();
                r.Accept = "application/json";
                using (HttpWebResponse res = (HttpWebResponse)r.GetResponse())
                {
                    int st = (int)res.StatusCode;
                    if (st >= 500) return c;
                    if (st != 200)
                    {
                        c.Kind = ServerKind.NotBonedoc;
                        if (st >= 300 && st < 400) c.MovedTo = OriginOf(res.Headers["Location"], origin);
                        return c;
                    }
                    string body;
                    using (StreamReader sr = new StreamReader(res.GetResponseStream(), Encoding.UTF8)) body = ReadUpTo(sr, 4096);
                    Match m = BuildRe.Match(body);
                    c.Kind = m.Success ? ServerKind.Bonedoc : ServerKind.NotBonedoc;
                    if (m.Success && m.Groups[1].Success) c.WebId = m.Groups[1].Value;
                    return c;
                }
            }
            catch (WebException ex)
            {
                HttpWebResponse res = ex.Response as HttpWebResponse;
                if (res != null)
                {
                    int st = (int)res.StatusCode;
                    if (st < 500) c.Kind = ServerKind.NotBonedoc;
                    if (st >= 300 && st < 400) c.MovedTo = OriginOf(res.Headers["Location"], origin);
                }
                if (ex.Response != null) ex.Response.Close();
                return c;
            }
            catch (Exception) { return c; }
        }

        private static string ReadUpTo(TextReader r, int max)
        {
            char[] buf = new char[max];
            int n = 0, k;
            while (n < max && (k = r.Read(buf, n, max - n)) > 0) n += k;
            return new string(buf, 0, n);
        }

        // Gốc http(s)://máy[:cổng] của địa chỉ chuyển hướng; null nếu không có hoặc trùng gốc đang hỏi.
        private static string OriginOf(string location, string from)
        {
            Uri u;
            if (string.IsNullOrEmpty(location) || !Uri.TryCreate(new Uri(from), location, out u)) return null;
            if (u.Scheme != "http" && u.Scheme != "https") return null;
            string o = u.Scheme + "://" + u.Host + (u.IsDefaultPort ? "" : ":" + u.Port);
            return string.Equals(o, from, StringComparison.OrdinalIgnoreCase) ? null : o;
        }

        internal static string NotBonedocText(string movedTo)
        {
            return (movedTo != null ? "Địa chỉ này chuyển sang " + movedTo + ". " : "") + "App chỉ mở máy chủ Bonedoc của phòng khám. Hãy kiểm tra lại địa chỉ.";
        }

        // Hộp nhập địa chỉ. Trả null nếu người dùng bấm Hủy.
        internal static string Ask(string current)
        {
            using (Form f = new Form())
            using (Label lb = new Label())
            using (Label hint = new Label())
            using (TextBox tb = new TextBox())
            using (Button ok = new Button())
            using (Button cancel = new Button())
            {
                f.Text = "Bonedoc - Địa chỉ máy chủ";
                f.FormBorderStyle = FormBorderStyle.FixedDialog;
                f.StartPosition = FormStartPosition.CenterScreen;
                f.MaximizeBox = false; f.MinimizeBox = false; f.ShowInTaskbar = true;
                f.ClientSize = new Size(460, 150);
                try { f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
                lb.Text = "Nhập địa chỉ máy chủ Bonedoc của phòng khám:";
                lb.SetBounds(14, 14, 432, 20);
                tb.Text = current ?? "";
                tb.SetBounds(14, 38, 432, 24);
                hint.Text = "Ví dụ: https://phongkham.vn hoặc http://192.168.1.10:3000";
                hint.ForeColor = SystemColors.GrayText;
                hint.SetBounds(14, 66, 432, 20);
                ok.Text = "Mở Bonedoc";
                ok.SetBounds(236, 104, 100, 28);
                cancel.Text = "Hủy";
                cancel.SetBounds(346, 104, 100, 28);
                cancel.DialogResult = DialogResult.Cancel;
                f.CancelButton = cancel;
                f.AcceptButton = ok;
                string result = null;
                ok.Click += delegate
                {
                    string u = Normalize(tb.Text);
                    if (!ValidUrl(u))
                    {
                        MessageBox.Show(f, "Địa chỉ chưa đúng. Cần dạng http://tên-máy[:cổng] hoặc https://tên-miền, không có đường dẫn phía sau.", "Bonedoc", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                        tb.Focus();
                        return;
                    }
                    // Chỉ lưu địa chỉ của máy chủ Bonedoc. Chưa tới được (máy chủ tắt, mạng chưa thông) thì hỏi có lưu không.
                    Cursor.Current = Cursors.WaitCursor;
                    ServerCheck c = Check(u);
                    Cursor.Current = Cursors.Default;
                    if (c.Kind == ServerKind.NotBonedoc)
                    {
                        MessageBox.Show(f, u + " không phải máy chủ Bonedoc.\r\n" + NotBonedocText(c.MovedTo), "Bonedoc", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                        tb.Focus();
                        return;
                    }
                    if (c.Kind == ServerKind.Unreachable && MessageBox.Show(f, "Chưa kết nối được " + u + ".\r\nMáy chủ có thể đang tắt hoặc mạng chưa thông. Vẫn lưu địa chỉ này?",
                        "Bonedoc", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                    {
                        tb.Focus();
                        return;
                    }
                    result = u;
                    f.DialogResult = DialogResult.OK;
                };
                f.Controls.AddRange(new Control[] { lb, tb, hint, ok, cancel });
                f.Shown += delegate { tb.Focus(); tb.SelectAll(); };
                return f.ShowDialog() == DialogResult.OK ? result : null;
            }
        }

        // Ghi ra đầu ra chuẩn (UTF-8) mà không cần cửa sổ dòng lệnh.
        private static void Out(string s)
        {
            try
            {
                byte[] b = new UTF8Encoding(false).GetBytes(s + "\r\n");
                using (Stream o = Console.OpenStandardOutput()) { o.Write(b, 0, b.Length); o.Flush(); }
            }
            catch (Exception) { }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            bool dry = false, setup = false, check = false;
            string urlArg = null;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--in-lenh") dry = true;
                else if (a == "--kiem-may-chu") { dry = true; check = true; }
                else if (a == "--cai-dat") setup = true;
                else if (a == "--url" && i + 1 < args.Length) urlArg = Normalize(args[++i]);
            }
            if (urlArg != null && !ValidUrl(urlArg))
            {
                string m = "Địa chỉ không hợp lệ: " + urlArg + " (cần http(s)://máy[:cổng])";
                if (dry) Out(m); else MessageBox.Show(m, "Bonedoc", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 2;
            }
            if (!dry)
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
            }

            string url = urlArg ?? LoadUrl();
            if (urlArg == null)
            {
                if (url == null || setup)
                {
                    // Chế độ in không bao giờ mở cửa sổ: dùng địa chỉ dựng sẵn nếu chưa có cấu hình.
                    if (dry) { if (url == null) url = DefaultUrl.Value; }
                    else
                    {
                        url = Ask(url ?? DefaultUrl.Value);
                        if (url == null) return 1;
                        SaveUrl(url);
                    }
                }
            }
            else if (!dry) SaveUrl(url);

            if (string.IsNullOrEmpty(url))
            {
                Out("Chưa có địa chỉ máy chủ. Chạy: Bonedoc.exe --cai-dat");
                return 2;
            }

            try { CoreWebView2Environment.SetLoaderDllFolderPath(LoaderDir()); } catch (Exception) { }
            Bundle bundle = Bundle.Load(Path.Combine(AppDir, "web"));
            string wv = WebView2Version();
            if (dry)
            {
                Out("DIA-CHI " + url + StaffPath);
                Out("GIAO-DIEN " + (bundle != null ? bundle.Id : "THIEU"));
                Out("WEBVIEW2 " + (wv ?? "THIEU"));
                if (check)
                {
                    ServerCheck c = Check(url);
                    Out("MAY-CHU " + (c.Kind == ServerKind.Bonedoc ? "BONEDOC " + (c.WebId ?? "KHONG-CO")
                        : c.Kind == ServerKind.NotBonedoc ? "KHAC" + (c.MovedTo != null ? " " + c.MovedTo : "") : "KHONG-TOI"));
                }
                return 0;
            }
            if (bundle == null)
            {
                MessageBox.Show("Thiếu thư mục giao diện (web\\bundle.json) cạnh Bonedoc.exe. Hãy cài lại Bonedoc.", "Bonedoc", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 3;
            }
            if (wv == null)
            {
                if (MessageBox.Show("Máy chưa có Microsoft Edge WebView2 Runtime (bộ hiển thị giao diện, miễn phí của Microsoft). Mở trang tải về?", "Bonedoc", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                {
                    try { Process.Start(new ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703") { UseShellExecute = true }); } catch (Exception) { }
                }
                return 3;
            }
            Application.Run(new MainForm(url, bundle, url + StaffPath, null, null));
            return 0;
        }
    }

    internal enum ServerKind { Unreachable, NotBonedoc, Bonedoc }

    // Kết quả Program.Check: loại máy chủ, bản giao diện máy chủ đang phục vụ, gốc mà địa chỉ chuyển hướng tới (nếu có).
    internal sealed class ServerCheck
    {
        internal ServerKind Kind;
        internal string WebId;
        internal string MovedTo;
    }

    // web\bundle.json do scripts/pkg/common.js (buildAppBundle) ghi: mã bản, đường dẫn vào trang, header bảo mật, kiểu tệp.
    internal sealed class Bundle
    {
        internal string Id, Dir;
        private readonly Dictionary<string, string> entries = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly Dictionary<string, string> mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private string baseHeaders = "";

        internal static Bundle Load(string dir)
        {
            try
            {
                string f = Path.Combine(dir, "bundle.json");
                if (!File.Exists(f)) return null;
                Dictionary<string, object> o = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(f, Encoding.UTF8));
                Bundle b = new Bundle();
                b.Dir = Path.GetFullPath(dir).TrimEnd('\\');
                b.Id = o["id"] as string;
                if (string.IsNullOrEmpty(b.Id) || !File.Exists(Path.Combine(dir, "index.html"))) return null;
                foreach (KeyValuePair<string, object> kv in (Dictionary<string, object>)o["entries"]) b.entries[kv.Key] = Convert.ToString(kv.Value);
                foreach (KeyValuePair<string, object> kv in (Dictionary<string, object>)o["mime"]) b.mime[kv.Key] = Convert.ToString(kv.Value);
                StringBuilder h = new StringBuilder();
                foreach (KeyValuePair<string, object> kv in (Dictionary<string, object>)o["headers"])
                {
                    string v = Convert.ToString(kv.Value);
                    if (kv.Key.IndexOfAny(new[] { '\r', '\n', ':' }) < 0 && v.IndexOfAny(new[] { '\r', '\n' }) < 0) h.Append(kv.Key).Append(": ").Append(v).Append("\r\n");
                }
                b.baseHeaders = h.ToString();
                return b;
            }
            catch (Exception) { return null; }
        }

        // Đường dẫn (đã giải mã) -> tệp trong web\, hoặc null nếu không có (khi đó yêu cầu đi lên máy chủ).
        internal string FileFor(string absPath)
        {
            string p;
            try { p = Uri.UnescapeDataString(absPath ?? ""); } catch (Exception) { return null; }
            string rel;
            if (!entries.TryGetValue(p, out rel))
            {
                if (p.Length < 2 || p[0] != '/' || p.EndsWith("/") || p.IndexOf('\\') >= 0 || p.IndexOf(':') >= 0 || p.IndexOf('\0') >= 0 || p.Contains("..")) return null;
                if (p.StartsWith("/api/", StringComparison.Ordinal)) return null;
                rel = p.Substring(1);
                if (rel.Equals("bundle.json", StringComparison.OrdinalIgnoreCase)) return null;
            }
            string full;
            try { full = Path.GetFullPath(Path.Combine(Dir, rel.Replace('/', '\\'))); } catch (Exception) { return null; }
            if (!full.StartsWith(Dir + "\\", StringComparison.OrdinalIgnoreCase)) return null;
            return File.Exists(full) ? full : null;
        }

        internal string HeadersFor(string file)
        {
            string ct;
            if (!mime.TryGetValue(Path.GetExtension(file), out ct)) ct = "application/octet-stream";
            return "Content-Type: " + ct + "\r\nCache-Control: no-cache\r\n" + baseHeaders;
        }
    }

    internal sealed class MainForm : Form
    {
        private const int WM_SYSCOMMAND = 0x112, MF_STRING = 0x0, MF_SEPARATOR = 0x800, ID_RELOAD = 0x1F10, ID_SERVER = 0x1F20;
        [DllImport("user32.dll")] private static extern IntPtr GetSystemMenu(IntPtr hWnd, bool bRevert);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool AppendMenu(IntPtr hMenu, int uFlags, int uIDNewItem, string lpNewItem);

        private readonly string origin, startUrl;
        private readonly Uri originUri;
        private readonly Bundle bundle;
        private readonly WebView2 view;
        private CoreWebView2Environment env;
        private bool? useBundle;

        internal MainForm(string origin, Bundle bundle, string startUrl, CoreWebView2Environment env, bool? useBundle)
        {
            this.origin = origin; this.originUri = new Uri(origin); this.bundle = bundle; this.startUrl = startUrl; this.env = env; this.useBundle = useBundle;
            Text = "Bonedoc";
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1280, 820);
            MinimumSize = new Size(800, 560);
            view = new WebView2();
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = Color.White;
            Controls.Add(view);
            Load += async delegate { await StartAsync(); };
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            IntPtr m = GetSystemMenu(Handle, false);
            AppendMenu(m, MF_SEPARATOR, 0, null);
            AppendMenu(m, MF_STRING, ID_RELOAD, "Tải lại\tF5");
            AppendMenu(m, MF_STRING, ID_SERVER, "Đổi địa chỉ máy chủ...");
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_SYSCOMMAND)
            {
                int id = m.WParam.ToInt32() & 0xFFF0;
                if (id == ID_RELOAD) { if (view.CoreWebView2 != null) view.CoreWebView2.Reload(); return; }
                if (id == ID_SERVER) { ChangeServer(); return; }
            }
            base.WndProc(ref m);
        }

        private void ChangeServer()
        {
            string u = Program.Ask(origin);
            if (u == null || u == origin) return;
            Program.SaveUrl(u);
            try { Process.Start(new ProcessStartInfo(Application.ExecutablePath) { UseShellExecute = false }); } catch (Exception) { }
            Application.Exit();
        }

        private async Task StartAsync()
        {
            try
            {
                // Cửa sổ chính hỏi máy chủ song song lúc dựng WebView2; cửa sổ mới (máy chủ đã kiểm ở cửa sổ chính) mở luôn.
                string o = origin;
                Task<ServerCheck> check = useBundle.HasValue ? null : Task.Run(() => Program.Check(o));
                if (env == null) env = await CoreWebView2Environment.CreateAsync(null, Program.ProfileDir(), null);
                await view.EnsureCoreWebView2Async(env);
                CoreWebView2 w = view.CoreWebView2;
                w.Settings.UserAgent = w.Settings.UserAgent + " BonedocApp/" + Program.AppVersion();
                w.Settings.IsStatusBarEnabled = false;
                w.Settings.IsPasswordAutosaveEnabled = false;   // máy dùng chung ở phòng khám: không tự lưu mật khẩu
                w.Settings.AreDevToolsEnabled = Environment.GetEnvironmentVariable("BONEDOC_DEVTOOLS") == "1";
                w.AddWebResourceRequestedFilter(origin + "/*", CoreWebView2WebResourceContext.All);
                w.WebResourceRequested += OnResource;
                w.NavigationStarting += OnNavigating;
                w.NewWindowRequested += OnNewWindow;
                w.PermissionRequested += OnPermission;
                w.NavigationCompleted += OnCompleted;
                w.WebMessageReceived += OnMessage;
                w.DocumentTitleChanged += delegate { Text = string.IsNullOrEmpty(w.DocumentTitle) ? "Bonedoc" : "Bonedoc - " + w.DocumentTitle; };
                if (check == null) w.Navigate(startUrl);
                else Open(await check);
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "Không mở được giao diện: " + ex.Message, "Bonedoc", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        // Máy chủ Bonedoc: mở (giao diện trong app nếu cùng bản). Không tới được: giao diện trong app.
        // Không phải máy chủ Bonedoc (vd. địa chỉ lưu nhầm youtube.com): không mở trang đó, chỉ hiện trang báo lỗi.
        private void Open(ServerCheck c)
        {
            if (view.CoreWebView2 == null) return;
            if (c.Kind == ServerKind.NotBonedoc)
            {
                ShowPage("Đây không phải máy chủ Bonedoc", Program.NotBonedocText(c.MovedTo));
                return;
            }
            useBundle = c.Kind == ServerKind.Unreachable || c.WebId == bundle.Id;
            view.CoreWebView2.Navigate(startUrl);
        }

        // Nút Thử lại: hỏi lại máy chủ rồi mới mở.
        private async void Recheck()
        {
            try
            {
                string o = origin;
                Open(await Task.Run(() => Program.Check(o)));
            }
            catch (Exception) { }
        }

        private void ShowPage(string title, string text)
        {
            // Nền trắng cố định: Windows để chế độ tối thì trang không có nền tự thành đen, chữ tối không đọc được.
            string html = "<!doctype html><html lang=\"vi\" style=\"background:#fff;color-scheme:light\"><meta charset=\"utf-8\"><meta name=\"color-scheme\" content=\"light\"><title>Bonedoc</title>"
                + "<body style=\"font:16px Segoe UI,system-ui,sans-serif;margin:64px auto;max-width:520px;padding:0 16px;background:#fff;color:#1c2429\">"
                + "<h2>" + WebUtility.HtmlEncode(title) + "</h2><p>" + WebUtility.HtmlEncode(origin) + "</p><p>" + WebUtility.HtmlEncode(text) + "</p>"
                + "<p><button onclick=\"chrome.webview.postMessage('retry')\" style=\"padding:8px 16px\">Thử lại</button> "
                + "<button onclick=\"chrome.webview.postMessage('server')\" style=\"padding:8px 16px\">Đổi địa chỉ máy chủ</button></p></body></html>";
            view.CoreWebView2.NavigateToString(html);
        }

        private bool SameOrigin(Uri u)
        {
            return u.Scheme == originUri.Scheme && string.Equals(u.Host, originUri.Host, StringComparison.OrdinalIgnoreCase) && u.Port == originUri.Port;
        }

        // Tệp giao diện có trong web\ -> trả từ máy; API và mọi thứ khác -> đi lên máy chủ như thường.
        private void OnResource(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            if (useBundle != true) return;
            try
            {
                string method = e.Request.Method;
                if (method != "GET" && method != "HEAD") return;
                Uri u;
                if (!Uri.TryCreate(e.Request.Uri, UriKind.Absolute, out u) || !SameOrigin(u)) return;
                string file = bundle.FileFor(u.AbsolutePath);
                if (file == null) return;
                e.Response = env.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(file)), 200, "OK", bundle.HeadersFor(file));
            }
            catch (Exception) { /* để yêu cầu đi lên máy chủ */ }
        }

        // Trang của máy chủ mở trong app; địa chỉ ngoài (Zalo, bản đồ, mailto, tel...) mở bằng trình duyệt / ứng dụng mặc định.
        private void OnNavigating(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            Uri u;
            if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out u)) return;
            if (SameOrigin(u) || u.Scheme == "about" || u.Scheme == "data") return;
            e.Cancel = true;
            OpenExternal(u);
        }

        private void OnNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            Uri u;
            if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out u)) return;
            if (!SameOrigin(u)) { OpenExternal(u); return; }
            // Cửa sổ mới (vd. màn hình TV gọi số, bản in) dùng chung hồ sơ: vẫn đăng nhập.
            new MainForm(origin, bundle, e.Uri, env, useBundle).Show();
        }

        private static void OpenExternal(Uri u)
        {
            string s = u.Scheme;
            if (s != "http" && s != "https" && s != "mailto" && s != "tel") return;
            try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); } catch (Exception) { }
        }

        // Camera (quét mã) và vị trí cho trang của máy chủ; quyền khác để WebView2 hỏi người dùng; trang ngoài: từ chối.
        private void OnPermission(object sender, CoreWebView2PermissionRequestedEventArgs e)
        {
            Uri u;
            if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out u) || !SameOrigin(u)) { e.State = CoreWebView2PermissionState.Deny; return; }
            if (e.PermissionKind == CoreWebView2PermissionKind.Camera || e.PermissionKind == CoreWebView2PermissionKind.Geolocation) e.State = CoreWebView2PermissionState.Allow;
        }

        // Giao diện lấy từ máy chủ mà không tới được máy chủ: trang báo lỗi có nút Thử lại / Đổi địa chỉ.
        private void OnCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            // Máy chủ đã trả lời (kể cả 404, 500) thì giữ trang của máy chủ; chỉ thay khi không tới được máy chủ.
            if (e.IsSuccess || e.HttpStatusCode > 0 || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            ShowPage("Không kết nối được máy chủ", "Kiểm tra mạng hoặc địa chỉ máy chủ.");
        }

        private void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string m;
            try { m = e.TryGetWebMessageAsString(); } catch (Exception) { return; }
            if (m == "retry") Recheck();
            else if (m == "server") ChangeServer();
        }
    }
}
