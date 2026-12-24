// Hybrid Blocker companion for Windows.
//
// Started by Chrome through Native Messaging when the extension connects, and
// ends when the extension disconnects or Chrome closes. While it runs it shows
// a notification-area icon. It opens no network port, installs nothing, and
// writes only inside the folder it was unpacked to (<root>\data and
// <root>\extension when the user applies an update).
//
// Language level: C# 5, so that the compiler shipped with Windows
// (%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe) can build it.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Companion
{
    private const int Protocol = 1;
    private const string UbolStore = "https://chromewebstore.google.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh";
    private const string UboStore = "https://addons.mozilla.org/firefox/addon/ublock-origin/";
    private const long MaxDownload = 64L * 1024 * 1024;

    private static string root, extDir, dataDir;
    private static NotifyIcon icon;
    private static SynchronizationContext ui;
    private static Stream stdout;
    private static readonly object writeLock = new object();
    private static readonly object logLock = new object();
    private static Dictionary<string, object> cachedFeed;
    private static DateTime cachedFeedAt = DateTime.MinValue;

    // ---------------------------------------------------------------- utils

    private static JavaScriptSerializer Json()
    {
        return new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024, RecursionLimit = 64 };
    }

    private static Dictionary<string, object> Obj(params object[] kv)
    {
        var d = new Dictionary<string, object>();
        for (int i = 0; i + 1 < kv.Length; i += 2) { d[(string)kv[i]] = kv[i + 1]; }
        return d;
    }

    private static string Str(IDictionary<string, object> d, string key)
    {
        object v;
        return d != null && d.TryGetValue(key, out v) && v != null ? Convert.ToString(v) : null;
    }

    private static void Log(string message)
    {
        try
        {
            lock (logLock)
            {
                Directory.CreateDirectory(dataDir);
                string file = Path.Combine(dataDir, "companion.log");
                var info = new FileInfo(file);
                if (info.Exists && info.Length > 256 * 1024) { File.Copy(file, file + ".1", true); File.Delete(file); }
                File.AppendAllText(file, DateTime.UtcNow.ToString("s") + "Z " + message + Environment.NewLine, Encoding.UTF8);
            }
        }
        catch (Exception) { /* logging must never break the host */ }
    }

    internal static int CompareVersions(string a, string b)
    {
        string[] x = (a ?? "").Split('.'), y = (b ?? "").Split('.');
        for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
        {
            long p = 0, q = 0;
            if (i < x.Length) { long.TryParse(x[i], out p); }
            if (i < y.Length) { long.TryParse(y[i], out q); }
            if (p != q) { return p < q ? -1 : 1; }
        }
        return 0;
    }

    private static string Sha256File(string file)
    {
        using (var sha = SHA256.Create())
        using (var s = File.OpenRead(file))
        {
            return BitConverter.ToString(sha.ComputeHash(s)).Replace("-", "").ToLowerInvariant();
        }
    }

    private static Dictionary<string, object> ReadJsonFile(string file)
    {
        return Json().Deserialize<Dictionary<string, object>>(File.ReadAllText(file, Encoding.UTF8));
    }

    private static string ExtensionVersion()
    {
        try { return Str(ReadJsonFile(Path.Combine(extDir, "manifest.json")), "version"); }
        catch (Exception) { return null; }
    }

    private static string PackageVersion()
    {
        try { return Str(ReadJsonFile(Path.Combine(root, "VERSION.json")), "version"); }
        catch (Exception) { return null; }
    }

    // ------------------------------------------------------- native messaging

    private static bool ReadExact(Stream s, byte[] buf, int n)
    {
        int got = 0;
        while (got < n)
        {
            int r = s.Read(buf, got, n - got);
            if (r <= 0) { return false; }
            got += r;
        }
        return true;
    }

    private static void Send(Dictionary<string, object> message)
    {
        byte[] body = Encoding.UTF8.GetBytes(Json().Serialize(message));
        lock (writeLock)
        {
            try
            {
                stdout.Write(BitConverter.GetBytes(body.Length), 0, 4);
                stdout.Write(body, 0, body.Length);
                stdout.Flush();
            }
            catch (IOException) { /* Chrome went away */ }
        }
    }

    private static void ReadLoop()
    {
        try
        {
            using (Stream stdin = Console.OpenStandardInput())
            {
                var len = new byte[4];
                while (ReadExact(stdin, len, 4))
                {
                    int n = BitConverter.ToInt32(len, 0);
                    if (n <= 0 || n > 4 * 1024 * 1024) { break; }
                    var body = new byte[n];
                    if (ReadExact(stdin, body, n) == false) { break; }
                    Dictionary<string, object> req;
                    try { req = Json().Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(body)); }
                    catch (Exception) { continue; }
                    if (req == null) { continue; }
                    object id;
                    req.TryGetValue("id", out id);
                    Dictionary<string, object> res;
                    try { res = Handle(req); }
                    catch (Exception e) { Log("error in " + Str(req, "cmd") + ": " + e.GetType().Name + ": " + e.Message); res = Obj("ok", false, "error", e.Message); }
                    if (res == null) { break; }
                    res["id"] = id;
                    Send(res);
                }
            }
        }
        catch (Exception e) { Log("read loop ended: " + e.Message); }
        ui.Post(_ => Application.Exit(), null);
    }

    private static Dictionary<string, object> Handle(Dictionary<string, object> req)
    {
        string cmd = Str(req, "cmd");
        if (cmd == "hello")
        {
            return Obj("ok", true, "protocol", Protocol, "companionVersion", BuildInfo.CompanionVersion,
                "packageVersion", PackageVersion(), "extensionVersion", ExtensionVersion(),
                "root", root, "tray", true, "features", new[] { "update", "rollback", "compare", "tray" });
        }
        if (cmd == "setStatus")
        {
            string state = Str(req, "state") ?? "running";
            string text = Str(req, "text") ?? "";
            ui.Post(_ => SetTray(state, text), null);
            return Obj("ok", true);
        }
        if (cmd == "checkUpdate") { return CheckUpdate(); }
        if (cmd == "applyUpdate") { return ApplyUpdate(); }
        if (cmd == "rollback") { return Rollback(); }
        if (cmd == "compare")
        {
            object dry;
            req.TryGetValue("dryRun", out dry);
            return Compare(Str(req, "target"), Str(req, "url"), dry is bool && (bool)dry);
        }
        if (cmd == "quit") { return null; }
        return Obj("ok", false, "error", "unknown command");
    }

    // ----------------------------------------------------------------- tray

    private static Icon Draw(Color background)
    {
        using (var bmp = new Bitmap(32, 32))
        using (var g = Graphics.FromImage(bmp))
        using (var brush = new SolidBrush(background))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);
            g.FillRectangle(brush, 2, 2, 28, 28);
            g.FillRectangle(Brushes.White, 9, 8, 4, 16);
            g.FillRectangle(Brushes.White, 19, 8, 4, 16);
            g.FillRectangle(Brushes.White, 12, 14, 8, 4);
            return Icon.FromHandle(bmp.GetHicon());
        }
    }

    private static readonly Dictionary<string, Icon> icons = new Dictionary<string, Icon>();

    private static void SetTray(string state, string text)
    {
        string key = state == "error" || state == "attention" ? state : "running";
        Icon drawn;
        if (icons.TryGetValue(key, out drawn) == false)
        {
            Color c = key == "error" ? Color.FromArgb(185, 28, 28)
                    : key == "attention" ? Color.FromArgb(180, 83, 9)
                    : Color.FromArgb(15, 118, 110);
            drawn = Draw(c);
            icons[key] = drawn;      // one handle per state for the life of the process
        }
        icon.Icon = drawn;
        string tip = "Hybrid Blocker " + (ExtensionVersion() ?? "") + (text.Length != 0 ? " - " + text : " - running");
        icon.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;
    }

    private static int RunHost()
    {
        stdout = Console.OpenStandardOutput();
        Application.EnableVisualStyles();
        var menu = new ContextMenuStrip();
        var title = menu.Items.Add("Hybrid Blocker " + (ExtensionVersion() ?? ""));
        title.Enabled = false;
        menu.Items.Add("Open settings", null, (s, e) => Send(Obj("event", "openSettings")));
        menu.Items.Add("Check for updates", null, (s, e) => Send(Obj("event", "checkUpdate")));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Hide this icon until Chrome restarts", null, (s, e) => { icon.Visible = false; });
        icon = new NotifyIcon { ContextMenuStrip = menu, Visible = false };
        SetTray("running", "");
        icon.DoubleClick += (s, e) => Send(Obj("event", "openSettings"));
        using (var pump = new Control())
        {
            pump.CreateControl();
            ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
            icon.Visible = true;
            Log("host started, companion " + BuildInfo.CompanionVersion + ", extension " + ExtensionVersion());
            var reader = new Thread(ReadLoop) { IsBackground = true };
            reader.Start();
            Application.Run();
        }
        icon.Visible = false;
        icon.Dispose();
        Log("host stopped");
        return 0;
    }

    // -------------------------------------------------------------- updates

    private static string FeedUrl()
    {
        // Test hook: a loopback feed named in a file inside our own folder.
        // Whoever can write there could replace this program anyway.
        string f = Path.Combine(dataDir, "dev-update-feed.url");
        if (File.Exists(f))
        {
            string u = File.ReadAllText(f).Trim();
            if (IsLoopbackUrl(u)) { return u; }
        }
        return "https://api.github.com/repos/" + BuildInfo.Repo + "/releases?per_page=100";
    }

    private static bool IsLoopbackUrl(string url)
    {
        Uri u;
        return Uri.TryCreate(url, UriKind.Absolute, out u) && u.Scheme == "http" && u.Host == "127.0.0.1" && u.UserInfo.Length == 0;
    }

    internal static bool AllowedDownload(string url)
    {
        Uri u;
        if (string.IsNullOrEmpty(url) || Uri.TryCreate(url, UriKind.Absolute, out u) == false) { return false; }
        // Compared after the path has been normalised ("/../" resolved) and without credentials.
        if (u.Scheme == "https" && u.Host == "github.com" && u.UserInfo.Length == 0 &&
            u.AbsolutePath.StartsWith("/" + BuildInfo.Repo + "/releases/download/", StringComparison.Ordinal)) { return true; }
        return IsLoopbackUrl(FeedUrl()) && IsLoopbackUrl(url);
    }

    private static HttpWebRequest Request(string url)
    {
        var req = (HttpWebRequest)WebRequest.Create(url);
        req.UserAgent = "ubo-hybrid-companion";
        req.Accept = "application/vnd.github+json, application/json, application/octet-stream";
        req.Timeout = 30000;
        req.ReadWriteTimeout = 60000;
        req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
        return req;
    }

    private static string GetText(string url)
    {
        using (var res = (HttpWebResponse)Request(url).GetResponse())
        using (var s = res.GetResponseStream())
        using (var ms = new MemoryStream())
        {
            var buf = new byte[65536];
            int r;
            while ((r = s.Read(buf, 0, buf.Length)) > 0)
            {
                ms.Write(buf, 0, r);
                if (ms.Length > 16 * 1024 * 1024) { throw new IOException("response too large"); }
            }
            return Encoding.UTF8.GetString(ms.ToArray());
        }
    }

    private static void Download(string url, string file)
    {
        DateTime deadline = DateTime.UtcNow.AddMinutes(4);
        using (var res = (HttpWebResponse)Request(url).GetResponse())
        using (var s = res.GetResponseStream())
        using (var o = File.Create(file))
        {
            var buf = new byte[65536];
            long total = 0;
            int r;
            while ((r = s.Read(buf, 0, buf.Length)) > 0)
            {
                total += r;
                if (total > MaxDownload) { throw new IOException("download too large"); }
                if (DateTime.UtcNow > deadline) { throw new IOException("download took too long"); }
                o.Write(buf, 0, r);
            }
        }
    }

    private static void TryDeleteDirectory(string dir)
    {
        try { if (Directory.Exists(dir)) { Directory.Delete(dir, true); } }
        catch (Exception e) { Log("could not remove " + Path.GetFileName(dir) + ": " + e.Message); }
    }

    // The feed is either the list of releases from the GitHub API or, for the
    // loopback test feed, update.json itself. From the list: among the
    // releases tagged "hybrid-<version>" that carry an update.json, the one
    // with the highest version (the list also holds other kinds of release).
    private static Dictionary<string, object> LoadFeed()
    {
        if (cachedFeed != null && (DateTime.UtcNow - cachedFeedAt).TotalMinutes < 10) { return cachedFeed; }
        string url = FeedUrl();
        string text = GetText(url);
        Dictionary<string, object> update = null;
        if (text.TrimStart().StartsWith("["))
        {
            string bestTag = null, bestUrl = null, bestPage = null;
            foreach (object o in (IEnumerable)Json().DeserializeObject(text))
            {
                var rel = o as Dictionary<string, object>;
                if (rel == null) { continue; }
                string tag = Str(rel, "tag_name") ?? "";
                object draft;
                rel.TryGetValue("draft", out draft);
                if (tag.StartsWith("hybrid-", StringComparison.Ordinal) == false || (draft is bool && (bool)draft)) { continue; }
                object assets;
                if (rel.TryGetValue("assets", out assets) == false || (assets is IEnumerable) == false || assets is string) { continue; }
                foreach (object a in (IEnumerable)assets)
                {
                    var asset = a as Dictionary<string, object>;
                    if (asset == null || Str(asset, "name") != "update.json") { continue; }
                    string assetUrl = Str(asset, "browser_download_url");
                    if (AllowedDownload(assetUrl) == false) { continue; }
                    if (bestTag == null || CompareVersions(tag.Substring(7), bestTag.Substring(7)) > 0)
                    {
                        bestTag = tag; bestUrl = assetUrl; bestPage = Str(rel, "html_url");
                    }
                }
            }
            if (bestUrl != null)
            {
                update = Json().Deserialize<Dictionary<string, object>>(GetText(bestUrl));
                update["releaseTag"] = bestTag;
                update["releasePage"] = bestPage;
            }
        }
        else
        {
            update = Json().Deserialize<Dictionary<string, object>>(text);
        }
        if (update == null) { throw new InvalidDataException("no release with an update.json was found"); }
        cachedFeed = update;
        cachedFeedAt = DateTime.UtcNow;
        return update;
    }

    private static Dictionary<string, object> CheckUpdate()
    {
        cachedFeed = null;
        var feed = LoadFeed();
        string current = ExtensionVersion();
        string latest = Str(feed, "version");
        object min;
        feed.TryGetValue("minCompanionProtocol", out min);
        int minProtocol = min == null ? 1 : Convert.ToInt32(min);
        Log("update check: current " + current + ", latest " + latest);
        return Obj("ok", true, "current", current, "latest", latest,
            "available", CompareVersions(latest, current) > 0,
            "companionTooOld", minProtocol > Protocol,
            "listsDate", Str(feed, "listsDate"), "releasePage", Str(feed, "releasePage"),
            "checkedAt", DateTime.UtcNow.ToString("s") + "Z");
    }

    private static string InProgressMarker() { return Path.Combine(dataDir, "update-in-progress"); }

    private static Dictionary<string, object> ApplyUpdate()
    {
        var feed = LoadFeed();
        object ext;
        if (feed.TryGetValue("extension", out ext) == false || (ext is Dictionary<string, object>) == false) { throw new InvalidDataException("update.json has no extension entry"); }
        var e = (Dictionary<string, object>)ext;
        string version = Str(feed, "version"), url = Str(e, "url"), sha = (Str(e, "sha256") ?? "").ToLowerInvariant();
        object min;
        feed.TryGetValue("minCompanionProtocol", out min);
        if (min != null && Convert.ToInt32(min) > Protocol) { return Obj("ok", false, "error", "this update needs a newer companion; install the full package"); }
        // An earlier attempt that did not finish left the folder in an unknown
        // state: apply again even if the manifest already carries the new version.
        bool unfinished = File.Exists(InProgressMarker());
        if (unfinished == false && CompareVersions(version, ExtensionVersion()) <= 0) { return Obj("ok", true, "applied", false, "version", ExtensionVersion(), "reason", "already up to date"); }
        if (AllowedDownload(url) == false) { throw new InvalidDataException("update location is not allowed"); }
        if (sha.Length != 64) { throw new InvalidDataException("update.json has no SHA-256"); }
        string staging = Path.Combine(dataDir, "staging");
        TryDeleteDirectory(staging);
        Directory.CreateDirectory(staging);
        try
        {
            string zip = Path.Combine(staging, "extension.zip");
            Download(url, zip);
            string actual = Sha256File(zip);
            if (actual != sha) { throw new InvalidDataException("SHA-256 mismatch; nothing was changed"); }
            string previous = ExtensionVersion();
            // The backup is of a folder known to be whole; never taken from one an
            // unfinished attempt may have left mixed.
            string backup = unfinished ? null : Backup(previous);
            File.WriteAllText(InProgressMarker(), version);
            try
            {
                ApplyZip(zip, staging);
            }
            catch (Exception applyError)
            {
                Log("update failed while copying: " + applyError.Message);
                if (backup != null)
                {
                    try
                    {
                        string restore = Path.Combine(staging, "restore");
                        Directory.CreateDirectory(restore);
                        ApplyZip(backup, restore);
                        File.Delete(InProgressMarker());
                        Log("previous version restored after the failed update");
                    }
                    catch (Exception restoreError) { Log("restoring the previous version failed too: " + restoreError.Message); }
                }
                throw;
            }
            File.Delete(InProgressMarker());
            Log("update applied: " + previous + " -> " + version);
            return Obj("ok", true, "applied", true, "from", previous, "version", ExtensionVersion(), "sha256", actual);
        }
        finally
        {
            TryDeleteDirectory(staging);
        }
    }

    // Zip the installed extension as data\backup\extension-<version>.zip and
    // return its path. An existing backup of that version is kept as it is.
    private static string Backup(string version)
    {
        string dir = Path.Combine(dataDir, "backup");
        Directory.CreateDirectory(dir);
        string file = Path.Combine(dir, "extension-" + (version ?? "unknown") + ".zip");
        if (File.Exists(file) == false)
        {
            string tmp = file + ".tmp";
            if (File.Exists(tmp)) { File.Delete(tmp); }
            ZipFile.CreateFromDirectory(extDir, tmp, CompressionLevel.Fastest, false);
            File.Move(tmp, file);
        }
        File.SetLastWriteTimeUtc(file, DateTime.UtcNow);
        var old = new List<FileInfo>(new DirectoryInfo(dir).GetFiles("extension-*.zip"));
        old.Sort((a, b) => b.LastWriteTimeUtc.CompareTo(a.LastWriteTimeUtc));
        for (int i = 2; i < old.Count; i++) { old[i].Delete(); }
        return file;
    }

    private static Dictionary<string, object> Rollback()
    {
        string dir = Path.Combine(dataDir, "backup");
        if (Directory.Exists(dir) == false) { return Obj("ok", false, "error", "no backup"); }
        var files = new List<FileInfo>(new DirectoryInfo(dir).GetFiles("extension-*.zip"));
        if (files.Count == 0) { return Obj("ok", false, "error", "no backup"); }
        files.Sort((a, b) => b.LastWriteTimeUtc.CompareTo(a.LastWriteTimeUtc));
        string previous = ExtensionVersion();
        string staging = Path.Combine(dataDir, "staging");
        TryDeleteDirectory(staging);
        Directory.CreateDirectory(staging);
        try
        {
            ApplyZip(files[0].FullName, staging);
        }
        finally
        {
            TryDeleteDirectory(staging);
        }
        if (File.Exists(InProgressMarker())) { File.Delete(InProgressMarker()); }
        files[0].Delete();
        Log("rolled back: " + previous + " -> " + ExtensionVersion());
        return Obj("ok", true, "applied", true, "from", previous, "version", ExtensionVersion());
    }

    // Unpack a package next to the extension, check it is the same extension,
    // then copy it over the installed files. manifest.json goes last among the
    // copies, so an interrupted copy still reports the old version. Files the
    // package no longer has are removed afterwards; failing to remove one is
    // logged, not fatal (a leftover file is not referenced by anything).
    internal static void ApplyZip(string zip, string staging)
    {
        string unpacked = Path.Combine(staging, "ext");
        Directory.CreateDirectory(unpacked);
        string baseDir = Path.GetFullPath(unpacked) + Path.DirectorySeparatorChar;
        var wanted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (ZipArchive archive = ZipFile.OpenRead(zip))
        {
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string target = Path.GetFullPath(Path.Combine(unpacked, entry.FullName));
                if (target.StartsWith(baseDir, StringComparison.OrdinalIgnoreCase) == false) { throw new InvalidDataException("package contains a path outside its folder"); }
                if (entry.FullName.EndsWith("/") || entry.FullName.EndsWith("\\")) { Directory.CreateDirectory(target); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                entry.ExtractToFile(target, true);
                wanted.Add(target.Substring(baseDir.Length));
            }
        }
        string manifestFile = Path.Combine(unpacked, "manifest.json");
        if (File.Exists(manifestFile) == false) { throw new InvalidDataException("package has no manifest.json"); }
        var incoming = ReadJsonFile(manifestFile);
        string installedManifest = Path.Combine(extDir, "manifest.json");
        if (File.Exists(installedManifest))
        {
            string key = Str(ReadJsonFile(installedManifest), "key");
            if (key != null && key != Str(incoming, "key")) { throw new InvalidDataException("package is a different extension"); }
        }
        foreach (string rel in wanted)
        {
            if (string.Equals(rel, "manifest.json", StringComparison.OrdinalIgnoreCase)) { continue; }
            CopyWithRetry(Path.Combine(unpacked, rel), Path.Combine(extDir, rel));
        }
        CopyWithRetry(manifestFile, installedManifest);
        string extBase = Path.GetFullPath(extDir) + Path.DirectorySeparatorChar;
        int leftovers = 0;
        foreach (string file in Directory.GetFiles(extDir, "*", SearchOption.AllDirectories))
        {
            if (wanted.Contains(Path.GetFullPath(file).Substring(extBase.Length))) { continue; }
            if (DeleteWithRetry(file) == false) { leftovers++; }
        }
        if (leftovers != 0) { Log(leftovers + " file(s) of the previous version could not be removed"); }
    }

    private static void CopyWithRetry(string from, string to)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(to));
        for (int attempt = 0; ; attempt++)
        {
            try { File.Copy(from, to, true); return; }
            catch (IOException) { if (attempt >= 10) { throw; } }
            catch (UnauthorizedAccessException) { if (attempt >= 10) { throw; } }
            Thread.Sleep(200);
        }
    }

    private static bool DeleteWithRetry(string file)
    {
        for (int attempt = 0; attempt < 5; attempt++)
        {
            try { File.Delete(file); return true; }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Thread.Sleep(200);
        }
        return false;
    }

    // ------------------------------------------------------------ comparison

    private static string AppPath(string exe, params string[] fallbacks)
    {
        foreach (RegistryKey hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
        {
            try
            {
                using (RegistryKey k = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe))
                {
                    string v = k == null ? null : k.GetValue(null) as string;
                    if (v != null) { v = v.Trim('"'); if (File.Exists(v)) { return v; } }
                }
            }
            catch (Exception) { /* read-only lookup; fall through */ }
        }
        foreach (string f in fallbacks)
        {
            string p = Environment.ExpandEnvironmentVariables(f);
            if (File.Exists(p)) { return p; }
        }
        return null;
    }

    private static string Quote(string s) { return "\"" + s.Replace("\"", "") + "\""; }

    internal static Dictionary<string, object> Compare(string target, string url, bool dryRun)
    {
        string page = null;
        Uri uri;
        if (string.IsNullOrEmpty(url) == false && Uri.TryCreate(url, UriKind.Absolute, out uri) && (uri.Scheme == "http" || uri.Scheme == "https")) { page = uri.AbsoluteUri; }
        string exe, profile, store, args;
        if (target == "ubol")
        {
            exe = AppPath("chrome.exe", @"%ProgramFiles%\Google\Chrome\Application\chrome.exe", @"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe", @"%LocalAppData%\Google\Chrome\Application\chrome.exe");
            profile = Path.Combine(dataDir, "compare", "chrome-ubol");
            store = UbolStore;
            args = "--user-data-dir=" + Quote(profile) + " --no-first-run --no-default-browser-check";
        }
        else if (target == "ubo-firefox")
        {
            exe = AppPath("firefox.exe", @"%ProgramFiles%\Mozilla Firefox\firefox.exe", @"%ProgramFiles(x86)%\Mozilla Firefox\firefox.exe", @"%LocalAppData%\Mozilla Firefox\firefox.exe");
            profile = Path.Combine(dataDir, "compare", "firefox-ubo");
            store = UboStore;
            args = "-no-remote -profile " + Quote(profile);
        }
        else
        {
            return Obj("ok", false, "error", "unknown comparison target");
        }
        if (exe == null) { return Obj("ok", false, "error", target == "ubol" ? "Google Chrome was not found" : "Firefox was not found", "target", target); }
        string marker = Path.Combine(profile, ".ubo-hybrid-compare");
        bool firstRun = File.Exists(marker) == false;
        if (firstRun) { args += " " + Quote(store); }
        if (page != null) { args += " " + Quote(page); }
        if (dryRun) { return Obj("ok", true, "dryRun", true, "target", target, "exe", exe, "profile", profile, "firstRun", firstRun, "args", args); }
        Directory.CreateDirectory(profile);
        if (firstRun)
        {
            if (target == "ubo-firefox")
            {
                File.WriteAllText(Path.Combine(profile, "user.js"),
                    "user_pref(\"browser.shell.checkDefaultBrowser\", false);\n" +
                    "user_pref(\"browser.aboutwelcome.enabled\", false);\n" +
                    "user_pref(\"datareporting.policy.dataSubmissionPolicyBypassNotification\", true);\n" +
                    "user_pref(\"browser.startup.homepage_override.mstone\", \"ignore\");\n");
            }
        }
        // Through the shell, so that the browser does not inherit this process's
        // handles (its standard input and output are the pipes to Chrome).
        var psi = new ProcessStartInfo(exe, args) { UseShellExecute = true };
        using (Process p = Process.Start(psi))
        {
            // Only now: if the browser could not be started, the store page is offered again next time.
            if (firstRun) { File.WriteAllText(marker, "Throwaway browser profile used by Hybrid Blocker for side-by-side comparison. Safe to delete.\r\n"); }
            Log("comparison browser started: " + target + (firstRun ? " (first run)" : ""));
            return Obj("ok", true, "target", target, "exe", exe, "profile", profile, "firstRun", firstRun, "pid", p == null ? 0 : p.Id);
        }
    }

    // -------------------------------------------------------------- selftest

    private static int SelfTest()
    {
        var results = new List<string>();
        Action<string, bool> check = (name, ok) => results.Add((ok ? "pass " : "FAIL ") + name);
        check("version-compare", CompareVersions("0.5.10", "0.5.9") > 0 && CompareVersions("1.0", "1.0.0") == 0 && CompareVersions("0.4.0", "0.5.0") < 0);
        var parsed = Json().Deserialize<Dictionary<string, object>>("{\"a\":1,\"b\":{\"c\":\"d\"},\"e\":[1,2]}");
        check("json", Str(parsed, "a") == "1" && parsed["b"] is Dictionary<string, object> && parsed["e"] is IEnumerable);
        string tmp = Path.Combine(dataDir, "selftest");
        if (Directory.Exists(tmp)) { Directory.Delete(tmp, true); }
        Directory.CreateDirectory(tmp);
        try
        {
            string evil = Path.Combine(tmp, "evil.zip");
            using (var z = ZipFile.Open(evil, ZipArchiveMode.Create))
            {
                using (var w = new StreamWriter(z.CreateEntry("manifest.json").Open())) { w.Write("{}"); }
                using (var w = new StreamWriter(z.CreateEntry("../../escaped.txt").Open())) { w.Write("x"); }
            }
            string refusal = "";
            try { ApplyZip(evil, Path.Combine(tmp, "stage")); } catch (InvalidDataException e) { refusal = e.Message; }
            // tmp\stage\ext\..\..\escaped.txt is tmp\escaped.txt
            check("zip-path-traversal-refused", refusal.Contains("outside") && File.Exists(Path.Combine(tmp, "escaped.txt")) == false);
            string f = Path.Combine(tmp, "abc.txt");
            File.WriteAllText(f, "abc");
            check("sha256", Sha256File(f) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        }
        finally { Directory.Delete(tmp, true); }
        check("download-allowlist", AllowedDownload("https://github.com/" + BuildInfo.Repo + "/releases/download/x/y.zip") && AllowedDownload("https://example.com/y.zip") == false && AllowedDownload("https://github.com/other/repo/releases/download/x/y.zip") == false
            && AllowedDownload("https://github.com/" + BuildInfo.Repo + "/releases/download/../../../other/repo/y.zip") == false
            && AllowedDownload("https://github.com@evil.example/" + BuildInfo.Repo + "/releases/download/x/y.zip") == false
            && AllowedDownload("http://github.com/" + BuildInfo.Repo + "/releases/download/x/y.zip") == false);
        check("loopback-feed-check", IsLoopbackUrl("http://127.0.0.1:8080/update.json") && IsLoopbackUrl("http://127.0.0.1:1@evil.example/") == false && IsLoopbackUrl("https://127.0.0.1/") == false);
        var bad = Compare("ubol", "file:///C:/Windows/win.ini", true);
        check("compare-rejects-non-web-urls", Str(bad, "args") == null || Str(bad, "args").Contains("win.ini") == false);
        check("compare-unknown-target", Str(Compare("other", null, true), "error") != null);
        int failed = 0;
        foreach (string r in results) { Console.Out.WriteLine(r); if (r.StartsWith("FAIL")) { failed++; } }
        Console.Out.WriteLine("selftest " + (failed == 0 ? "ok" : "failed") + " companion=" + BuildInfo.CompanionVersion);
        Console.Out.Flush();
        return failed == 0 ? 0 : 1;
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string exeDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
        root = Directory.GetParent(exeDir).FullName;
        extDir = Path.Combine(root, "extension");
        dataDir = Path.Combine(root, "data");
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        try
        {
            if (args.Length >= 1 && args[0] == "--version") { Console.Out.WriteLine(BuildInfo.CompanionVersion); Console.Out.Flush(); return 0; }
            if (args.Length >= 1 && args[0] == "--selftest") { return SelfTest(); }
            if (args.Length >= 2 && args[0] == "--compare")
            {
                bool dry = Array.IndexOf(args, "--dry-run") >= 0;
                string url = args.Length >= 3 && args[2] != "--dry-run" ? args[2] : null;
                var res = Compare(args[1], url, dry);
                Console.Out.WriteLine(Json().Serialize(res));
                Console.Out.Flush();
                // Started from a .cmd file there is no console to read the reply from.
                if (res.ContainsKey("error") && dry == false) { MessageBox.Show(Str(res, "error"), "Hybrid Blocker", MessageBoxButtons.OK, MessageBoxIcon.Information); }
                return res.ContainsKey("error") ? 1 : 0;
            }
            if (args.Length >= 1 && args[0] == "--check-update") { Console.Out.WriteLine(Json().Serialize(CheckUpdate())); Console.Out.Flush(); return 0; }
            // Chrome passes the calling extension's origin as the first argument.
            string expected = "chrome-extension://" + BuildInfo.ExtensionId + "/";
            if (args.Length >= 1 && args[0] == expected) { return RunHost(); }
            Log("refused to start: unexpected arguments");
            return 2;
        }
        catch (Exception e)
        {
            Log("fatal: " + e);
            return 3;
        }
    }
}
