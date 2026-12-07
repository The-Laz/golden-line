// Hava durumu: saf veri, ne three.js ne WebAudio bilir. Ses ve görüntü aynı durumu okur.
// Yağmur ve fırtına günün saatine (tod.t) bağlıdır; uyku zamanlayıcısı gerçek saatle çalışır.
import { mulberry32 } from './rng.js';
import { clamp, smoothstep } from './math.js';

export const SLEEP_STEPS = [0, 30, 60, 90];   // dakika, 0 = kapalı
const FADE_OUT = 150;                          // zamanlayıcının son bu kadar saniyesinde ses kısılır
const KEEP_STRIKES = 4;                        // bir şimşek bu kadar saniye listede kalır

export function createWeather({ enabled = true, seed = 4141 } = {}) {
  const rand = mulberry32(seed);
  const settings = { rain: enabled, storm: enabled, sleep: 0 };
  const state = {
    time: 0, rain: 0, storm: 0, wind: 0, overcast: 0, flash: 0,
    thunderGain: 1, sleepGain: 1, sleeping: false, sleepLeft: 0,
    strikes: [],     // { id, t (sürüş zamanı), dist (km), power }
  };
  let sleepStart = null;
  let sleepTotal = 0;
  let nextStrike = 20;
  let strikeId = 0;
  let first = true;

  function addStrike(dist, power) {
    state.strikes.push({ id: ++strikeId, t: state.time, dist, power });
  }

  /** Her adımda bir kez: time = sürüş saati, dt = adım, t = günün saati (0..1), nowMs = gerçek saat. */
  function update(time, dt, t, nowMs) {
    state.time = time;

    let progress = 0;
    if (sleepStart !== null) {
      const elapsed = (nowMs - sleepStart) / 1000;
      const left = Math.max(0, sleepTotal - elapsed);
      progress = clamp(elapsed / sleepTotal, 0, 1);
      state.sleeping = true;
      state.sleepLeft = left;
      state.sleepGain = smoothstep(0, FADE_OUT, left);
    }

    // Yağmur ilk akşam hafif başlar, gece boyunca devam eder; fırtına gün batımında gelir ve gece seyrekleşir.
    const rainTarget = settings.rain
      ? (0.12 + 0.88 * smoothstep(0.08, 0.5, t)) * (1 - 0.3 * smoothstep(0.7, 1, t)) * (1 - 0.2 * progress) : 0;
    const stormTarget = settings.rain && settings.storm
      ? smoothstep(0.36, 0.58, t) * (1 - 0.5 * smoothstep(0.85, 1, t)) * (1 - 0.75 * progress) : 0;
    const k = first ? 1 : dt > 0 ? 1 - Math.exp(-dt / 4) : 0;
    first = false;
    state.rain += (rainTarget - state.rain) * k;
    state.storm += (stormTarget - state.storm) * k;
    state.wind = clamp(0.1 + 0.3 * state.rain + 0.6 * state.storm, 0, 1);
    state.overcast = state.rain * 0.55;
    state.thunderGain = 1 - 0.65 * progress;

    if (dt > 0 && state.storm > 0.05 && time >= nextStrike) {
      addStrike(1.2 + rand() * rand() * 9, 0.55 + rand() * 0.45);
      nextStrike = time + (9 + rand() * 26) / (0.3 + state.storm);
    }
    state.strikes = state.strikes.filter((s) => time - s.t < KEEP_STRIKES);

    // çift vuruşlu parlama: keskin ilk çakış, kısa bir ara, daha sönük ikinci çakış
    let flash = 0;
    for (const s of state.strikes) {
      const age = time - s.t;
      if (age < 0) continue;
      const pulse = Math.exp(-age * 14) + (age > 0.11 ? 0.65 * Math.exp(-(age - 0.11) * 11) : 0);
      flash = Math.max(flash, (pulse * s.power) / (1 + s.dist * 0.2));
    }
    state.flash = flash * (1 - 0.7 * progress);
  }

  function setSleep(minutes, nowMs) {
    settings.sleep = Math.max(0, Number(minutes) || 0);
    sleepStart = settings.sleep ? nowMs : null;
    sleepTotal = settings.sleep * 60;
    if (!settings.sleep) { state.sleeping = false; state.sleepGain = 1; state.sleepLeft = 0; }
    return settings.sleep;
  }

  return {
    state, settings, update, setSleep,
    toggleRain() { settings.rain = !settings.rain; return settings.rain; },
    toggleStorm() { settings.storm = !settings.storm; return settings.storm; },
    cycleSleep(nowMs) {
      const i = SLEEP_STEPS.indexOf(settings.sleep);
      return setSleep(SLEEP_STEPS[(i + 1) % SLEEP_STEPS.length], nowMs);
    },
    /** Test için: window.__ride.weather.forceStrike(1.5) */
    forceStrike(dist = 2, power = 1) { addStrike(dist, power); },
  };
}
