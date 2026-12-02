// 读取本机经典版 Outlook 的日历（Outlook COM，经由一次性的隐藏 PowerShell 进程）。
// 不需要登录或 Graph 权限；新版 Outlook（olk.exe）不支持 COM，会返回错误提示。
const { spawn } = require('node:child_process');
const log = require('./logger.cjs');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 62;
const TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 10 * 1024 * 1024;

function buildScript(startKey, endExclusiveKey) {
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $start = [datetime]::ParseExact('${startKey}', 'yyyy-MM-dd', [cultureinfo]::InvariantCulture)
  $end = [datetime]::ParseExact('${endExclusiveKey}', 'yyyy-MM-dd', [cultureinfo]::InvariantCulture)
  $outlook = New-Object -ComObject Outlook.Application
  $items = $outlook.GetNamespace('MAPI').GetDefaultFolder(9).Items
  $items.IncludeRecurrences = $true
  $items.Sort('[Start]')
  $inv = [cultureinfo]::InvariantCulture
  # Restrict 只认系统区域格式的日期（如 de-DE 的 30.11.2026 00:00），所以用当前区域的 'g'
  $filter = "[Start] < '" + $end.ToString('g') + "' AND [End] > '" + $start.ToString('g') + "'"
  $list = New-Object System.Collections.ArrayList
  foreach ($i in $items.Restrict($filter)) {
    [void]$list.Add([ordered]@{
      id = [string]$i.GlobalAppointmentID + '|' + $i.Start.ToString('yyyy-MM-ddTHH:mm')
      subject = [string]$i.Subject
      start = $i.Start.ToString('yyyy-MM-ddTHH:mm:ss', $inv)
      end = $i.End.ToString('yyyy-MM-ddTHH:mm:ss', $inv)
      allDay = [bool]$i.AllDayEvent
      busy = [int]$i.BusyStatus
      response = [int]$i.ResponseStatus
      meetingStatus = [int]$i.MeetingStatus
    })
    if ($list.Count -ge 3000) { break }
  }
  [Console]::Out.Write((ConvertTo-Json -InputObject @{ ok = $true; events = @($list) } -Depth 4 -Compress))
} catch {
  [Console]::Out.Write((ConvertTo-Json -InputObject @{ ok = $false; error = $_.Exception.Message } -Compress))
}
`;
}

function addDays(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 读取 [startKey, endKey]（含两端，本地日期 YYYY-MM-DD）之间的日历条目。 */
function readEvents(startKey, endKey) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: false, error: '只有 Windows 上的经典版 Outlook 可以读取。' });
  }
  if (!DATE_RE.test(String(startKey)) || !DATE_RE.test(String(endKey))) {
    return Promise.resolve({ ok: false, error: '日期格式不对。' });
  }
  const span = (Date.parse(endKey) - Date.parse(startKey)) / 86_400_000;
  if (!(span >= 0 && span <= MAX_DAYS)) {
    return Promise.resolve({ ok: false, error: `一次最多读取 ${MAX_DAYS} 天。` });
  }
  const encoded = Buffer.from(buildScript(startKey, addDays(endKey, 1)), 'utf16le').toString('base64');

  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child;
    try {
      child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      );
    } catch (error) {
      log.warn('outlook', 'Could not start PowerShell', { error });
      resolve({ ok: false, error: '无法启动 PowerShell。' });
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, error: '读取 Outlook 超时（60 秒）。Outlook 可能正弹着对话框。' });
    }, TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.length > MAX_OUTPUT) {
        child.kill();
        finish({ ok: false, error: 'Outlook 返回的数据太多。' });
      }
    });
    child.stderr.on('data', (chunk) => {
      err += chunk;
    });
    child.on('error', (error) => finish({ ok: false, error: String(error && error.message) }));
    child.on('close', (code) => {
      try {
        const parsed = JSON.parse(out.trim().replace(/^﻿/, ''));
        if (parsed.ok) {
          const events = Array.isArray(parsed.events) ? parsed.events : [];
          log.info('outlook', 'Read calendar', { startKey, endKey, count: events.length });
          finish({ ok: true, events });
        } else {
          log.warn('outlook', 'Outlook COM failed', { error: parsed.error });
          finish({
            ok: false,
            error: `读取 Outlook 失败：${parsed.error || '未知错误'}（需要经典版 Outlook，新版 Outlook 不支持）`,
          });
        }
      } catch {
        log.warn('outlook', 'Unexpected PowerShell output', { code, err: err.slice(0, 500) });
        finish({ ok: false, error: `读取 Outlook 失败（PowerShell 退出码 ${code}）。` });
      }
    });
  });
}

module.exports = { readEvents };
