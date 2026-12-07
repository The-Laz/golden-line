// Yağmur, cam damlaları ve gök gürültüsü: yükleme sırasında kodla üretilir (bank-train.js ile aynı düzen).
import { TAU, random, white, pink, brown, filtered, mixInto, toPeak, toRms, declick, seamless, wobble, burst } from './dsp.js';

export const WEATHER_SR = 48000;
const SR = WEATHER_SR;

function loop(make, seconds, r, rms = 0.25) {
  const n = Math.floor(SR * seconds);
  const fade = Math.floor(SR * 0.4);
  return toRms(seamless(make(n + fade, r), n), rms);
}

/** Uzaktan, düzgün yağmur: pembe gürültü, hafifçe dalgalanan. */
function lightSheet(n, r) {
  let x = filtered(pink(n, r), SR, 'highpass', 700, 0.7);
  x = filtered(x, SR, 'lowpass', 9500, 0.7);
  const m = wobble(n, SR, 5, r);
  for (let i = 0; i < n; i++) x[i] *= 1 + 0.18 * m[i];
  return x;
}

/** Sağanak: gövde, parlak çisenti ve alçak uğultu. */
function heavySheet(n, r) {
  const out = new Float32Array(n);
  mixInto(out, filtered(pink(n, r), SR, 'lowpass', 2600, 0.7), 1);
  mixInto(out, filtered(white(n, r), SR, 'highpass', 3500, 0.7), 0.22);
  mixInto(out, filtered(brown(n, r), SR, 'bandpass', 260, 0.8), 0.5);
  const swell = wobble(n, SR, 0.35, r);
  for (let i = 0; i < n; i++) out[i] *= 1 + 0.12 * swell[i];
  return out;
}

/** Rastgele zamanlanmış küçük damla darbeleri: tavan ve cam. */
function impacts(n, r, rate, lo, hi, tau, q) {
  const out = new Float32Array(n);
  const grains = Array.from({ length: 14 }, () =>
    filtered(burst(1200, SR, r, 0.0002, tau), SR, 'bandpass', r.range(lo, hi), q));
  const count = Math.floor((n / SR) * rate);
  for (let k = 0; k < count; k++) {
    mixInto(out, grains[r.int(0, grains.length - 1)], 0.25 + r() * r() * 1.2, Math.floor(r() * (n - 1300)));
  }
  return out;
}

/** Cama düşen tek damla: kısa, yukarı kayan "plink". */
function plink(r) {
  const n = Math.floor(SR * 0.16);
  const out = new Float32Array(n);
  const f0 = r.range(900, 1800);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    phase += (TAU * f0 * (1 + 1.6 * (1 - Math.exp(-t / 0.02)))) / SR;
    out[i] = Math.sin(phase) * Math.exp(-t / 0.028) * Math.min(1, t / 0.0008);
  }
  mixInto(out, filtered(burst(n, SR, r, 0.0001, 0.0008), SR, 'highpass', 2500, 0.7), 0.4);
  return toPeak(declick(out, SR, 0.3, 20), 0.8);
}

/** Cama vuran iri damla: kuru, kısa "tık". */
function glassTap(r) {
  const n = Math.floor(SR * 0.12);
  const out = new Float32Array(n);
  mixInto(out, filtered(burst(n, SR, r, 0.0001, 0.003), SR, 'bandpass', r.range(1800, 3200), 6), 1.2);
  mixInto(out, filtered(burst(n, SR, r, 0.0002, 0.012), SR, 'bandpass', r.range(600, 1000), 2), 0.5);
  return toPeak(declick(out, SR, 0.2, 15), 0.7);
}

/** Gök gürültüsü: yuvarlanan tepeler. `near` = çatlama + gövde, değilse sadece uzak gümbürtü. */
function thunder(r, near, seconds) {
  const n = Math.floor(SR * seconds);
  const out = new Float32Array(n);
  const body = filtered(brown(n, r), SR, 'lowpass', near ? 260 : 150, 0.7);
  const mid = filtered(pink(n, r), SR, 'bandpass', near ? 520 : 300, 0.7);
  const env = new Float32Array(n);
  let at = near ? 0 : r.range(0.2, 1.0);
  const peaks = r.int(4, 7);
  for (let p = 0; p < peaks && at < seconds - 1.5; p++) {
    const start = Math.floor(at * SR);
    const amp = (p === 0 ? 1 : r.range(0.35, 0.8)) * (1 - p * 0.08);
    const tau = r.range(0.6, 1.5) * (near ? 1 : 1.5) * SR;
    const rise = (near && p === 0 ? 0.01 : r.range(0.15, 0.6)) * SR;
    for (let i = start; i < n; i++) {
      const k = i - start;
      env[i] += amp * Math.exp(-k / tau) * Math.min(1, k / rise);
    }
    at += r.range(0.35, 1.3);
  }
  for (let i = 0; i < n; i++) out[i] = (body[i] + mid[i] * 0.5) * env[i];
  toPeak(out, 0.7);
  if (near) mixInto(out, toPeak(filtered(burst(n, SR, r, 0.0004, 0.06), SR, 'highpass', 700, 0.7), 1), 0.55);
  return toPeak(declick(out, SR, 2, 60), 0.9);
}

export function* weatherBankSteps(bank) {
  const r = random(0x57a11);
  bank.rain = {};
  bank.rain.light = loop(lightSheet, 11.3, r); yield;
  bank.rain.heavy = loop(heavySheet, 9.7, r); yield;
  bank.rain.roof = loop((n, rr) => filtered(impacts(n, rr, 900, 1500, 5000, 0.0011, 3.5), SR, 'lowpass', 5200, 0.7), 10.1, r); yield;
  bank.rain.glass = loop((n, rr) => impacts(n, rr, 55, 900, 2600, 0.003, 4), 8.3, r, 0.2); yield;
  bank.drops = [];
  for (let i = 0; i < 10; i++) bank.drops.push(plink(r));
  bank.glassTaps = [];
  for (let i = 0; i < 6; i++) bank.glassTaps.push(glassTap(r));
  yield;
  bank.thunder = { near: [], far: [] };
  for (let i = 0; i < 3; i++) { bank.thunder.near.push(thunder(r, true, r.range(6, 8))); yield; }
  for (let i = 0; i < 3; i++) { bank.thunder.far.push(thunder(r, false, r.range(9, 11))); yield; }
}
