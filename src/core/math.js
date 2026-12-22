/*
 * Чистые математические помощники. Никакого состояния сцены или DOM.
 */
(function (PGS) {
  'use strict';

  const M = PGS.CONFIG.MATH;

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Экспоненциальное сглаживание, независимое от частоты кадров.
  function damp(current, target, lambda, dt) {
    return lerp(current, target, 1 - Math.exp(-lambda * dt));
  }

  function sign(value) {
    return value > 0 ? 1 : value < 0 ? -1 : 0;
  }

  function wrapAngle(angle) {
    let result = angle;
    while (result > Math.PI) result -= M.TAU;
    while (result < -Math.PI) result += M.TAU;
    return result;
  }

  function lerpAngle(a, b, t) {
    return a + wrapAngle(b - a) * t;
  }

  function roundTo(value, precision) {
    return Math.round(value * precision) / precision;
  }

  function hash01(n) {
    const raw = Math.sin(n * M.HASH_MUL + M.HASH_ADD) * M.HASH_SCALE;
    return raw - Math.floor(raw);
  }

  // Детерминированный генератор для декора трассы: одинаковый при каждом запуске.
  class Rng {
    constructor(seed) {
      this.state = seed >>> 0;
    }

    next() {
      let t = (this.state = (this.state + M.RNG_INCREMENT) | 0);
      t = Math.imul(t ^ (t >>> M.RNG_SHIFT_A), t | 1);
      t ^= t + Math.imul(t ^ (t >>> M.RNG_SHIFT_B), t | 61);
      return ((t ^ (t >>> M.RNG_SHIFT_C)) >>> 0) / M.RNG_NORM;
    }

    range(min, max) {
      return min + (max - min) * this.next();
    }
  }

  /*
   * Кубический Эрмит для интерполяции позиции по (p, v) соседних снимков хоста:
   * учитывает скорость и убирает изломы линейной интерполяции при 20 Гц.
   */
  function hermite(p0, v0, p1, v1, dt, s) {
    const s2 = s * s;
    const s3 = s2 * s;
    const c2 = M.CUBIC_2;
    const c3 = M.CUBIC_3;
    const h00 = c2 * s3 - c3 * s2 + 1;
    const h10 = s3 - c2 * s2 + s;
    const h01 = -c2 * s3 + c3 * s2;
    const h11 = s3 - s2;
    return h00 * p0 + h10 * dt * v0 + h01 * p1 + h11 * dt * v1;
  }

  PGS.MathUtil = Object.freeze({
    clamp,
    lerp,
    damp,
    sign,
    wrapAngle,
    lerpAngle,
    roundTo,
    hash01,
    hermite,
    Rng
  });
})(window.PGS = window.PGS || {});
