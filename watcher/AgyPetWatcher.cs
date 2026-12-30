using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

internal static class AgyPetWatcher
{
    private const int GWL_EXSTYLE = -20;
    private const long WS_EX_TOOLWINDOW = 0x00000080L;
    private const long WS_EX_APPWINDOW = 0x00040000L;
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOZORDER = 0x0004;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_FRAMECHANGED = 0x0020;

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")]
    private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "GetWindowLong")]
    private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr")]
    private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll", EntryPoint = "SetWindowLong")]
    private static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    private static long GetExStyle(IntPtr hWnd)
    {
        return IntPtr.Size == 8 ? GetWindowLongPtr64(hWnd, GWL_EXSTYLE).ToInt64() : GetWindowLong32(hWnd, GWL_EXSTYLE);
    }

    private static void SetExStyle(IntPtr hWnd, long value)
    {
        if (IntPtr.Size == 8)
            SetWindowLongPtr64(hWnd, GWL_EXSTYLE, new IntPtr(value));
        else
            SetWindowLong32(hWnd, GWL_EXSTYLE, unchecked((int)value));
    }

    private static void HideWindowFromTaskbar(long rawHandle)
    {
        if (rawHandle == 0) return;
        IntPtr hWnd = new IntPtr(rawHandle);
        long ex = GetExStyle(hWnd);
        long next = (ex | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
        if (next != ex)
        {
            SetExStyle(hWnd, next);
            SetWindowPos(hWnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        }
    }

    private const string MutexName = "AgyPetWatcher_SingleInstance_v1";
    private const string StopEventName = "AgyPetWatcher_StopEvent_v1";
    private const int PollIntervalMs = 1500;
    private const double QuitGraceSeconds = 5.0;

    private static readonly string[] AntigravityProcessNames = new[]
    {
        "Antigravity",
        "Antigravity IDE",
        "Antigravity-IDE"
    };

    [STAThread]
    private static int Main(string[] args)
    {
        string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
        bool stopRequested = false;
        long hideHwnd = 0;

        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i] ?? "";
            if (string.Equals(a, "--stop", StringComparison.OrdinalIgnoreCase))
            {
                stopRequested = true;
            }
            else if (string.Equals(a, "--hide-taskbar", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
            {
                long.TryParse(args[i + 1], out hideHwnd);
                i++;
            }
            else if (Directory.Exists(a))
            {
                appDir = a.TrimEnd('\\', '/');
            }
        }

        if (hideHwnd != 0)
        {
            HideWindowFromTaskbar(hideHwnd);
            return 0;
        }

        if (stopRequested)
        {
            try
            {
                using (EventWaitHandle ev = EventWaitHandle.OpenExisting(StopEventName))
                {
                    ev.Set();
                }
            }
            catch
            {
                // Not running
            }
            return 0;
        }

        bool createdNew;
        using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
        {
            if (!createdNew)
            {
                return 0;
            }

            using (EventWaitHandle stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName))
            {
                RunLoop(appDir, stopEvent);
            }
        }
        return 0;
    }

    private static string GetDataDir()
    {
        string env = Environment.GetEnvironmentVariable("AGY_PET_DATA_DIR");
        if (!string.IsNullOrEmpty(env)) return env;
        env = Environment.GetEnvironmentVariable("AGPET_LITE_DATA_DIR");
        if (!string.IsNullOrEmpty(env)) return env;
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return Path.Combine(localAppData, "agy-pet");
    }

    private static string ResolveElectronExe(string appDir)
    {
        string direct = Path.Combine(appDir, "node_modules", "electron", "dist", "electron.exe");
        if (File.Exists(direct)) return direct;
        string nested = Path.Combine(appDir, "app", "node_modules", "electron", "dist", "electron.exe");
        if (File.Exists(nested)) return nested;
        return null;
    }

    private static string ResolveWorkingDir(string appDir)
    {
        string nestedPkg = Path.Combine(appDir, "app", "package.json");
        if (!File.Exists(Path.Combine(appDir, "package.json")) && File.Exists(nestedPkg))
        {
            return Path.Combine(appDir, "app");
        }
        return appDir;
    }

    private static bool IsFollowEnabled()
    {
        try
        {
            string settingsPath = Path.Combine(GetDataDir(), "settings.json");
            if (!File.Exists(settingsPath)) return true;
            string text = File.ReadAllText(settingsPath, Encoding.UTF8);
            Match m = Regex.Match(text, "\"followAntigravity\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
            if (m.Success)
            {
                return string.Equals(m.Groups[1].Value, "true", StringComparison.OrdinalIgnoreCase);
            }
        }
        catch
        {
            // default true
        }
        return true;
    }

    private static bool IsAntigravityRunning()
    {
        foreach (string name in AntigravityProcessNames)
        {
            try
            {
                Process[] procs = Process.GetProcessesByName(name);
                bool found = procs.Length > 0;
                foreach (Process p in procs) p.Dispose();
                if (found) return true;
            }
            catch
            {
                // ignore
            }
        }
        return false;
    }

    private sealed class BridgeInfo
    {
        public int Port;
        public string Token;
        public int Pid;
    }

    private static BridgeInfo ReadLiveBridge()
    {
        try
        {
            string bridgePath = Path.Combine(GetDataDir(), "bridge.json");
            if (!File.Exists(bridgePath)) return null;
            string text = File.ReadAllText(bridgePath, Encoding.UTF8);
            Match mPort = Regex.Match(text, "\"port\"\\s*:\\s*(\\d+)");
            Match mToken = Regex.Match(text, "\"token\"\\s*:\\s*\"([^\"]+)\"");
            Match mPid = Regex.Match(text, "\"pid\"\\s*:\\s*(\\d+)");
            if (!mPort.Success || !mToken.Success || !mPid.Success) return null;

            int pid = int.Parse(mPid.Groups[1].Value);
            try
            {
                using (Process p = Process.GetProcessById(pid))
                {
                    if (p.HasExited) return null;
                }
            }
            catch
            {
                return null;
            }

            return new BridgeInfo
            {
                Port = int.Parse(mPort.Groups[1].Value),
                Token = mToken.Groups[1].Value,
                Pid = pid
            };
        }
        catch
        {
            return null;
        }
    }

    private static bool TryLaunchPet(string appDir)
    {
        try
        {
            string electronExe = ResolveElectronExe(appDir);
            if (string.IsNullOrEmpty(electronExe)) return false;

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = electronExe,
                Arguments = ". --antigravity-auto-launch",
                WorkingDirectory = ResolveWorkingDir(appDir),
                UseShellExecute = false,
                CreateNoWindow = true
            };
            using (Process p = Process.Start(psi))
            {
                return p != null;
            }
        }
        catch
        {
            return false;
        }
    }

    private static bool TryRequestQuit(BridgeInfo bridge, string appDir)
    {
        if (bridge != null)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(
                    string.Format("http://127.0.0.1:{0}/v1/follow/quit", bridge.Port)
                );
                req.Method = "POST";
                req.Timeout = 2000;
                req.ContentLength = 0;
                req.Headers["X-Agpet-Token"] = bridge.Token;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return (int)resp.StatusCode >= 200 && (int)resp.StatusCode < 300;
                }
            }
            catch
            {
                // fallback below
            }
        }

        try
        {
            string electronExe = ResolveElectronExe(appDir);
            if (string.IsNullOrEmpty(electronExe)) return false;
            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = electronExe,
                Arguments = ". --antigravity-auto-quit",
                WorkingDirectory = ResolveWorkingDir(appDir),
                UseShellExecute = false,
                CreateNoWindow = true
            };
            using (Process p = Process.Start(psi))
            {
                return p != null;
            }
        }
        catch
        {
            return false;
        }
    }

    private static void RunLoop(string appDir, EventWaitHandle stopEvent)
    {
        bool launchedInSession = false;
        DateTime absentSinceUtc = DateTime.MinValue;
        DateTime lastLaunchAttemptUtc = DateTime.MinValue;
        DateTime lastQuitAttemptUtc = DateTime.MinValue;

        while (!stopEvent.WaitOne(0))
        {
            bool followEnabled = IsFollowEnabled();
            bool agRunning = IsAntigravityRunning();
            BridgeInfo bridge = ReadLiveBridge();
            bool petRunning = bridge != null;

            if (agRunning)
            {
                absentSinceUtc = DateTime.MinValue;
                if (petRunning)
                {
                    launchedInSession = true;
                }
                else if (followEnabled && !launchedInSession && (DateTime.UtcNow - lastLaunchAttemptUtc).TotalSeconds >= 8.0)
                {
                    lastLaunchAttemptUtc = DateTime.UtcNow;
                    if (TryLaunchPet(appDir))
                    {
                        launchedInSession = true;
                    }
                }
            }
            else
            {
                if (absentSinceUtc == DateTime.MinValue)
                {
                    absentSinceUtc = DateTime.UtcNow;
                }
                else if ((DateTime.UtcNow - absentSinceUtc).TotalSeconds >= QuitGraceSeconds)
                {
                    launchedInSession = false;
                    if (followEnabled && petRunning && (DateTime.UtcNow - lastQuitAttemptUtc).TotalSeconds >= 5.0)
                    {
                        lastQuitAttemptUtc = DateTime.UtcNow;
                        TryRequestQuit(bridge, appDir);
                    }
                }
            }

            if (stopEvent.WaitOne(PollIntervalMs))
            {
                break;
            }
        }
    }
}
