// Bonedoc.exe: app khách cho Windows. Mở máy chủ của phòng khám trong cửa sổ riêng (Edge / Chrome chế độ app).
// Biên dịch bằng csc.exe của .NET Framework 4 (C# 5), không NuGet:  node scripts/build-windows.js
//   Bonedoc.exe               mở app (lần đầu hỏi địa chỉ máy chủ)
//   Bonedoc.exe --cai-dat     hỏi lại địa chỉ máy chủ rồi mở
//   Bonedoc.exe --in-lenh     chỉ in lệnh sẽ chạy, không mở cửa sổ (để kiểm tự động)
//   Bonedoc.exe --url <địa chỉ>  dùng địa chỉ này (và lưu lại)
// Biến môi trường dùng khi kiểm: BONEDOC_CAU_HINH = thư mục chứa settings.json, BONEDOC_HO_SO = thư mục hồ sơ trình duyệt.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace Bonedoc
{
    internal static class Program
    {
        // Dạng http(s)://tên-miền[:cổng], không có đường dẫn.
        private static readonly Regex UrlRe = new Regex(@"^https?://[A-Za-z0-9.-]+(:\d{1,5})?$", RegexOptions.CultureInvariant);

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

        private static string ProfileDir()
        {
            string d = Environment.GetEnvironmentVariable("BONEDOC_HO_SO");
            if (!string.IsNullOrEmpty(d)) return d;
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Bonedoc\Edge");
        }

        private static string SettingsFile() { return Path.Combine(ConfigDir(), "settings.json"); }

        // settings.json: {"url":"https://..."}; đọc bằng biểu thức chính quy để khỏi cần thư viện JSON.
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

        private static void SaveUrl(string url)
        {
            Directory.CreateDirectory(ConfigDir());
            File.WriteAllText(SettingsFile(), "{\"url\":\"" + url + "\"}\r\n", new UTF8Encoding(false));
        }

        // Tìm trình duyệt: Edge, rồi Chrome. Trả null nếu không có.
        private static string FindBrowser()
        {
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
            string pf = Environment.GetEnvironmentVariable("ProgramFiles");
            string local = Environment.GetEnvironmentVariable("LocalAppData");
            string[] candidates = new string[]
            {
                Join(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                Join(pf, @"Microsoft\Edge\Application\msedge.exe"),
                Join(pf86, @"Google\Chrome\Application\chrome.exe"),
                Join(pf, @"Google\Chrome\Application\chrome.exe"),
                Join(local, @"Google\Chrome\Application\chrome.exe")
            };
            foreach (string c in candidates) if (c != null && File.Exists(c)) return c;
            return null;
        }

        private static string Join(string a, string b) { return string.IsNullOrEmpty(a) ? null : Path.Combine(a, b); }

        // Hộp nhập địa chỉ. Trả null nếu người dùng bấm Hủy.
        private static string Ask(string current)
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

        private static string Quote(string s) { return "\"" + s + "\""; }

        [STAThread]
        private static int Main(string[] args)
        {
            bool dry = false, setup = false;
            string urlArg = null;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--in-lenh") dry = true;
                else if (a == "--cai-dat") setup = true;
                else if (a == "--url" && i + 1 < args.Length) urlArg = Normalize(args[++i]);
            }
            if (urlArg != null && !ValidUrl(urlArg))
            {
                string m = "Địa chỉ không hợp lệ: " + urlArg + " (cần http(s)://máy[:cổng])";
                if (dry) Out(m); else MessageBox.Show(m, "Bonedoc", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 2;
            }

            string url = urlArg ?? LoadUrl();
            if (urlArg == null)
            {
                bool first = url == null;
                if (first || setup)
                {
                    if (dry)
                    {
                        // Chế độ in lệnh không bao giờ mở cửa sổ: dùng địa chỉ dựng sẵn nếu chưa có cấu hình.
                        if (url == null) url = DefaultUrl.Value;
                    }
                    else
                    {
                        Application.EnableVisualStyles();
                        Application.SetCompatibleTextRenderingDefault(false);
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

            string browser = FindBrowser();
            string target = url + "/quan-ly";   // phần mềm nhân viên (gốc / là trang giới thiệu)
            if (browser == null)
            {
                if (dry) { Out("MO-MAC-DINH " + target); return 0; }
                Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
                return 0;
            }
            string cmdArgs = "--user-data-dir=" + Quote(ProfileDir()) + " --app=" + Quote(target) + " --no-first-run --no-default-browser-check";
            if (dry) { Out(Quote(browser) + " " + cmdArgs); return 0; }
            Process.Start(new ProcessStartInfo(browser, cmdArgs) { UseShellExecute = false });
            return 0;
        }
    }
}
