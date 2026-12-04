// 读取本机经典版 Outlook 的日历（Outlook COM，经由一次性的隐藏 PowerShell 进程）。
// 不需要登录或 Graph 权限；新版 Outlook（olk.exe）不支持 COM，会返回错误提示。
const { spawn } = require('node:child_process');
const log = require('./logger.cjs');
const { mergeInvites } = require('./outlook-invites.cjs');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 62;
const TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 10 * 1024 * 1024;
// 后台 Outlook 连服务器最多等多久，连上后再给同步留多久
const SYNC_CONNECT_MS = 15_000;
const SYNC_SETTLE_MS = 4_000;

function buildScript(startKey, endExclusiveKey) {
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $start = [datetime]::ParseExact('${startKey}', 'yyyy-MM-dd', [cultureinfo]::InvariantCulture)
  $end = [datetime]::ParseExact('${endExclusiveKey}', 'yyyy-MM-dd', [cultureinfo]::InvariantCulture)
  $outlook = New-Object -ComObject Outlook.Application
  $ns = $outlook.GetNamespace('MAPI')
  # 经 COM 在后台启动的经典版 Outlook 停在“缓存 · 已断开”（ExchangeConnectionMode 400），
  # 不会自己同步：本地缓存一直是旧的，新版 Outlook / 手机上删掉或改过的会议都看不到。
  # 发送/接收一次让它连上服务器，再等几秒让改动下来；没等到的下次刷新（5 分钟后）也会读到。
  $connected = $true
  try {
    $mode = [int]$ns.ExchangeConnectionMode
    if ($mode -gt 0 -and $mode -lt 500) {
      $ns.SendAndReceive($false)
      $sw = [Diagnostics.Stopwatch]::StartNew()
      while ([int]$ns.ExchangeConnectionMode -lt 500 -and $sw.ElapsedMilliseconds -lt ${SYNC_CONNECT_MS}) { Start-Sleep -Milliseconds 250 }
      $connected = [int]$ns.ExchangeConnectionMode -ge 500
      if ($connected) { Start-Sleep -Milliseconds ${SYNC_SETTLE_MS} }
    }
  } catch {}
  $cal = $ns.GetDefaultFolder(9)
  $items = $cal.Items
  $items.IncludeRecurrences = $true
  $items.Sort('[Start]')
  $inv = [cultureinfo]::InvariantCulture
  $fmt = 'yyyy-MM-ddTHH:mm:ss'
  # MAPI 命名属性：PSETID_Meeting 的 GlobalObjectId，PSETID_Appointment 的序号 / 起止 / 是否周期 / 系列起止日
  $propGid = 'http://schemas.microsoft.com/mapi/id/{6ED8DA90-450B-101B-98DA-00AA003F1305}/00030102'
  $propAppt = 'http://schemas.microsoft.com/mapi/id/{00062002-0000-0000-C000-000000000046}/'
  # Restrict 只认系统区域格式的日期（如 de-DE 的 30.11.2026 00:00），所以用当前区域的 'g'
  $filter = "[Start] < '" + $end.ToString('g') + "' AND [End] > '" + $start.ToString('g') + "'"
  $list = New-Object System.Collections.ArrayList
  foreach ($i in $items.Restrict($filter)) {
    [void]$list.Add([ordered]@{
      id = [string]$i.GlobalAppointmentID + '|' + $i.Start.ToString('yyyy-MM-ddTHH:mm')
      subject = [string]$i.Subject
      start = $i.Start.ToString($fmt, $inv)
      end = $i.End.ToString($fmt, $inv)
      allDay = [bool]$i.AllDayEvent
      busy = [int]$i.BusyStatus
      response = [int]$i.ResponseStatus
      meetingStatus = [int]$i.MeetingStatus
      gid = [string]$i.GlobalAppointmentID
      seq = $(try { [int]$i.PropertyAccessor.GetProperty($propAppt + '82010003') } catch { 0 })
    })
    if ($list.Count -ge 3000) { break }
  }
  # 收件箱里还没处理的会议邀请 / 取消邮件：只读属性。不要调用 GetAssociatedAppointment，它会在日历里新建条目。
  $mails = New-Object System.Collections.ArrayList
  $hasSeries = $false
  $mailFilter = "@SQL=""http://schemas.microsoft.com/mapi/proptag/0x001A001F"" LIKE 'IPM.Schedule.Meeting.%'"
  try {
    foreach ($msg in $ns.GetDefaultFolder(6).Items.Restrict($mailFilter)) {
      try {
        $cls = [string]$msg.MessageClass
        if ($cls -like 'IPM.Schedule.Meeting.Request*') { $kind = 'request' }
        elseif ($cls -like 'IPM.Schedule.Meeting.Canceled*') { $kind = 'canceled' }
        else { continue }
        $mpa = $msg.PropertyAccessor
        $mgid = [string]$mpa.BinaryToString($mpa.GetProperty($propGid))
        # 单次发生项的邀请 / 取消也带“周期”标记，但 id 里有原始日期（字符 32–39）：按单场会议处理
        $series = [bool]$mpa.GetProperty($propAppt + '8223000B') -and $mgid.Length -ge 40 -and $mgid.Substring(32, 8) -eq '00000000'
        if ($series) {
          # 系列只看起止日（ClipStart / ClipEnd，零点），宽一天避免边界
          $ms = $mpa.GetProperty($propAppt + '82350040')
          $me = $mpa.GetProperty($propAppt + '82360040').AddDays(1)
        } else {
          $ms = $mpa.GetProperty($propAppt + '820D0040')
          $me = $mpa.GetProperty($propAppt + '820E0040')
        }
        if (-not ($ms -lt $end -and $me -gt $start)) { continue }
        $mseq = 0
        try { $mseq = [int]$mpa.GetProperty($propAppt + '82010003') } catch {}
        if ($series -and $kind -eq 'request') { $hasSeries = $true }
        [void]$mails.Add([ordered]@{
          kind = $kind
          subject = [string]$msg.Subject
          recurring = $series
          start = $ms.ToString($fmt, $inv)
          end = $me.ToString($fmt, $inv)
          gid = $mgid
          seq = $mseq
          received = $msg.ReceivedTime.ToString($fmt, $inv)
        })
        if ($mails.Count -ge 2000) { break }
      } catch {}
    }
    # 周期邀请没法展开：只标出日历里根本没有这个系列的
    if ($hasSeries) {
      $masters = New-Object 'System.Collections.Generic.HashSet[string]'
      foreach ($a in $cal.Items) { try { [void]$masters.Add(([string]$a.GlobalAppointmentID).ToUpper()) } catch {} }
      foreach ($mail in $mails) {
        if ($mail.recurring -and $mail.kind -eq 'request') { $mail.inCalendar = $masters.Contains(([string]$mail.gid).ToUpper()) }
      }
    }
  } catch {}
  [Console]::Out.Write((ConvertTo-Json -InputObject @{ ok = $true; connected = $connected; events = @($list); invites = @($mails) } -Depth 4 -Compress))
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
  const endExclusiveKey = addDays(endKey, 1);
  const encoded = Buffer.from(buildScript(startKey, endExclusiveKey), 'utf16le').toString('base64');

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
          const calendar = Array.isArray(parsed.events) ? parsed.events : [];
          const invites = Array.isArray(parsed.invites) ? parsed.invites : [];
          const { events, unresolvedInvites } = mergeInvites(calendar, invites, startKey, endExclusiveKey);
          log.info('outlook', 'Read calendar', {
            startKey,
            endKey,
            calendar: calendar.length,
            invites: invites.length,
            fromInvites: events.filter((e) => e.invite === 'new').length,
            canceledByMail: events.filter((e) => e.invite === 'canceled').length,
            unresolvedInvites: unresolvedInvites.length,
            connected: parsed.connected !== false,
          });
          finish({ ok: true, events, unresolvedInvites, connected: parsed.connected !== false });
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
