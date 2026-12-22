/*
 * Процедурные PBR-материалы и текстуры (без внешних ассетов).
 * Один экземпляр MaterialLibrary разделяется всеми машинами и сценой.
 */
(function (PGS) {
  'use strict';

  const CONFIG = PGS.CONFIG;
  const RENDER = CONFIG.RENDER;
  const MATH = CONFIG.MATH;
  const GLOW_DEFAULTS = Object.freeze({ HEADLIGHT_IDLE: 2.1, TAIL_IDLE: 0.22, BLOB_OPACITY: 0.62 });

  // Параметры генерации процедурных текстур (не логика геймплея).
  const TEX = Object.freeze({
    ROAD_BASE: '#9ba7b6',
    ROAD_DARK: 'rgba(42, 57, 78, 0.36)',
    ROAD_LIGHT: 'rgba(238, 244, 250, 0.2)',
    ROAD_RUTS: Object.freeze([0.25, 0.41, 0.59, 0.75]),
    ROAD_RUT_WIDTH: 0.052,
    ROAD_RUT_ALPHA: 0.46,
    ROAD_NOISE_COUNT: 4200,
    ROAD_NOISE_MIN: 1,
    ROAD_NOISE_MAX: 3.4,
    ROAD_SPARKLE_COUNT: 460,
    ROAD_ROUGHNESS_BASE: '#e8e8e8',
    ROAD_ROUGHNESS_RUT: '#888888',
    SNOW_BASE: '#dde6ee',
    SNOW_SHADOW: 'rgba(112, 134, 160, 0.22)',
    SNOW_LIGHT: 'rgba(255, 255, 255, 0.5)',
    SNOW_NOISE_COUNT: 3400,
    SNOW_SPARKLE_COUNT: 500,
    SKY_TOP: '#132134',
    SKY_MID: '#395675',
    SKY_LOW: '#96a9bd',
    SKY_HORIZON: '#e6b78c',
    SKY_GROUND_NEAR: '#c7d2de',
    SKY_GROUND_FAR: '#78899c',
    SKY_CLOUD: 'rgba(228, 236, 244, 0.12)',
    SKY_CLOUD_COUNT: 18,
    SKY_FOREST: 'rgba(22, 38, 49, 0.9)',
    SKY_FOREST_FAR: 'rgba(37, 55, 68, 0.55)',
    SKY_FOREST_BASE_Y: 0.512,
    SKY_FOREST_HEIGHT: 0.045,
    SKY_SUN_Y: 0.38,
    SKY_SUN_CORE_RADIUS: 0.022,
    SKY_SUN_HALO_RADIUS: 0.24,
    CHECKER_SIZE: 256,
    CHECKER_COLS: 12,
    CHECKER_ROWS: 3,
    CHECKER_A: '#eef2f5',
    CHECKER_B: '#1d2530',
    BLOB_SIZE: 128,
    PARTICLE_SIZE: RENDER.TEX_PARTICLE_SIZE,
    ROUNDEL_SIZE: 128,
    BANNER_FONT: '800 72px "Russo One", Arial, sans-serif',
    BANNER_SUB_FONT: '700 26px "PT Sans", Arial, sans-serif',
    SKID_VERTEX: [
      'attribute float aAlpha;',
      'varying float vAlpha;',
      'void main() {',
      '  vAlpha = aAlpha;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}'
    ].join('\n'),
    SKID_FRAGMENT: [
      'uniform vec3 uColor;',
      'varying float vAlpha;',
      'void main() {',
      '  gl_FragColor = vec4(uColor, vAlpha);',
      '}'
    ].join('\n')
  });

  function makeCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return { canvas, ctx: canvas.getContext('2d') };
  }

  function canvasTexture(canvas, options) {
    const opts = options || {};
    const texture = new THREE.CanvasTexture(canvas);
    if (opts.srgb !== false) texture.encoding = THREE.sRGBEncoding;
    texture.wrapS = opts.wrapS || THREE.ClampToEdgeWrapping;
    texture.wrapT = opts.wrapT || THREE.ClampToEdgeWrapping;
    if (opts.repeatX != null || opts.repeatY != null) {
      texture.repeat.set(opts.repeatX == null ? 1 : opts.repeatX, opts.repeatY == null ? 1 : opts.repeatY);
    }
    texture.needsUpdate = true;
    return texture;
  }

  function createRoadTextures() {
    const size = RENDER.TEX_ROAD_SIZE;
    const albedo = makeCanvas(size, size);
    const rough = makeCanvas(size, size);
    const ctx = albedo.ctx;
    const rctx = rough.ctx;
    const rng = new PGS.MathUtil.Rng(CONFIG.TRACK.SEED);
    ctx.fillStyle = TEX.ROAD_BASE;
    ctx.fillRect(0, 0, size, size);
    rctx.fillStyle = TEX.ROAD_ROUGHNESS_BASE;
    rctx.fillRect(0, 0, size, size);

    for (let r = 0; r < TEX.ROAD_RUTS.length; r += 1) {
      drawRut(ctx, rctx, size, TEX.ROAD_RUTS[r], rng);
    }
    drawSnowGrain(ctx, size, rng);
    return {
      map: canvasTexture(albedo.canvas, { wrapT: THREE.RepeatWrapping }),
      roughnessMap: canvasTexture(rough.canvas, { srgb: false, wrapT: THREE.RepeatWrapping })
    };
  }

  function drawRut(ctx, rctx, size, u, rng) {
    const width = size * TEX.ROAD_RUT_WIDTH;
    const baseX = size * u;
    ctx.lineCap = 'round';
    rctx.lineCap = 'round';
    for (let pass = 0; pass < 3; pass += 1) {
      const offset = (pass - 1) * width * 0.34;
      const factor = 1 - pass * 0.2;
      ctx.strokeStyle = TEX.ROAD_DARK;
      ctx.globalAlpha = TEX.ROAD_RUT_ALPHA * factor;
      ctx.lineWidth = width * factor;
      traceRutPath(ctx, baseX + offset, size, rng);
      ctx.stroke();
      rctx.strokeStyle = TEX.ROAD_ROUGHNESS_RUT;
      rctx.globalAlpha = 0.8;
      rctx.lineWidth = width * factor;
      traceRutPath(rctx, baseX + offset, size, rng);
      rctx.stroke();
    }
    ctx.globalAlpha = 1;
    rctx.globalAlpha = 1;
  }

  function traceRutPath(ctx, x, size, rng) {
    ctx.beginPath();
    ctx.moveTo(x, -size * 0.05);
    for (let y = 0; y <= size + size * 0.05; y += size * 0.125) {
      const wobble = (rng.next() - MATH.HALF) * size * 0.022;
      ctx.lineTo(x + wobble, y);
    }
    ctx.stroke();
  }

  function drawSnowGrain(ctx, size, rng) {
    for (let i = 0; i < TEX.ROAD_NOISE_COUNT; i += 1) {
      const radius = TEX.ROAD_NOISE_MIN + rng.next() * (TEX.ROAD_NOISE_MAX - TEX.ROAD_NOISE_MIN);
      ctx.fillStyle = rng.next() > MATH.HALF ? TEX.ROAD_LIGHT : TEX.ROAD_DARK;
      ctx.beginPath();
      ctx.arc(rng.next() * size, rng.next() * size, radius, 0, MATH.TAU);
      ctx.fill();
    }
    for (let i = 0; i < TEX.ROAD_SPARKLE_COUNT; i += 1) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.25 + rng.next() * 0.55).toFixed(2) + ')';
      ctx.fillRect(rng.next() * size, rng.next() * size, 1.4, 1.4);
    }
  }

  function createSnowTexture() {
    const size = RENDER.TEX_SNOW_SIZE;
    const snow = makeCanvas(size, size);
    const ctx = snow.ctx;
    const rng = new PGS.MathUtil.Rng(CONFIG.TRACK.SEED + MATH.HASH_SALT_C);
    ctx.fillStyle = TEX.SNOW_BASE;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < TEX.SNOW_NOISE_COUNT; i += 1) {
      const light = rng.next() > MATH.HALF;
      ctx.fillStyle = light ? TEX.SNOW_LIGHT : TEX.SNOW_SHADOW;
      const w = 2 + rng.next() * 14;
      ctx.beginPath();
      ctx.ellipse(rng.next() * size, rng.next() * size, w, w * 0.35, rng.next() * MATH.TAU, 0, MATH.TAU);
      ctx.fill();
    }
    for (let i = 0; i < TEX.SNOW_SPARKLE_COUNT; i += 1) {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(rng.next() * size, rng.next() * size, 1.5, 1.5);
    }
    return canvasTexture(snow.canvas, {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping
    });
  }

  function createSkyTexture() {
    const w = RENDER.TEX_SKY_WIDTH;
    const h = RENDER.TEX_SKY_HEIGHT;
    const sky = makeCanvas(w, h);
    const ctx = sky.ctx;
    const horizon = h * TEX.SKY_FOREST_BASE_Y;
    drawSkyGradient(ctx, w, h, horizon);
    drawSunGlow(ctx, w, h, horizon);
    drawClouds(ctx, w, h, horizon);
    drawForestSilhouette(ctx, w, h, horizon);
    return canvasTexture(sky.canvas);
  }

  function drawSkyGradient(ctx, w, h, horizon) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, TEX.SKY_TOP);
    grad.addColorStop(horizon / h * 0.55, TEX.SKY_MID);
    grad.addColorStop(horizon / h * 0.9, TEX.SKY_LOW);
    grad.addColorStop(horizon / h, TEX.SKY_HORIZON);
    grad.addColorStop(horizon / h + 0.01, TEX.SKY_GROUND_NEAR);
    grad.addColorStop(1, TEX.SKY_GROUND_FAR);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  function drawSunGlow(ctx, w, h, horizon) {
    const cx = w * MATH.HALF;
    const cy = h * TEX.SKY_SUN_Y;
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * TEX.SKY_SUN_HALO_RADIUS);
    halo.addColorStop(0, 'rgba(255, 246, 228, 0.98)');
    halo.addColorStop(0.08, 'rgba(255, 221, 176, 0.92)');
    halo.addColorStop(0.35, 'rgba(255, 183, 124, 0.38)');
    halo.addColorStop(1, 'rgba(255, 160, 100, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.55);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, w * TEX.SKY_SUN_HALO_RADIUS, 0, MATH.TAU);
    ctx.fill();
    ctx.restore();
    const haze = ctx.createLinearGradient(0, horizon - h * 0.16, 0, horizon + h * 0.02);
    haze.addColorStop(0, 'rgba(255, 197, 146, 0)');
    haze.addColorStop(1, 'rgba(255, 198, 148, 0.38)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon - h * 0.16, w, h * 0.18);
  }

  function drawClouds(ctx, w, h, horizon) {
    const rng = new PGS.MathUtil.Rng(CONFIG.TRACK.SEED + MATH.HASH_SALT_D);
    for (let i = 0; i < TEX.SKY_CLOUD_COUNT; i += 1) {
      const cx = rng.next() * w;
      const cy = h * 0.08 + rng.next() * h * 0.26;
      const rx = w * (0.07 + rng.next() * 0.16);
      const ry = h * (0.012 + rng.next() * 0.03);
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
      grad.addColorStop(0, TEX.SKY_CLOUD);
      grad.addColorStop(1, 'rgba(236, 242, 248, 0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rx, 0, MATH.TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawForestSilhouette(ctx, w, h, horizon) {
    const rng = new PGS.MathUtil.Rng(CONFIG.TRACK.SEED + MATH.HASH_SALT_B);
    drawForestBand(ctx, w, h, horizon, rng, TEX.SKY_FOREST_FAR, TEX.SKY_FOREST_HEIGHT * 0.72, 0.0045, 1);
    drawForestBand(ctx, w, h, horizon + 1, rng, TEX.SKY_FOREST, TEX.SKY_FOREST_HEIGHT, 0.0035, 0.6);
    const baseGrad = ctx.createLinearGradient(0, horizon, 0, horizon + h * 0.1);
    baseGrad.addColorStop(0, 'rgba(224, 232, 240, 0.4)');
    baseGrad.addColorStop(1, 'rgba(224, 232, 240, 0)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, horizon, w, h * 0.1);
  }

  function drawForestBand(ctx, w, h, horizon, rng, color, height, step, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, horizon + 2);
    const count = Math.ceil(w / (w * step));
    for (let i = 0; i <= count; i += 1) {
      const x = (i / count) * w;
      const treeH = height * (0.45 + rng.next() * 0.85);
      ctx.lineTo(x + w * step * 0.15, horizon - h * treeH * 0.35);
      ctx.lineTo(x + w * step * 0.5, horizon - h * treeH);
      ctx.lineTo(x + w * step * 0.85, horizon - h * treeH * 0.35);
      ctx.lineTo(x + w * step, horizon + 2);
    }
    ctx.lineTo(w, horizon + h);
    ctx.lineTo(0, horizon + h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function createCheckerTexture() {
    const size = TEX.CHECKER_SIZE;
    const checker = makeCanvas(size, size);
    const ctx = checker.ctx;
    const cw = size / TEX.CHECKER_COLS;
    const ch = size / TEX.CHECKER_ROWS;
    for (let r = 0; r < TEX.CHECKER_ROWS; r += 1) {
      for (let c = 0; c < TEX.CHECKER_COLS; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? TEX.CHECKER_A : TEX.CHECKER_B;
        ctx.fillRect(c * cw, r * ch, cw, ch);
      }
    }
    return canvasTexture(checker.canvas);
  }

  function createSoftParticleTexture() {
    const size = TEX.PARTICLE_SIZE;
    const particle = makeCanvas(size, size);
    const ctx = particle.ctx;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return canvasTexture(particle.canvas, { srgb: false });
  }

  function createBlobShadowTexture() {
    const size = TEX.BLOB_SIZE;
    const blob = makeCanvas(size, size);
    const ctx = blob.ctx;
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(4, 8, 14, 0.95)');
    grad.addColorStop(0.55, 'rgba(4, 8, 14, 0.55)');
    grad.addColorStop(1, 'rgba(4, 8, 14, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return canvasTexture(blob.canvas, { srgb: false });
  }

  function createRoundelTexture() {
    const size = TEX.ROUNDEL_SIZE;
    const roundel = makeCanvas(size, size);
    const ctx = roundel.ctx;
    const c = size / 2;
    ctx.fillStyle = '#0b0d10';
    ctx.beginPath();
    ctx.arc(c, c, c * 0.96, 0, MATH.TAU);
    ctx.fill();
    ctx.strokeStyle = '#c9d0d6';
    ctx.lineWidth = size * 0.04;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.9, 0, MATH.TAU);
    ctx.stroke();
    const colors = ['#1d8ad8', '#f4f6f8', '#1d8ad8', '#f4f6f8'];
    for (let q = 0; q < colors.length; q += 1) {
      ctx.fillStyle = colors[q];
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.arc(c, c, c * 0.68, q * Math.PI * MATH.HALF, (q + 1) * Math.PI * MATH.HALF);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#d5dbe0';
    ctx.lineWidth = size * 0.025;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.69, 0, MATH.TAU);
    ctx.stroke();
    return canvasTexture(roundel.canvas);
  }

  function createBannerTexture(text, accent) {
    const w = RENDER.TEX_BANNER_WIDTH;
    const h = RENDER.TEX_BANNER_HEIGHT;
    const banner = makeCanvas(w, h);
    const ctx = banner.ctx;
    ctx.fillStyle = 'rgba(8, 13, 20, 0.94)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, w, h * 0.09);
    ctx.fillRect(0, h * 0.9, w, h * 0.1);
    ctx.fillStyle = '#f6f3ec';
    ctx.font = TEX.BANNER_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h * 0.52);
    return canvasTexture(banner.canvas);
  }

  function createNameTagTexture(name) {
    const w = RENDER.TEX_NAMETAG_WIDTH;
    const h = RENDER.TEX_NAMETAG_HEIGHT;
    const tag = makeCanvas(w, h);
    const ctx = tag.ctx;
    ctx.fillStyle = RENDER.NAMETAG_BG;
    ctx.beginPath();
    const radius = h * 0.28;
    const x = w * 0.04;
    const y = h * 0.14;
    const rw = w * 0.92;
    const rh = h * 0.72;
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + rw - radius, y);
    ctx.quadraticCurveTo(x + rw, y, x + rw, y + radius);
    ctx.lineTo(x + rw, y + rh - radius);
    ctx.quadraticCurveTo(x + rw, y + rh, x + rw - radius, y + rh);
    ctx.lineTo(x + radius, y + rh);
    ctx.quadraticCurveTo(x, y + rh, x, y + rh - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = RENDER.NAMETAG_INK;
    ctx.font = '700 ' + RENDER.NAMETAG_FONT_SIZE + 'px "PT Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, w / 2, h * 0.52, rw * 0.86);
    return canvasTexture(tag.canvas);
  }

  class MaterialLibrary {
    constructor() {
      this.cache = new Map();
      this.textures = {
        road: createRoadTextures(),
        snow: createSnowTexture(),
        sky: createSkyTexture(),
        checker: createCheckerTexture(),
        particle: createSoftParticleTexture(),
        blob: createBlobShadowTexture(),
        roundel: createRoundelTexture()
      };
      this._buildBaseMaterials();
    }

    _cached(key, factory) {
      if (!this.cache.has(key)) this.cache.set(key, factory());
      return this.cache.get(key);
    }

    _buildBaseMaterials() {
      const snowGroundTex = this.textures.snow.clone();
      snowGroundTex.needsUpdate = true;
      snowGroundTex.wrapS = THREE.RepeatWrapping;
      snowGroundTex.wrapT = THREE.RepeatWrapping;
      snowGroundTex.repeat.set(
        CONFIG.TRACK.GROUND_PLANE_SIZE / CONFIG.TRACK.ROAD_TILE_LENGTH,
        CONFIG.TRACK.GROUND_PLANE_SIZE / CONFIG.TRACK.ROAD_TILE_LENGTH
      );

      this.mats = {
        road: new THREE.MeshStandardMaterial({
          map: this.textures.road.map,
          roughnessMap: this.textures.road.roughnessMap,
          roughness: 1,
          metalness: 0.02,
          envMapIntensity: 0.3
        }),
        shoulder: new THREE.MeshStandardMaterial({
          map: this.textures.snow,
          color: 0xffffff,
          roughness: 0.92,
          metalness: 0,
          envMapIntensity: 0.3
        }),
        ground: new THREE.MeshStandardMaterial({
          map: snowGroundTex,
          color: 0xf3f7fb,
          roughness: 0.94,
          metalness: 0,
          envMapIntensity: 0.25
        }),
        ice: new THREE.MeshPhysicalMaterial({
          color: 0xa6d2ee,
          roughness: 0.06,
          metalness: 0.08,
          clearcoat: 1,
          clearcoatRoughness: 0.04,
          transparent: true,
          opacity: 0.6,
          envMapIntensity: 1.5,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1
        }),
        glass: new THREE.MeshPhysicalMaterial({
          color: 0x0a131d,
          metalness: 0.35,
          roughness: 0.06,
          clearcoat: 1,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.6
        }),
        chrome: new THREE.MeshStandardMaterial({
          color: 0xdde4ea,
          metalness: 1,
          roughness: 0.16,
          envMapIntensity: 1.35
        }),
        trim: new THREE.MeshStandardMaterial({
          color: 0x1b1f24,
          metalness: 0.25,
          roughness: 0.56,
          envMapIntensity: 0.75
        }),
        trimSoft: new THREE.MeshStandardMaterial({
          color: 0x13161a,
          metalness: 0.05,
          roughness: 0.82,
          envMapIntensity: 0.4
        }),
        rubber: new THREE.MeshStandardMaterial({
          color: 0x0f1114,
          metalness: 0,
          roughness: 0.93,
          envMapIntensity: 0.25
        }),
        rim: new THREE.MeshStandardMaterial({
          color: 0xb8c0c8,
          metalness: 0.92,
          roughness: 0.27,
          envMapIntensity: 1.2
        }),
        headlight: new THREE.MeshStandardMaterial({
          color: 0xfff1d4,
          emissive: 0xffd7a0,
          emissiveIntensity: GLOW_DEFAULTS.HEADLIGHT_IDLE,
          roughness: 0.16,
          metalness: 0.1
        }),
        indicator: new THREE.MeshStandardMaterial({
          color: 0xff8a1f,
          emissive: 0xff6b00,
          emissiveIntensity: 0.75,
          roughness: 0.3
        }),
        tailBase: new THREE.MeshStandardMaterial({
          color: 0x7a0d10,
          emissive: 0xff140c,
          emissiveIntensity: GLOW_DEFAULTS.TAIL_IDLE,
          roughness: 0.24,
          metalness: 0.1
        }),
        amber: new THREE.MeshStandardMaterial({
          color: 0xd98b1e,
          emissive: 0xff7a00,
          emissiveIntensity: 0.25,
          roughness: 0.32
        }),
        reverseLamp: new THREE.MeshStandardMaterial({
          color: 0xe9edf0,
          roughness: 0.3
        }),
        plate: new THREE.MeshStandardMaterial({
          color: 0xf1f2ec,
          roughness: 0.55,
          metalness: 0.05
        }),
        pine: new THREE.MeshStandardMaterial({
          color: 0x1a322b,
          roughness: 0.9,
          metalness: 0,
          flatShading: true,
          envMapIntensity: 0.22
        }),
        treeSnow: new THREE.MeshStandardMaterial({
          color: 0xdde7f0,
          roughness: 0.92,
          metalness: 0,
          flatShading: true,
          envMapIntensity: 0.28
        }),
        trunk: new THREE.MeshStandardMaterial({
          color: 0x3a2b23,
          roughness: 0.96,
          metalness: 0
        }),
        pole: new THREE.MeshStandardMaterial({
          color: 0x5b4e43,
          roughness: 0.9,
          metalness: 0.05
        }),
        reflector: new THREE.MeshStandardMaterial({
          color: 0xff6b3a,
          emissive: 0xff5522,
          emissiveIntensity: 1.5,
          roughness: 0.38
        }),
        gold: new THREE.MeshStandardMaterial({
          color: 0xcaa25a,
          metalness: 0.8,
          roughness: 0.34,
          envMapIntensity: 1.1
        }),
        gateMetal: new THREE.MeshStandardMaterial({
          color: 0x2a3138,
          metalness: 0.65,
          roughness: 0.42,
          envMapIntensity: 0.8
        })
      };
      this.mats.particle = new THREE.PointsMaterial({
        map: this.textures.particle,
        transparent: true,
        depthWrite: false,
        size: RENDER.SNOW_SIZE,
        opacity: RENDER.SNOW_OPACITY,
        color: 0xffffff,
        sizeAttenuation: true
      });
      this.mats.spray = new THREE.PointsMaterial({
        map: this.textures.particle,
        transparent: true,
        depthWrite: false,
        size: RENDER.SPRAY_SIZE,
        opacity: RENDER.SPRAY_OPACITY,
        color: 0xf1f6fb,
        sizeAttenuation: true
      });
      this.mats.skid = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(RENDER.SKID_COLOR) } },
        vertexShader: TEX.SKID_VERTEX,
        fragmentShader: TEX.SKID_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      });
    }

    paint(hex) {
      return this._cached('paint:' + hex, () => new THREE.MeshPhysicalMaterial({
        color: hex,
        metalness: 0.55,
        roughness: 0.27,
        clearcoat: 0.65,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.15
      }));
    }

    tailClone() {
      return this.mats.tailBase.clone();
    }

    blobShadowMaterial() {
      return this._cached('blob', () => new THREE.MeshBasicMaterial({
        map: this.textures.blob,
        transparent: true,
        opacity: GLOW_DEFAULTS.BLOB_OPACITY,
        depthWrite: false,
        color: 0x000000
      }));
    }

    glowMaterial() {
      return this._cached('glow', () => new THREE.SpriteMaterial({
        map: this.textures.particle,
        color: 0xffd9a8,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      }));
    }

    finishStripMaterial() {
      return this._cached('finishStrip', () => new THREE.MeshStandardMaterial({
        map: this.textures.checker,
        roughness: 0.62,
        metalness: 0.02,
        envMapIntensity: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      }));
    }

    bannerMaterial(text, accent) {
      const key = 'banner:' + text + ':' + accent;
      return this._cached(key, () => new THREE.MeshBasicMaterial({
        map: createBannerTexture(text, accent),
        side: THREE.DoubleSide,
        toneMapped: false,
        transparent: false
      }));
    }

    roundelMaterial() {
      return this._cached('roundel', () => new THREE.MeshBasicMaterial({
        map: this.textures.roundel,
        transparent: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      }));
    }

    nameTagMaterial(name) {
      return this._cached('nameTag:' + name, () => new THREE.SpriteMaterial({
        map: createNameTagTexture(name),
        transparent: true,
        depthWrite: false,
        toneMapped: false
      }));
    }

    setAnisotropy(maxAnisotropy) {
      const limit = Math.min(maxAnisotropy, RENDER.ANISOTROPY_MAX);
      this.textures.road.map.anisotropy = limit;
      this.textures.road.roughnessMap.anisotropy = limit;
      this.textures.snow.anisotropy = limit;
      this.textures.checker.anisotropy = limit;
    }
  }

  PGS.MaterialLibrary = MaterialLibrary;
  PGS.MaterialTextures = {
    createNameTagTexture,
    createBannerTexture
  };
})(window.PGS = window.PGS || {});
