// 跟踪桌面上其他程序窗口的位置（只读），让小猫可以吸附在窗口边缘跑动。
//
// Electron 本身拿不到别的程序的窗口矩形，这里在 Windows 上常驻一个 PowerShell 子进程，
// 通过 user32/dwmapi 枚举顶层窗口，每 250 ms 输出一行快照（按 Z 序，最上面的在前）。
// 其他平台、或 PowerShell 不可用时，列表为空，小猫仍然可以沿屏幕边缘活动。
const { spawn } = require('node:child_process');
const { screen } = require('electron');
const log = require('./logger.cjs');

// 小猫和玩具自己的窗口标题，枚举时跳过。
const OWN_TITLES = ['桌面小猫', '__elf_toy__', '__elf_focus_pill__', '__elf_desk_calendar__'];

function buildScript() {
  const titles = OWN_TITLES.map((t) => `'${t.replace(/'/g, "''")}'`).join(',');
  return `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class ElfWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int s);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  public static void Init() { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
  public static string Snapshot(string[] skip) {
    var sb = new StringBuilder();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (cloaked != 0) return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return true;   // 工具窗口
      if ((ex & 0x08000000) != 0) return true;                    // NOACTIVATE（通知气泡等）
      if ((ex & 0x20) != 0) return true;                          // 点击穿透的透明浮层，挡不住视线
      var t = new StringBuilder(256);
      GetWindowText(h, t, 256);
      string title = t.ToString();
      if (title.Length == 0 || Array.IndexOf(skip, title) >= 0) return true;
      RECT r;
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
      if (r.R - r.L < 140 || r.B - r.T < 90) return true;
      sb.Append(h.ToInt64()).Append(',').Append(r.L).Append(',').Append(r.T).Append(',').Append(r.R).Append(',').Append(r.B).Append(',').Append(IsZoomed(h) ? 1 : 0).Append(';');
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
}
'@
[ElfWin]::Init()
$skip = @(${titles})
$parentPid = ${process.pid}
$n = 0
while ($true) {
  [Console]::Out.WriteLine([ElfWin]::Snapshot($skip))
  [Console]::Out.Flush()
  $n++
  # 主程序异常退出时不要留下孤儿进程
  if ($n % 20 -eq 0 -and -not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 250
}
`;
}

let child = null;
let stopped = true;
let restarts = 0;
let buffer = '';
/** @type {{ id: string, x: number, y: number, w: number, h: number, maximized: boolean }[]} */
let windows = [];

function toDip(rect) {
  try {
    return screen.screenToDipRect(null, rect);
  } catch {
    const f = screen.getPrimaryDisplay().scaleFactor || 1;
    return {
      x: Math.round(rect.x / f),
      y: Math.round(rect.y / f),
      width: Math.round(rect.width / f),
      height: Math.round(rect.height / f),
    };
  }
}

function parseLine(line) {
  const out = [];
  for (const part of line.split(';')) {
    if (!part) continue;
    const [id, l, t, r, b, zoomed] = part.split(',');
    const rect = toDip({
      x: Number(l),
      y: Number(t),
      width: Number(r) - Number(l),
      height: Number(b) - Number(t),
    });
    if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) continue;
    out.push({ id: `w${id}`, x: rect.x, y: rect.y, w: rect.width, h: rect.height, maximized: zoomed === '1' });
  }
  windows = out;
}

function start() {
  if (process.platform !== 'win32' || child) return;
  stopped = false;
  try {
    const encoded = Buffer.from(buildScript(), 'utf16le').toString('base64');
    child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    log.warn('win-tracker', 'Could not start window tracker', { error });
    child = null;
    return;
  }
  log.info('win-tracker', 'Window tracker started', { pid: child.pid });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let index;
    let lastLine = null;
    while ((index = buffer.indexOf('\n')) >= 0) {
      lastLine = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
    }
    if (lastLine !== null) {
      restarts = 0;
      parseLine(lastLine);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (text) => {
    const message = String(text).trim();
    // PowerShell 在非交互模式下会往 stderr 写 "#< CLIXML" 进度信息，不是错误。
    if (!message || message.startsWith('#< CLIXML')) return;
    log.warn('win-tracker', 'Tracker stderr', { text: message.slice(0, 300) });
  });
  child.on('exit', (code) => {
    child = null;
    windows = [];
    buffer = '';
    log.info('win-tracker', 'Window tracker exited', { code });
    if (!stopped && restarts < 3) {
      restarts += 1;
      setTimeout(start, 2000);
    }
  });
  child.on('error', (error) => log.warn('win-tracker', 'Tracker error', { error }));
}

function stop() {
  stopped = true;
  windows = [];
  if (child) {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    child = null;
  }
}

module.exports = {
  start,
  stop,
  /** 当前所有可见窗口，含最大化的（DIP 坐标，Z 序从上到下）。 */
  getWindows: () => windows,
};
