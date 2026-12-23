// uBO Hybrid — system tray indicator (prototype).
// Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.
//
// Shows one notification-area icon so the user can see that the background
// program is running. It has no filtering logic and opens no files or sockets:
// it is started by the host process, reads one-line commands on stdin and
// reports menu clicks on stdout.
//
//   stdin :  state running|degraded|error      tip <text>      quit
//   stdout:  ready      open-dashboard      exit
//
// Targets .NET Framework 4.8, which ships with Windows 10 and 11, so the
// program needs no runtime to be installed or bundled.
//   csc /target:winexe /r:System.Windows.Forms.dll /r:System.Drawing.dll TrayIcon.cs
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Threading;
using System.Windows.Forms;

internal static class TrayIcon
{
    private static NotifyIcon icon;
    private static SynchronizationContext ui;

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

    private static void SetState(string state)
    {
        Color c = state == "error" ? Color.FromArgb(185, 28, 28)
                : state == "degraded" ? Color.FromArgb(180, 83, 9)
                : Color.FromArgb(15, 118, 110);
        icon.Icon = Draw(c);
        icon.Text = "Hybrid Blocker — " + state;
    }

    private static void Emit(string line)
    {
        try { Console.Out.WriteLine(line); Console.Out.Flush(); } catch (IOException) { }
    }

    private static void ReadCommands()
    {
        string line;
        try
        {
            while ((line = Console.In.ReadLine()) != null)
            {
                string l = line.Trim();
                if (l == "quit") { break; }
                if (l.StartsWith("state ")) { string s = l.Substring(6); ui.Post(_ => SetState(s), null); }
                else if (l.StartsWith("tip ")) { string t = l.Substring(4); ui.Post(_ => icon.Text = t.Length > 60 ? t.Substring(0, 60) : t, null); }
            }
        }
        catch (IOException) { }
        // Parent closed the pipe or asked us to quit: never outlive the host.
        ui.Post(_ => Application.Exit(), null);
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool selfTest = Array.IndexOf(args, "--selftest") >= 0;
        Application.EnableVisualStyles();
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open dashboard", null, (s, e) => Emit("open-dashboard"));
        menu.Items.Add("Exit", null, (s, e) => { Emit("exit"); Application.Exit(); });
        icon = new NotifyIcon { ContextMenuStrip = menu, Visible = false };
        SetState("running");
        icon.DoubleClick += (s, e) => Emit("open-dashboard");

        using (var pump = new Control())
        {
            pump.CreateControl();
            ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
            icon.Visible = true;
            Emit("ready");
            if (selfTest)
            {
                var t = new System.Windows.Forms.Timer { Interval = 1500 };
                t.Tick += (s, e) => { t.Stop(); Emit("selftest-ok"); Application.Exit(); };
                t.Start();
            }
            else
            {
                var reader = new Thread(ReadCommands) { IsBackground = true };
                reader.Start();
            }
            Application.Run();
        }
        icon.Visible = false;
        icon.Dispose();
        return 0;
    }
}
