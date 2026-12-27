// 农历、节气和节日。农历用系统自带的 Intl（ICU）历法，节气按太阳黄经现算（东八区）。

const lunarFormat = new Intl.DateTimeFormat('en-US-u-ca-chinese', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'UTC',
});

const MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const DIGITS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const STEMS = '甲乙丙丁戊己庚辛壬癸';
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const ANIMALS = '鼠牛虎兔龙蛇马羊猴鸡狗猪';

export interface LunarDate {
  month: number;
  day: number;
  leap: boolean;
  /** 如 '冬月十九'。 */
  label: string;
  /** 如 '丙午马年'。 */
  year: string;
}

export function lunarDayName(day: number): string {
  if (day <= 10) return `初${DIGITS[day - 1]}`;
  if (day < 20) return `十${DIGITS[day - 11]}`;
  if (day === 20) return '二十';
  if (day < 30) return `廿${DIGITS[day - 21]}`;
  return '三十';
}

function utcNoon(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

export function lunarDate(key: string): LunarDate {
  const parts = lunarFormat.formatToParts(utcNoon(key));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const rawMonth = get('month');
  const month = parseInt(rawMonth, 10);
  const day = parseInt(get('day'), 10);
  const leap = /bis|L/i.test(rawMonth);
  const year = parseInt(get('relatedYear') || get('year'), 10);
  const n = year - 4;
  return {
    month,
    day,
    leap,
    label: `${leap ? '闰' : ''}${MONTHS[month - 1]}月${lunarDayName(day)}`,
    year: `${STEMS[n % 10]}${BRANCHES[n % 12]}${ANIMALS[n % 12]}年`,
  };
}

// 从春分（黄经 0°）起，每 15° 一个节气
const TERMS = [
  '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑', '白露',
  '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒', '立春', '雨水', '惊蛰',
];

/** 太阳视黄经（度），精度约 0.01°。 */
function sunLongitude(ms: number): number {
  const rad = Math.PI / 180;
  const t = (ms / 86_400_000 + 2440587.5 - 2451545) / 36525;
  const l0 = 280.46646 + 36000.76983 * t;
  const m = (357.52911 + 35999.05029 * t) * rad;
  const c =
    (1.914602 - 0.004817 * t) * Math.sin(m) + 0.019993 * Math.sin(2 * m) + 0.000289 * Math.sin(3 * m);
  const omega = (125.04 - 1934.136 * t) * rad;
  const lon = l0 + c - 0.00569 - 0.00478 * Math.sin(omega);
  return ((lon % 360) + 360) % 360;
}

export function solarTerm(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d) - 8 * 3_600_000;
  const before = Math.floor(sunLongitude(start) / 15);
  const after = Math.floor(sunLongitude(start + 86_400_000) / 15);
  return before === after ? '' : TERMS[after % 24];
}

const SOLAR_FESTIVALS: Record<string, string> = {
  '01-01': '元旦',
  '03-08': '妇女节',
  '05-01': '劳动节',
  '05-04': '青年节',
  '06-01': '儿童节',
  '09-10': '教师节',
  '10-01': '国庆节',
  '12-25': '圣诞节',
};

const LUNAR_FESTIVALS: Record<string, string> = {
  '1-1': '春节',
  '1-15': '元宵节',
  '2-2': '龙抬头',
  '5-5': '端午节',
  '7-7': '七夕',
  '7-15': '中元节',
  '8-15': '中秋节',
  '9-9': '重阳节',
  '12-8': '腊八节',
};

/** 当天的节日和节气，没有就是空数组。 */
export function festivals(key: string): string[] {
  const out: string[] = [];
  const lunar = lunarDate(key);
  if (!lunar.leap) {
    const name = LUNAR_FESTIVALS[`${lunar.month}-${lunar.day}`];
    if (name) out.push(name);
  }
  // 除夕：第二天是正月初一
  const next = utcNoon(key);
  next.setUTCDate(next.getUTCDate() + 1);
  const tomorrow = lunarDate(next.toISOString().slice(0, 10));
  if (tomorrow.month === 1 && tomorrow.day === 1 && !tomorrow.leap) out.push('除夕');
  const solar = SOLAR_FESTIVALS[key.slice(5)];
  if (solar) out.push(solar);
  const term = solarTerm(key);
  if (term) out.push(term);
  return out;
}
