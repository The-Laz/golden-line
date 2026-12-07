// Yağmurlu havanın görünüşü: bulutlu gökyüzü ve şimşek parlaması.
// applyOvercast: lighting.apply'dan hemen sonra (ortam haritasına işlemesi sakıncasız, yavaş değişir).
// applyFlash: atmosphere.update'ten SONRA, yoksa PMREM yenilemesi parlamayı 3,5 sn boyunca haritaya pişirir.
import * as THREE from 'three/webgpu';

const FLASH = new THREE.Color(0.78, 0.85, 1.0);   // mavimsi beyaz (doğrusal)

export function applyOvercast(weather, { atmosphere, lighting }) {
  const o = weather.state.overcast;
  if (o < 0.002) return;
  const u = atmosphere.uniforms;
  u.cloudAmount.value = Math.min(0.96, u.cloudAmount.value + 0.42 * o);
  const dim = 1 - 0.22 * o;
  for (const c of [u.zenith, u.mid, u.horizonSun, u.horizonAway]) c.value.multiplyScalar(dim);
  u.glowStrength.value *= 1 - 0.55 * o;
  u.sunIntensity.value *= 1 - 0.4 * o;
  lighting.sun.intensity *= 1 - 0.4 * o;
}

export function applyFlash(weather, { atmosphere, lighting, scene }, inside = 0) {
  const f = weather.state.flash * (1 - inside);     // tünelin içinde şimşek görünmez
  if (f < 0.003) return;
  const u = atmosphere.uniforms;
  const k = Math.min(1, f * 0.7);
  for (const c of [u.zenith, u.mid, u.horizonSun, u.horizonAway, u.fogSun, u.fogAway, u.cloudLit, u.cloudShade]) c.value.lerp(FLASH, k);
  lighting.hemi.intensity += 2.4 * f;
  scene.environmentIntensity += 0.6 * f;
}
