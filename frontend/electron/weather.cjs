'use strict';
// 台历上的天气。位置：默认按网络 IP 大致定位（get.geojs.io），也可以手动指定城市；
// 天气和城市名查询用 Open-Meteo（免费、不用 key）。只发经纬度或城市名，不带任何任务数据。
// 设置存在 app-settings.json：deskWeather = { mode: 'auto' | 'city' | 'off', place? }。

const IP_URL = 'https://get.geojs.io/v1/ip/geo.json';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const CACHE_MS = 30 * 60_000;
const TIMEOUT_MS = 10_000;

/** WMO 天气代码 → [图标, 中文]。 */
function describe(code, isDay = true) {
  if (code === 0) return [isDay ? '☀️' : '🌙', '晴'];
  if (code <= 2) return [isDay ? '🌤️' : '☁️', '多云'];
  if (code === 3) return ['☁️', '阴'];
  if (code === 45 || code === 48) return ['🌫️', '雾'];
  if (code >= 51 && code <= 57) return ['🌦️', '毛毛雨'];
  if (code >= 61 && code <= 67) return ['🌧️', code >= 66 ? '冻雨' : '雨'];
  if (code >= 71 && code <= 77) return ['❄️', '雪'];
  if (code >= 80 && code <= 82) return ['🌧️', '阵雨'];
  if (code === 85 || code === 86) return ['🌨️', '阵雪'];
  if (code >= 95) return ['⛈️', '雷雨'];
  return ['🌡️', '未知'];
}

/** Open-Meteo 的回答 → 台历用的结构；缺字段时返回 null。 */
function parseForecast(data) {
  const current = data?.current;
  const daily = data?.daily;
  if (!current || !Array.isArray(daily?.time)) return null;
  const [icon, text] = describe(current.weather_code, current.is_day !== 0);
  const days = {};
  daily.time.forEach((date, i) => {
    const [dayIcon, dayText] = describe(daily.weather_code[i]);
    const rain = daily.precipitation_probability_max?.[i];
    days[date] = {
      icon: dayIcon,
      text: dayText,
      max: Math.round(daily.temperature_2m_max[i]),
      min: Math.round(daily.temperature_2m_min[i]),
      rain: Number.isFinite(rain) ? rain : null,
    };
  });
  return { now: { icon, text, temp: Math.round(current.temperature_2m) }, days };
}

function toPlace(name, lat, lon) {
  const place = { name: String(name || '').slice(0, 40), lat: Number(lat), lon: Number(lon) };
  return Number.isFinite(place.lat) && Number.isFinite(place.lon) ? place : null;
}

/** options: { fetch, getSettings, writeSettings } */
function createWeather(options) {
  let cache = null; // { at, key, value }
  let autoPlace = null; // { at, place }

  const getConfig = () => {
    const saved = options.getSettings().deskWeather;
    return saved && ['auto', 'city', 'off'].includes(saved.mode) ? saved : { mode: 'auto' };
  };

  async function json(url) {
    const response = await options.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async function findCity(name) {
    const url = `${GEOCODE_URL}?${new URLSearchParams({ name, count: '1', language: 'zh' })}`;
    const hit = (await json(url)).results?.[0];
    return hit ? toPlace(hit.name, hit.latitude, hit.longitude) : null;
  }

  async function locate() {
    if (autoPlace && Date.now() - autoPlace.at < CACHE_MS) return autoPlace.place;
    const data = await json(IP_URL);
    const place = toPlace(data.city || data.region || data.country, data.latitude, data.longitude);
    if (!place) throw new Error('无法定位');
    // IP 定位给的是英文名，换成中文名显示（查不到或查到远处的同名城市就保留原名）
    if (data.city) {
      const zh = await findCity(data.city).catch(() => null);
      if (zh && Math.abs(zh.lat - place.lat) < 1 && Math.abs(zh.lon - place.lon) < 1) place.name = zh.name;
    }
    autoPlace = { at: Date.now(), place };
    return place;
  }

  /** 返回 { mode, place, now, days } 或 { mode, error }。 */
  async function read() {
    const config = getConfig();
    if (config.mode === 'off') return { mode: 'off' };
    const key = JSON.stringify(config);
    if (cache && cache.key === key && Date.now() - cache.at < CACHE_MS) return cache.value;
    try {
      const place = config.mode === 'city' && config.place ? config.place : await locate();
      const url = `${FORECAST_URL}?${new URLSearchParams({
        latitude: place.lat.toFixed(2),
        longitude: place.lon.toFixed(2),
        current: 'temperature_2m,weather_code,is_day',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        // 日期要和台历一致：按本机时区分天（不是城市当地的），并带上昨天（凌晨 4 点前台历还停在昨天）
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'auto',
        past_days: '1',
        forecast_days: '8',
      })}`;
      const forecast = parseForecast(await json(url));
      if (!forecast) throw new Error('天气数据格式不对');
      const value = { mode: config.mode, place: place.name, ...forecast };
      cache = { at: Date.now(), key, value };
      return value;
    } catch (error) {
      return { mode: config.mode, error: error.message || String(error) };
    }
  }

  /** choice: 'auto' | 'off' | 城市名。城市查不到时不改设置。 */
  async function set(choice) {
    const text = String(choice || '').trim().slice(0, 60);
    if (text === 'off' || text === 'auto' || !text) {
      options.writeSettings({ deskWeather: { mode: text || 'auto' } });
    } else {
      let place = null;
      try {
        place = await findCity(text);
      } catch (error) {
        return { mode: getConfig().mode, error: error.message || String(error) };
      }
      if (!place) return { mode: getConfig().mode, error: `没找到“${text}”` };
      options.writeSettings({ deskWeather: { mode: 'city', place } });
    }
    cache = null;
    autoPlace = null;
    return read();
  }

  return { read, set };
}

module.exports = { createWeather, describe, parseForecast };
