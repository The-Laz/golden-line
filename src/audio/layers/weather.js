// Yağmur, cam damlaları, fırtına rüzgârı ve gök gürültüsü. Dışarıdaki sesler ambience zincirinden (ambLP) geçer,
// yani camın arkasında kısılır ve tünelde kapanır; içerideki sesler (tavan, cam, hava akımı) kabin bus'ına gider.
import { ramp } from '../spatial.js';
import { smoothstep } from '../../core/math.js';

const SPEED_OF_SOUND = 343;

export function createWeatherLayer(graph, { random, record, weather }) {
  if (!weather) return { update() {} };     // film kaydı gibi hava durumu verilmeyen yerlerde sessiz
  const { audio, buffers } = graph;
  const outside = graph.buses.rain;
  const cabin = graph.buses.cabin;
  const gate = graph.gain(0, cabin);        // içerideki her şey bu kapıdan geçer

  const sheet = (buffer, frequency, pan, offset, rate = 1) => {
    const out = graph.panner(outside, pan);
    const gain = graph.gain(0, out);
    const tone = graph.filter('lowpass', frequency, 0.6, gain);
    graph.loop(buffer, tone, offset, rate);
    return { gain: gain.gain, tone: tone.frequency };
  };
  const bed = (buffer, type, frequency, q, pan, offset, rate = 1) => {
    const out = graph.panner(gate, pan);
    const gain = graph.gain(0, out);
    const tone = graph.filter(type, frequency, q, gain);
    graph.loop(buffer, tone, offset, rate);
    return { gain: gain.gain, tone: tone.frequency };
  };

  // dışarıda: aynı örnek iki kez, farklı ofset ve yönde (genişlik için)
  const light = [sheet(buffers.rain.light, 9000, -0.7, 0.4), sheet(buffers.rain.light, 9000, 0.7, 6.1, 1.02)];
  const heavy = [sheet(buffers.rain.heavy, 6500, -0.5, 1.3), sheet(buffers.rain.heavy, 6500, 0.5, 5.2, 0.97)];
  // içeride: tavana ve camlara vuran yağmur
  const roof = [bed(buffers.rain.roof, 'lowpass', 4200, 0.7, -0.35, 0.8), bed(buffers.rain.roof, 'lowpass', 4200, 0.7, 0.35, 4.4, 1.04)];
  const glass = [bed(buffers.rain.glass, 'bandpass', 2400, 0.6, -0.8, 2.2), bed(buffers.rain.glass, 'bandpass', 2000, 0.6, 0.8, 5.5, 0.94)];

  // fırtına rüzgârı (dışarı) ve vagon içi hava akımı / ıslık
  const gustPan = graph.panner(graph.buses.wind, 0);
  const gustGain = graph.gain(0, gustPan);
  const gustBody = graph.filter('bandpass', 260, 0.5, gustGain);
  graph.loop(buffers.windB, gustBody, 3.3, 0.85);
  const draughtGain = graph.gain(0, gate);
  const draught = graph.filter('bandpass', 520, 0.7, draughtGain);
  graph.loop(buffers.windA, draught, 9.1, 1.1);
  const howlGain = graph.gain(0, gate);
  const howl = graph.filter('bandpass', 940, 9, howlGain);
  graph.loop(buffers.windB, howl, 1.7, 1.2);

  let nextDrop = 0;
  let nextTap = 0;
  let lastStrike = 0;

  function oneShot(list, when, level, pan, rate) {
    const source = audio.createBufferSource();
    source.buffer = list[Math.floor(random() * list.length)];
    source.playbackRate.value = rate;
    const side = graph.panner(gate, pan);
    const gain = graph.gain(level, side);
    source.connect(gain);
    source.onended = () => { gain.disconnect(); side.disconnect(); };
    source.start(when);
  }

  /** Şimşek çaktıktan sonra ses mesafeyle gecikir: 3 km ≈ 9 sn. */
  function rumble(strike, S) {
    const near = strike.dist < 3;
    const list = near ? buffers.thunder.near : buffers.thunder.far;
    const age = Math.max(0, weather.state.time - strike.t);
    const delay = Math.max(0.03, (strike.dist * 1000) / SPEED_OF_SOUND - age);
    const when = S.now + delay;
    const source = audio.createBufferSource();
    source.buffer = list[Math.floor(random() * list.length)];
    source.playbackRate.value = 0.9 + random() * 0.12 - Math.min(0.12, strike.dist * 0.01);
    const tone = graph.filter('lowpass', 500 + 6000 / (1 + strike.dist * 0.7), 0.6);
    // Uyku modunda thunderGain düştükçe gök gürültüsü yumuşar; hiçbir zaman yağmurun önüne geçmez.
    const level = (0.5 * strike.power * weather.state.thunderGain) / (1 + strike.dist * 0.22);
    const gain = graph.gain(level);
    const side = graph.panner(graph.buses.thunder, random() * 1.2 - 0.6);
    source.connect(tone);
    tone.connect(gain);
    gain.connect(side);
    source.onended = () => { tone.disconnect(); gain.disconnect(); side.disconnect(); };
    source.start(when);
    record?.({ type: 'thunder', id: strike.id, dist: strike.dist, when });
  }

  function update(S) {
    const w = weather.state;
    const inside = S.interior;
    const open = 1 - 0.85 * S.tunnel;            // tünelde yağmur duyulmaz
    const rain = w.rain;
    const heavyMix = smoothstep(0.4, 0.85, rain);
    const lightMix = rain * (1 - 0.65 * heavyMix);

    for (const s of light) {
      ramp(s.gain, 0.3 * lightMix * open, S.now, 0.4);
      ramp(s.tone, 6500 + 3500 * (1 - rain), S.now, 0.5);
    }
    for (const s of heavy) ramp(s.gain, 0.36 * heavyMix * open, S.now, 0.4);

    ramp(gate.gain, inside ? 1 : 0, S.now, S.tau < 0.05 ? S.tau : 0.03);
    const roofLevel = rain ** 1.2 * (1 - S.tunnel);
    for (const s of roof) {
      ramp(s.gain, 0.34 * roofLevel, S.now, 0.3);
      ramp(s.tone, 2600 + 2200 * rain, S.now, 0.5);
    }
    for (const s of glass) ramp(s.gain, 0.1 * rain ** 1.1 * (1 - S.tunnel), S.now, 0.3);

    const gust = 0.5 + 0.5 * Math.sin(S.now * 0.19) * Math.sin(S.now * 0.071 + 1.3);
    ramp(gustGain.gain, 0.2 * w.wind * (0.4 + 0.6 * gust) * open, S.now, 0.4);
    ramp(gustBody.frequency, 200 + 260 * gust * w.wind, S.now, 0.4);
    ramp(draughtGain.gain, inside ? 0.04 * w.wind + 0.06 * w.wind * gust * Math.min(1, S.v / 18) : 0, S.now, 0.4);
    ramp(howlGain.gain, inside ? 0.012 + 0.035 * w.wind * w.wind * gust : 0, S.now, 0.5);
    ramp(howl.frequency, 800 + 300 * gust, S.now, 0.5);

    // cama düşen damlalar (yalnızca vagonun içinde duyulur)
    if (S.dt > 0 && inside) {
      if (nextDrop < S.now - 0.5) nextDrop = S.now;
      if (nextTap < S.now - 0.5) nextTap = S.now;
      const dropRate = 0.5 + 6.5 * rain * (1 - S.tunnel);
      for (let k = 0; k < 4 && S.now >= nextDrop; k++) {
        oneShot(buffers.drops, S.now + 0.01 + random() * 0.04, (0.05 + random() * 0.09) * (0.4 + 0.6 * rain), random() * 1.6 - 0.8, 0.85 + random() * 0.35);
        nextDrop += -Math.log(1 - random() * 0.98) / dropRate;
      }
      const tapRate = 0.2 + 2.5 * rain * rain;
      for (let k = 0; k < 2 && S.now >= nextTap; k++) {
        oneShot(buffers.glassTaps, S.now + 0.01 + random() * 0.03, (0.06 + random() * 0.08) * rain, random() * 1.6 - 0.8, 0.9 + random() * 0.2);
        nextTap += -Math.log(1 - random() * 0.98) / tapRate;
      }
    }

    for (const strike of w.strikes) {
      if (strike.id <= lastStrike) continue;
      lastStrike = strike.id;
      if (w.time - strike.t < 1.5) rumble(strike, S);
    }
  }

  return { update };
}
