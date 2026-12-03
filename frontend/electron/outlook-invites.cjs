// 把收件箱里还没处理的会议邀请 / 取消邮件合进 Outlook 日历条目（纯函数，没有 Outlook 依赖）。
//
// 只开新版 Outlook（olk.exe）时，经典版 Outlook 不会处理收件箱，没答复的邀请就不会出现在
// 本机日历里（新版 Outlook 却会显示成“暂定”），取消邮件也不会把日历里的会议标成已取消。
// PowerShell 只读邮件属性（不调用 GetAssociatedAppointment，那会在日历里新建条目），
// 再在这里按 Exchange 的规则合并：同一个会议用 GlobalObjectId 认，序号（AppointmentSequence）大的为准。
//
// GlobalObjectId 是十六进制字符串；第 16–19 字节（字符 32–39）是单次会议在系列里的原始日期
// （YH YL M D），整场会议 / 整个系列时为 0。日历里的系列发生项带的是系列的 id（日期为 0）。

const ZERO_DATE = '00000000';
const GID_RE = /^[0-9A-F]{40,}$/;

function normalizeGid(gid) {
  const s = typeof gid === 'string' ? gid.toUpperCase() : '';
  return GID_RE.test(s) ? s : null;
}

/** 去掉单次日期后的 id，用来把单次邀请 / 取消对到系列上。 */
function cleanGid(gid) {
  const s = normalizeGid(gid);
  return s ? s.slice(0, 32) + ZERO_DATE + s.slice(40) : null;
}

/** 单次会议的原始日期 'YYYY-MM-DD'；整场会议 / 系列返回 null。 */
function instanceDate(gid) {
  const s = normalizeGid(gid);
  if (!s) return null;
  const h = s.slice(32, 40);
  if (h === ZERO_DATE) return null;
  const y = parseInt(h.slice(0, 4), 16);
  const m = parseInt(h.slice(4, 6), 16);
  const d = parseInt(h.slice(6, 8), 16);
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${y}-${pad(m)}-${pad(d)}`;
}

const seqOf = (x) => (Number.isFinite(Number(x && x.seq)) ? Number(x.seq) : 0);

/**
 * @param events   日历条目（outlook.cjs 的格式，带 gid / seq）
 * @param invites  收件箱里的会议邮件 {kind:'request'|'canceled', subject, start, end, recurring, gid, seq, received, inCalendar?}
 * @param startKey 'YYYY-MM-DD'（含）
 * @param endExclusiveKey 'YYYY-MM-DD'（不含）
 * @returns {{ events: object[], unresolvedInvites: string[] }}
 */
function mergeInvites(events, invites, startKey, endExclusiveKey) {
  const list = (Array.isArray(events) ? events : []).map((e) => ({
    ...e,
    _key: cleanGid(e.gid),
    _instance: String(e.start || '').slice(0, 10),
  }));
  const mails = (Array.isArray(invites) ? invites : []).filter(
    (m) => m && (m.kind === 'request' || m.kind === 'canceled') && normalizeGid(m.gid),
  );
  // 先旧后新：序号小的先处理，同序号按收到时间
  const ordered = [...mails].sort(
    (a, b) => seqOf(a) - seqOf(b) || String(a.received || '').localeCompare(String(b.received || '')),
  );

  for (const mail of ordered) {
    const key = cleanGid(mail.gid);
    const day = instanceDate(mail.gid);
    const seq = seqOf(mail);
    const cancel = (e) => {
      e.meetingStatus = 5;
      e.invite = 'canceled';
      e.seq = seq;
    };

    // 单次发生项的邮件也可能带“周期”标记；id 里有日期就按单场处理
    if (mail.recurring && day === null) {
      // 整个系列取消：日历里这个系列的所有（不比邮件新的）发生项都算取消。系列邀请没法在这里展开。
      if (mail.kind === 'canceled') {
        for (const e of list) if (e._key === key && seqOf(e) <= seq) cancel(e);
      }
      continue;
    }

    const targets = list.filter((e) => e._key === key && (day === null || e._instance === day));
    if (mail.kind === 'canceled') {
      for (const e of targets) if (seqOf(e) <= seq) cancel(e);
      continue;
    }
    // 邀请 / 更新：日历里已有同样新或更新的版本就不动；否则替换旧版本
    if (targets.some((e) => seqOf(e) >= seq)) continue;
    if (typeof mail.start !== 'string' || typeof mail.end !== 'string') continue;
    for (const e of targets) list.splice(list.indexOf(e), 1);
    list.push({
      id: `${normalizeGid(mail.gid)}|${mail.start.slice(0, 16)}`,
      subject: String(mail.subject || ''),
      start: mail.start,
      end: mail.end,
      allDay: false,
      busy: 1,
      response: 5,
      meetingStatus: 3,
      gid: normalizeGid(mail.gid),
      seq,
      invite: 'new',
      _key: key,
      _instance: day || mail.start.slice(0, 10),
    });
  }

  const inRange = (e) => String(e.end) > startKey && String(e.start) < endExclusiveKey;
  const out = list.filter(inRange).map(({ _key, _instance, ...e }) => e);

  // 没答复、日历里也没有的周期会议邀请：没法展开，只把标题报给页面
  const newestSeries = new Map();
  for (const m of mails) {
    if (!m.recurring || instanceDate(m.gid) !== null || m.kind !== 'request' || m.inCalendar !== false) continue;
    const key = cleanGid(m.gid);
    const prev = newestSeries.get(key);
    if (!prev || seqOf(m) >= seqOf(prev)) newestSeries.set(key, m);
  }
  const unresolved = new Set();
  for (const [key, m] of newestSeries) {
    const canceled = mails.some(
      (c) =>
        c.kind === 'canceled' && c.recurring && instanceDate(c.gid) === null && cleanGid(c.gid) === key && seqOf(c) >= seqOf(m),
    );
    if (!canceled) unresolved.add(String(m.subject || ''));
  }

  return { events: out, unresolvedInvites: [...unresolved] };
}

module.exports = { mergeInvites, cleanGid, instanceDate };
