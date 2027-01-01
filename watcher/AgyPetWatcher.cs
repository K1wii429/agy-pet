using System;
using System.Collections.Generic;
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
    private const int SW_RESTORE = 9;
    private const uint GW_OWNER = 4;
    private const uint INPUT_KEYBOARD = 1;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const uint KEYEVENTF_UNICODE = 0x0004;
    private const ushort VK_RETURN = 0x0D;
    private const ushort VK_SHIFT = 0x10;
    private const ushort VK_CONTROL = 0x11;
    private const ushort VK_MENU = 0x12;
    private const ushort VK_K = 0x4B;

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint type;
        public InputUnion u;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HARDWAREINPUT
    {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    private delegate bool EnumWindowsProc(IntPtr handle, IntPtr state);

    private sealed class WindowEntry
    {
        public IntPtr Handle;
        public string Title;
    }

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

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr state);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr handle);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr handle);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr handle, uint command);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr handle, StringBuilder title, int length);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint from, uint to, bool attach);

    [DllImport("user32.dll")]
    private static extern bool ShowWindowAsync(IntPtr handle, int command);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr handle);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr handle);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    private static string DecodeBase64Utf8(string raw)
    {
        if (string.IsNullOrEmpty(raw)) return "";
        try
        {
            return Encoding.UTF8.GetString(Convert.FromBase64String(raw));
        }
        catch
        {
            return "";
        }
    }

    private static string TrimTaskTitle(string title)
    {
        if (string.IsNullOrEmpty(title)) return "";
        return Regex.Replace(title, @"\s+[-\u2013\u2014|]\s+(Google )?Antigravity( IDE)?$", "", RegexOptions.IgnoreCase).Trim();
    }

    private static List<WindowEntry> ListAntigravityWindows()
    {
        HashSet<uint> owners = new HashSet<uint>();
        foreach (string name in AntigravityProcessNames)
        {
            try
            {
                Process[] procs = Process.GetProcessesByName(name);
                foreach (Process p in procs)
                {
                    try { owners.Add((uint)p.Id); } catch { }
                    p.Dispose();
                }
            }
            catch
            {
                // ignore
            }
        }

        List<WindowEntry> windows = new List<WindowEntry>();
        if (owners.Count == 0) return windows;

        EnumWindows((handle, state) =>
        {
            uint pid;
            GetWindowThreadProcessId(handle, out pid);
            if (!owners.Contains(pid) || GetWindow(handle, GW_OWNER) != IntPtr.Zero ||
                (!IsWindowVisible(handle) && !IsIconic(handle)))
            {
                return true;
            }
            StringBuilder title = new StringBuilder(1024);
            if (GetWindowText(handle, title, title.Capacity) > 0)
            {
                windows.Add(new WindowEntry { Handle = handle, Title = title.ToString() });
            }
            return true;
        }, IntPtr.Zero);

        return windows;
    }

    private static bool WaitForForeground(IntPtr handle, int attempts, int intervalMs)
    {
        for (int attempt = 0; attempt < attempts; attempt++)
        {
            if (GetForegroundWindow() == handle && !IsIconic(handle)) return true;
            if (attempt + 1 < attempts) Thread.Sleep(intervalMs);
        }
        return false;
    }

    private static bool ActivateWindow(IntPtr handle)
    {
        if (IsIconic(handle)) ShowWindowAsync(handle, SW_RESTORE);
        SetForegroundWindow(handle);
        if (WaitForForeground(handle, 2, 15)) return true;

        uint pid;
        uint currentThread = GetCurrentThreadId();
        IntPtr fg = GetForegroundWindow();
        uint foregroundThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out pid) : 0;
        uint targetThread = GetWindowThreadProcessId(handle, out pid);
        bool foregroundAttached = foregroundThread != 0 && foregroundThread != currentThread &&
            AttachThreadInput(currentThread, foregroundThread, true);
        bool targetAttached = targetThread != 0 && targetThread != currentThread &&
            targetThread != foregroundThread && AttachThreadInput(currentThread, targetThread, true);
        try
        {
            if (IsIconic(handle)) ShowWindowAsync(handle, SW_RESTORE);
            BringWindowToTop(handle);
            SetForegroundWindow(handle);
            return WaitForForeground(handle, 6, 15);
        }
        finally
        {
            if (targetAttached) AttachThreadInput(currentThread, targetThread, false);
            if (foregroundAttached) AttachThreadInput(currentThread, foregroundThread, false);
        }
    }

    private static bool IsTitleMatch(string windowTitle, string taskTitle)
    {
        if (string.IsNullOrEmpty(windowTitle) || string.IsNullOrEmpty(taskTitle)) return false;
        if (string.Equals(windowTitle, taskTitle, StringComparison.OrdinalIgnoreCase)) return true;
        if (
            windowTitle.StartsWith(taskTitle + " - ", StringComparison.OrdinalIgnoreCase) ||
            windowTitle.StartsWith(taskTitle + " \u2013 ", StringComparison.OrdinalIgnoreCase) ||
            windowTitle.StartsWith(taskTitle + " \u2014 ", StringComparison.OrdinalIgnoreCase) ||
            windowTitle.StartsWith(taskTitle + " | ", StringComparison.OrdinalIgnoreCase)
        )
        {
            return true;
        }
        if (Regex.IsMatch(windowTitle, @"(?:\.{3}|\u2026)$"))
        {
            string prefix = Regex.Replace(windowTitle, @"(?:\.{3}|\u2026)$", "").TrimEnd();
            if (prefix.Length >= 6 && taskTitle.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }
        return false;
    }

    private static INPUT MakeKeyInput(ushort vk, bool keyUp)
    {
        return new INPUT
        {
            type = INPUT_KEYBOARD,
            u = new InputUnion
            {
                ki = new KEYBDINPUT
                {
                    wVk = vk,
                    wScan = 0,
                    dwFlags = keyUp ? KEYEVENTF_KEYUP : 0u,
                    time = 0,
                    dwExtraInfo = IntPtr.Zero
                }
            }
        };
    }

    private static INPUT MakeUnicodeInput(char ch, bool keyUp)
    {
        return new INPUT
        {
            type = INPUT_KEYBOARD,
            u = new InputUnion
            {
                ki = new KEYBDINPUT
                {
                    wVk = 0,
                    wScan = (ushort)ch,
                    dwFlags = KEYEVENTF_UNICODE | (keyUp ? KEYEVENTF_KEYUP : 0u),
                    time = 0,
                    dwExtraInfo = IntPtr.Zero
                }
            }
        };
    }

    private static void SendKeys(INPUT[] inputs)
    {
        if (inputs == null || inputs.Length == 0) return;
        SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    private static void SwitchConversationViaCommandPalette(IntPtr handle, string taskTitle)
    {
        string query = Regex.Replace(taskTitle ?? "", @"[\r\n\t]+", " ").Trim();
        if (string.IsNullOrEmpty(query)) return;
        if (Regex.IsMatch(query, @"^会话\s+[0-9a-f]{6}$", RegexOptions.IgnoreCase)) return;
        if (query.Length > 64) query = query.Substring(0, 64).TrimEnd();

        Thread.Sleep(120);
        if (GetForegroundWindow() != handle) return;

        // Release any held modifiers and trigger Antigravity's Ctrl+K conversation switcher
        SendKeys(new INPUT[]
        {
            MakeKeyInput(VK_SHIFT, true),
            MakeKeyInput(VK_MENU, true),
            MakeKeyInput(VK_CONTROL, false),
            MakeKeyInput(VK_K, false),
            MakeKeyInput(VK_K, true),
            MakeKeyInput(VK_CONTROL, true)
        });

        Thread.Sleep(240);
        if (GetForegroundWindow() != handle) return;

        // Type exact title via KEYEVENTF_UNICODE (works for Chinese/English without touching clipboard)
        List<INPUT> textInputs = new List<INPUT>(query.Length * 2);
        for (int i = 0; i < query.Length; i++)
        {
            textInputs.Add(MakeUnicodeInput(query[i], false));
            textInputs.Add(MakeUnicodeInput(query[i], true));
        }
        SendKeys(textInputs.ToArray());

        Thread.Sleep(320);
        if (GetForegroundWindow() != handle) return;

        SendKeys(new INPUT[]
        {
            MakeKeyInput(VK_RETURN, false),
            MakeKeyInput(VK_RETURN, true)
        });
    }

    private static int FocusAntigravity(string rawTitle, string workspaceName, bool switchConversation)
    {
        List<WindowEntry> windows = ListAntigravityWindows();
        if (windows.Count == 0) return 2;

        string taskTitle = TrimTaskTitle(rawTitle);
        WindowEntry selected = windows[0];
        int bestScore = 0;
        bool selectedMatchesTask = false;
        Regex workspaceRegex = !string.IsNullOrEmpty(workspaceName)
            ? new Regex(@"(^|\s|[\\/])" + Regex.Escape(workspaceName) + @"($|\s|[\\/])", RegexOptions.IgnoreCase)
            : null;

        foreach (WindowEntry window in windows)
        {
            string title = TrimTaskTitle(window.Title);
            int score = 0;
            bool titleMatch = false;
            if (workspaceRegex != null && workspaceRegex.IsMatch(title))
            {
                score = 1;
            }
            if (!string.IsNullOrEmpty(taskTitle))
            {
                if (string.Equals(title, taskTitle, StringComparison.OrdinalIgnoreCase))
                {
                    score += 4;
                    titleMatch = true;
                }
                else if (IsTitleMatch(title, taskTitle))
                {
                    score += 2;
                    titleMatch = true;
                }
            }
            if (score > bestScore)
            {
                selected = window;
                bestScore = score;
                selectedMatchesTask = titleMatch;
            }
        }

        if (!ActivateWindow(selected.Handle)) return 3;

        if (switchConversation && !selectedMatchesTask && !string.IsNullOrEmpty(taskTitle))
        {
            SwitchConversationViaCommandPalette(selected.Handle, taskTitle);
        }

        return 0;
    }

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
        bool focusRequested = false;
        bool switchConversation = false;
        string focusTitle = "";
        string focusWorkspace = "";
        long hideHwnd = 0;

        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i] ?? "";
            if (string.Equals(a, "--stop", StringComparison.OrdinalIgnoreCase))
            {
                stopRequested = true;
            }
            else if (string.Equals(a, "--focus", StringComparison.OrdinalIgnoreCase))
            {
                focusRequested = true;
            }
            else if (string.Equals(a, "--switch-conversation", StringComparison.OrdinalIgnoreCase))
            {
                switchConversation = true;
            }
            else if (string.Equals(a, "--focus-title-b64", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
            {
                focusTitle = DecodeBase64Utf8(args[i + 1]);
                i++;
            }
            else if (string.Equals(a, "--focus-workspace-b64", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
            {
                focusWorkspace = DecodeBase64Utf8(args[i + 1]);
                i++;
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

        if (focusRequested)
        {
            return FocusAntigravity(focusTitle, focusWorkspace, switchConversation);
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
