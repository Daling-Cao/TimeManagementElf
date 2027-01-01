// 台历右上角的天气。点一下可以换城市、改回自动定位或关掉。
import { useEffect, useState, type FormEvent } from 'react';
import type { DeskWeather } from './deskAPI';

const REFRESH_MS = 10 * 60_000; // 主进程缓存 30 分钟，这里问得勤一点，失败后能较快恢复

export default function WeatherBadge({ day, today }: { day: string; today: string }) {
  const [weather, setWeather] = useState<DeskWeather | null>(null);
  const [editing, setEditing] = useState(false);
  const [city, setCity] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const api = window.deskAPI;
    if (!api) return;
    const load = () => void api.weather().then(setWeather);
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    window.addEventListener('online', load);
    const off = api.onEditWeather(() => setEditing(true));
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', load);
      off();
    };
  }, []);

  const choose = async (choice: string) => {
    setError('');
    setBusy(true);
    const next = await window.deskAPI?.setWeather(choice).finally(() => setBusy(false));
    if (!next) return;
    if (next.error) {
      setError(next.error);
      return;
    }
    setWeather(next);
    setEditing(false);
    setCity('');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (city.trim()) void choose(city);
  };

  const forecast = weather?.days?.[day];
  const current = day === today ? weather?.now : undefined;
  const status = busy
    ? '正在查询…'
    : weather?.mode === 'off'
      ? '现在：不显示天气'
      : weather?.place
        ? `现在：${weather.place}（${weather.mode === 'auto' ? '自动定位，可能不准' : '手动指定'}）`
        : '';
  let body = null;
  if (weather?.error) {
    body = <span className="w-sub">天气暂不可用</span>;
  } else if (forecast) {
    body = (
      <>
        <span className="w-main">
          {(current ?? forecast).icon}
          {current ? ` ${current.temp}°` : ` ${forecast.text}`}
        </span>
        <span className="w-sub">
          {forecast.min}~{forecast.max}°
          {forecast.rain !== null && forecast.rain >= 40 ? ` ☂${forecast.rain}%` : ''}
        </span>
        <span className="w-sub w-place">{weather?.place}</span>
      </>
    );
  }

  return (
    <>
      {body && (
        <button
          type="button"
          className="weather"
          title={weather?.mode === 'auto' ? '位置按网络 IP 估计，可能不准。点击指定城市' : '点击设置天气城市'}
          onClick={() => setEditing(!editing)}
        >
          {body}
        </button>
      )}
      {editing && (
        <form className="weather-edit" onSubmit={submit}>
          <input
            autoFocus
            value={city}
            placeholder="城市名，如 上海"
            onChange={(e) => setCity(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
          />
          <button type="submit" disabled={busy || !city.trim()}>
            确定
          </button>
          <div>
            <button type="button" disabled={busy} onClick={() => void choose('auto')}>
              自动定位
            </button>
            <button type="button" disabled={busy} onClick={() => void choose('off')}>
              不显示天气
            </button>
            <button type="button" onClick={() => setEditing(false)}>
              取消
            </button>
          </div>
          {error && !busy ? <p className="error">{error}</p> : status && <p>{status}</p>}
        </form>
      )}
    </>
  );
}
