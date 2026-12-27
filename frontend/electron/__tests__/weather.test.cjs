'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeather } = require('../weather.cjs');

const forecast = {
  current: { temperature_2m: 3.6, weather_code: 0, is_day: 0 },
  daily: {
    time: ['2026-12-27'],
    weather_code: [71],
    temperature_2m_max: [4.4],
    temperature_2m_min: [-2.6],
    precipitation_probability_max: [80],
  },
};

function setup(initial = {}) {
  let settings = initial;
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    let body = forecast;
    if (url.includes('geojs')) body = { city: 'Berlin', latitude: '52.5', longitude: '13.4' };
    else if (url.includes('geocoding')) {
      body = url.includes('nowhere') ? {} : { results: [{ name: '柏林', latitude: 52.52, longitude: 13.41 }] };
    }
    return { ok: true, json: async () => body };
  };
  const weather = createWeather({
    fetch,
    getSettings: () => settings,
    writeSettings: (patch) => (settings = { ...settings, ...patch }),
  });
  return { weather, urls, settings: () => settings };
}

test('auto location: forecast parsed, city shown in Chinese, cached', async () => {
  const { weather, urls } = setup();
  const value = await weather.read();
  assert.equal(value.place, '柏林');
  assert.deepEqual(value.now, { icon: '🌙', text: '晴', temp: 4 });
  assert.deepEqual(value.days['2026-12-27'], { icon: '❄️', text: '雪', max: 4, min: -3, rain: 80 });
  const request = new URL(urls.find((u) => u.includes('/v1/forecast')));
  assert.equal(request.searchParams.get('past_days'), '1');
  assert.equal(request.searchParams.get('timezone'), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const count = urls.length;
  await weather.read();
  assert.equal(urls.length, count);
});

test('manual city skips IP lookup; unknown city keeps the old setting; off sends nothing', async () => {
  const { weather, urls, settings } = setup();
  assert.equal((await weather.set('Berlin')).mode, 'city');
  assert.ok(!urls.some((u) => u.includes('geojs')));
  assert.match((await weather.set('nowhere')).error, /没找到/);
  assert.equal(settings().deskWeather.mode, 'city');
  const count = urls.length;
  assert.deepEqual(await weather.set('off'), { mode: 'off' });
  assert.equal(urls.length, count);
});

test('network failure is reported, not thrown', async () => {
  const weather = createWeather({
    fetch: async () => {
      throw new Error('offline');
    },
    getSettings: () => ({}),
    writeSettings: () => {},
  });
  assert.deepEqual(await weather.read(), { mode: 'auto', error: 'offline' });
});
