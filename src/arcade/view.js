/*
 * Рендер «Поездки по Пятижопску»: реалистичная зимняя дорога с PBR-текстурами,
 * дома с процедурными фасадами, магазины, ели, фонари, отбойники, эстакады,
 * погода и синхронизация транспорта/сущностей с симуляцией.
 */
(function (PGS) {
  'use strict';

  const CFG = PGS.ARCADE_CONFIG;
  const V = PGS.ARCADE_VEHICLES;
  const P = CFG.PLAYER;
  const E = CFG.ENTITIES;
  const RENDER = PGS.CONFIG.RENDER;
  const U = PGS.MathUtil;
  const M = PGS.CONFIG.MATH;
  const TEX_DATA = PGS.ARCADE_TEXTURES || {};

  const MAP = Object.freeze({
    ROAD_WIDTH: 16,
    ROAD_LENGTH: 560,
    ROAD_CENTER_Z: -200,
    ROAD_TILE_WINTER: 4.6,
    ROAD_TILE_DRY: 4.2,
    GROUND_W: 560,
    GROUND_L: 660,
    GROUND_CENTER_X: 30,
    GROUND_CENTER_Z: -190,
    GROUND_TILE: 6.5,
    SIDEWALK_LEFT_W: 4.6,
    SIDEWALK_LEFT_CENTER_X: -10.65,
    SIDEWALK_RIGHT_W: 1.9,
    SIDEWALK_RIGHT_CENTER_X: 9.45,
    SIDEWALK_TILE: 3.2,
    CURB_X: 8.2,
    CURB_W: 0.38,
    CURB_H: 0.22,
    GUARD_X: 10.55,
    GUARD_POST_STEP: 5.5,
    GUARD_POST_SIZE: 0.12,
    GUARD_POST_H: 0.9,
    GUARD_RAIL_H: 0.22,
    BUILDING_FRONT_X: -12.9,
    BAY_WIDTH: 3.2,
    FLOOR_HEIGHT: 3.1,
    BUILDING_MIN_H: 9.2,
    BUILDING_MAX_H: 25.5,
    BUILDING_MIN_W: 8.2,
    BUILDING_MAX_W: 13.5,
    BUILDING_MIN_D: 8.5,
    BUILDING_MAX_D: 15,
    BUILDING_GAP_Z: 0.7,
    ROOF_THICKNESS: 0.35,
    ROOF_SNOW_THICKNESS: 0.2,
    SHOP_WIDTH_MIN: 4,
    SHOP_WIDTH_MAX: 7,
    SHOP_HEIGHT: 2.35,
    SHOP_Y: 1.55,
    AWNING_Y: 3.02,
    AWNING_DEPTH: 0.95,
    SIGN_Y: 3.55,
    SIGN_HEIGHT: 0.72,
    LAMP_X_LEFT: -8.95,
    LAMP_X_RIGHT: 10.15,
    LAMP_ARM: 2.35,
    LAMP_POLE_H: 8.3,
    LAMP_HEAD_Y: 8.05,
    LAMP_SPRITE_SCALE: 1.35,
    SPRITE_OPACITY: 0.34,
    SKYLINE_RIGHT_X_MIN: 58,
    SKYLINE_RIGHT_X_MAX: 96,
    SKYLINE_LEFT_X_MIN: -74,
    SKYLINE_LEFT_X_MAX: -44,
    SKYLINE_RIGHT_COUNT: 6,
    SKYLINE_LEFT_COUNT: 4,
    TREES_RIGHT_COUNT: 7,
    TREES_LEFT_COUNT: 2,
    TREE_X_MIN: 13.8,
    TREE_X_MAX: 37,
    TREE_BEHIND_MIN_X: -30,
    TREE_BEHIND_MAX_X: -18,
    TREE_Z_SPREAD: 42,
    TREE_MIN_SCALE: 0.85,
    TREE_MAX_SCALE: 1.55,
    GANTRY_CHUNKS: Object.freeze([0, 3]),
    GANTRY_Z: -21.5,
    GANTRY_POST_X: 9.6,
    GANTRY_BEAM_Y: 6.45,
    GANTRY_POST_W: 0.28,
    GANTRY_SIGN_Y: 6.05,
    GANTRY_SIGN_Z: 0.18,
    DASH_XS: Object.freeze([-4, 0, 4]),
    DASH_LENGTH: 3.6,
    DASH_WIDTH: 0.15,
    DASH_Y: 0.022,
    EDGE_LINE_X: 7.65,
    EDGE_LINE_W: 0.13,
    RAIN_DROPS: 600,
    RAIN_POOLS: 14,
    STUDIO_BG: 0xcfe0ee,
    SCENERY_LENGTH: 220,
    SCENERY_WRAP_Z: 15,
    SCENERY_ROWS: 20,
    ROWS_PER_CHUNK: 4
  });

  const SCENERY_ROW_STEP = 11;
  const FACADE_STYLES = Object.freeze([
    { key: 'brick', bg: '#8a5a48', trim: '#d8cfc2', frame: '#ece6da', seed: 11, brick: true },
    { key: 'panel', bg: '#9aa4ac', trim: '#c3cbd1', frame: '#e8ecef', seed: 23, panel: true },
    { key: 'plaster', bg: '#c7b18d', trim: '#e8dfcf', frame: '#4a4138', seed: 37 },
    { key: 'modern', bg: '#53606d', trim: '#7e8b96', frame: '#262d35', seed: 51, modern: true }
  ]);
  const SHOP_SIGNS = Object.freeze([
    { text: 'ШАУРМА 24', bg: '#9f2b1e', fg: '#fff3dc' },
    { text: 'ПРОДУКТЫ', bg: '#1f5d3a', fg: '#f4f1e4' },
    { text: 'АПТЕКА', bg: '#1b5d7a', fg: '#f4f1e4' },
    { text: 'ЦВЕТЫ', bg: '#7a2a5e', fg: '#ffe9f4' },
    { text: 'АВТОЗАПЧАСТИ', bg: '#2b3340', fg: '#ffcf7a' }
  ]);

  function createCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return { canvas, ctx: canvas.getContext('2d') };
  }

  function hash(index, salt) {
    return U.hash01(index * M.HASH_SALT_A + salt * M.HASH_SALT_B + MAP.BUILDING_FRONT_X * -7);
  }

  class ArcadeView {
    constructor(canvas, materials) {
      this.canvas = canvas;
      this.lib = materials;
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = RENDER.TONE_EXPOSURE;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(56, 1, 0.1, 520);
      this.env = new PGS.Environment(this.scene, this.renderer, this.lib);
      this.models = new PGS.ArcadeModels(this.lib);
      this.planeGeo = new THREE.PlaneGeometry(1, 1);
      this.worldGroup = new THREE.Group();
      this.scene.add(this.worldGroup);
      this.scenery = [];
      this.entityMeshes = new Map();
      this.playerCars = new Map();
      this.seasonKey = null;
      this.playerVehicleId = null;
      this.lastWet = false;
      this.lastD = 0;
      this.rain = null;
      this.cameraTime = 0;
      this.tx = {};
      this.staticRoot = new THREE.Group();
      this.worldGroup.add(this.staticRoot);
      this.materialCache = new Map();
      this.nameTagMats = new Map();
      this.txReady = this._loadTextures();
      this.ready = Promise.all([this.models.ready, this.txReady]).then(() => true);
      this._initProceduralMaterials();
      this.resize();
      this._onResize = () => this.resize();
      window.addEventListener('resize', this._onResize);
    }

    resize() {
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.fov = this.camera.aspect < 1 ? 72 : 55;
      this.camera.updateProjectionMatrix();
    }

    _loadTextures() {
      const loader = new THREE.TextureLoader();
      const keys = Object.keys(TEX_DATA);
      if (!keys.length) return Promise.resolve({});
      const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      const jobs = keys.map((key) => new Promise((resolve) => {
        loader.load(TEX_DATA[key], (texture) => {
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = maxAniso;
          if (key.indexOf('Color') !== -1) texture.encoding = THREE.sRGBEncoding;
          texture.needsUpdate = true;
          resolve([key, texture]);
        }, undefined, () => resolve([key, null]));
      }));
      return Promise.all(jobs).then((entries) => {
        const out = {};
        for (let i = 0; i < entries.length; i += 1) out[entries[i][0]] = entries[i][1];
        this.tx = out;
        return out;
      });
    }

    _season() {
      return CFG.SEASONS[this.seasonKey] || CFG.SEASONS[CFG.DEFAULT_SEASON];
    }

    // ---------- Процедурные материалы карты ----------

    _initProceduralMaterials() {
      this.pm = {
        curb: new THREE.MeshStandardMaterial({ color: 0x7f8790, roughness: 0.82, metalness: 0.05 }),
        roof: new THREE.MeshStandardMaterial({ color: 0x343a42, roughness: 0.78, metalness: 0.12 }),
        snowCap: new THREE.MeshStandardMaterial({ color: 0xe8eef5, roughness: 0.93, metalness: 0 }),
        white: new THREE.MeshStandardMaterial({ color: 0xe9e7df, roughness: 0.62, metalness: 0.02 }),
        guard: new THREE.MeshStandardMaterial({ color: 0x9aa2aa, roughness: 0.38, metalness: 0.72, envMapIntensity: 1.0 }),
        pole: new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.55, metalness: 0.5 }),
        lamp: new THREE.MeshStandardMaterial({ color: 0xfff0cf, emissive: 0xffd39a, emissiveIntensity: 2.6, roughness: 0.2 }),
        pine: new THREE.MeshStandardMaterial({ color: 0x1c372f, roughness: 0.9, metalness: 0, flatShading: true, envMapIntensity: 0.22 }),
        pineSnow: new THREE.MeshStandardMaterial({ color: 0xe2eaf2, roughness: 0.93, metalness: 0, flatShading: true, envMapIntensity: 0.25 }),
        trunk: new THREE.MeshStandardMaterial({ color: 0x3c2c23, roughness: 0.95, metalness: 0 }),
        plinth: new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.85, metalness: 0.04 }),
        skylineNear: new THREE.MeshBasicMaterial({ color: 0x7c8b9b, fog: true }),
        skylineFar: new THREE.MeshBasicMaterial({ color: 0xa4b2c0, fog: true }),
        awningRed: new THREE.MeshStandardMaterial({ color: 0x8f2d24, roughness: 0.7 }),
        awningGreen: new THREE.MeshStandardMaterial({ color: 0x235a3b, roughness: 0.7 }),
        awningBlue: new THREE.MeshStandardMaterial({ color: 0x254a72, roughness: 0.7 }),
        shopWarm: new THREE.MeshBasicMaterial({ color: 0xffc978, toneMapped: false })
      };
    }

    _makeCanvasTexture(canvas, options) {
      const opts = options || {};
      const texture = new THREE.CanvasTexture(canvas);
      texture.encoding = THREE.sRGBEncoding;
      texture.wrapS = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      texture.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      return texture;
    }

    _createFacadeMaterial(style) {
      const canvas = createCanvas(256, 256);
      const ctx = canvas.ctx;
      ctx.fillStyle = style.bg;
      ctx.fillRect(0, 0, 256, 256);
      this._paintFacadeWall(ctx, style);
      const rng = new U.Rng(style.seed * 97 + 13);
      for (let floor = 0; floor < 2; floor += 1) {
        for (let bay = 0; bay < 2; bay += 1) {
          this._paintFacadeWindow(ctx, style, bay, floor, rng, bay + floor * 2);
        }
      }
      this._paintFacadeWeathering(ctx, rng);
      const texture = this._makeCanvasTexture(canvas.canvas, { repeat: true });
      return new THREE.MeshStandardMaterial({
        map: texture,
        roughness: style.modern ? 0.48 : 0.86,
        metalness: style.modern ? 0.22 : 0.03,
        envMapIntensity: style.modern ? 0.55 : 0.22
      });
    }

    _paintFacadeWall(ctx, style) {
      const rng = new U.Rng(style.seed);
      if (style.brick) {
        ctx.strokeStyle = 'rgba(40, 24, 18, 0.25)';
        ctx.lineWidth = 1;
        for (let row = 0; row < 32; row += 1) {
          const y = row * 8;
          ctx.beginPath();
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(256, y + 0.5);
          ctx.stroke();
          for (let col = 0; col < 8; col += 1) {
            const x = col * 32 + (row % 2 ? 16 : 0);
            ctx.beginPath();
            ctx.moveTo(x + 0.5, y);
            ctx.lineTo(x + 0.5, y + 8);
            ctx.stroke();
          }
        }
      } else if (style.panel) {
        ctx.strokeStyle = 'rgba(35, 42, 48, 0.28)';
        ctx.lineWidth = 2;
        for (let i = 0; i <= 2; i += 1) {
          ctx.beginPath();
          ctx.moveTo(i * 128, 0);
          ctx.lineTo(i * 128, 256);
          ctx.moveTo(0, i * 128);
          ctx.lineTo(256, i * 128);
          ctx.stroke();
        }
      } else if (style.modern) {
        const grad = ctx.createLinearGradient(0, 0, 0, 256);
        grad.addColorStop(0, 'rgba(255,255,255,0.10)');
        grad.addColorStop(1, 'rgba(0,0,0,0.14)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 256, 256);
      } else {
        for (let i = 0; i < 320; i += 1) {
          ctx.fillStyle = rng.next() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(40,30,20,0.045)';
          ctx.fillRect(rng.next() * 256, rng.next() * 256, 6 + rng.next() * 18, 2 + rng.next() * 4);
        }
      }
    }

    _paintFacadeWindow(ctx, style, bay, floor, rng, cellIndex) {
      const x0 = bay * 128 + 25;
      const y0 = floor * 128 + 22;
      const w = 78;
      const h = 84;
      const lit = rng.next() < (style.modern ? 0.2 : 0.26);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x0 - 4, y0 - 4, w + 8, h + 8);
      ctx.fillStyle = style.frame;
      ctx.fillRect(x0 - 3, y0 - 3, w + 6, h + 6);
      const grad = ctx.createLinearGradient(0, y0, 0, y0 + h);
      if (lit) {
        grad.addColorStop(0, '#ffe0a6');
        grad.addColorStop(1, '#e59a4c');
      } else {
        grad.addColorStop(0, style.modern ? '#7b93aa' : '#8da4b9');
        grad.addColorStop(0.55, '#4d6275');
        grad.addColorStop(1, '#27333f');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x0, y0, w, h);
      if (lit) {
        ctx.fillStyle = 'rgba(120, 70, 30, 0.28)';
        ctx.fillRect(x0 + 10, y0 + 40, 22, 44);
        ctx.fillRect(x0 + 46, y0 + 50, 20, 34);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + w * 0.55, y0);
        ctx.lineTo(x0, y0 + h * 0.7);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = style.frame;
      ctx.fillRect(x0 + w / 2 - 2, y0, 4, h);
      if (!style.modern) ctx.fillRect(x0, y0 + h * 0.42 - 2, w, 4);
      ctx.fillStyle = 'rgba(242, 247, 252, 0.92)';
      ctx.fillRect(x0 - 5, y0 + h + 3, w + 10, 5);
      if (style.modern) {
        ctx.fillStyle = style.frame;
        ctx.fillRect(x0 - 3, y0 + h - 4, w + 6, 4);
      }
      if (cellIndex % 3 === 0 && !style.modern) {
        ctx.fillStyle = 'rgba(30, 40, 50, 0.28)';
        ctx.fillRect(x0 + 4, y0 + 4, w - 8, 9);
      }
    }

    _paintFacadeWeathering(ctx, rng) {
      for (let i = 0; i < 26; i += 1) {
        const x = rng.next() * 256;
        const w = 2 + rng.next() * 8;
        const grad = ctx.createLinearGradient(0, 0, 0, 90 + rng.next() * 130);
        grad.addColorStop(0, 'rgba(20, 26, 32, 0.16)');
        grad.addColorStop(1, 'rgba(20, 26, 32, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, 0, w, 220);
      }
    }

    _createShopMaterial(index) {
      const canvas = createCanvas(512, 160);
      const ctx = canvas.ctx;
      ctx.fillStyle = '#222830';
      ctx.fillRect(0, 0, 512, 160);
      ctx.fillStyle = '#171b20';
      ctx.fillRect(0, 132, 512, 28);
      const rng = new U.Rng(500 + index * 37);
      for (let i = 0; i < 2; i += 1) {
        const x = 22 + i * 184;
        const grad = ctx.createLinearGradient(0, 18, 0, 128);
        grad.addColorStop(0, '#ffe7b4');
        grad.addColorStop(0.5, '#f4bb6a');
        grad.addColorStop(1, '#a86a34');
        ctx.fillStyle = grad;
        ctx.fillRect(x, 20, 156, 106);
        ctx.fillStyle = 'rgba(70, 40, 20, 0.35)';
        for (let j = 0; j < 5; j += 1) {
          const bh = 18 + rng.next() * 44;
          ctx.fillRect(x + 8 + j * 29, 120 - bh, 20, bh);
        }
        ctx.strokeStyle = '#1b1f24';
        ctx.lineWidth = 7;
        ctx.strokeRect(x, 20, 156, 106);
        ctx.beginPath();
        ctx.moveTo(x + 78, 20);
        ctx.lineTo(x + 78, 126);
        ctx.stroke();
      }
      const doorGrad = ctx.createLinearGradient(0, 22, 0, 128);
      doorGrad.addColorStop(0, '#d7b07c');
      doorGrad.addColorStop(1, '#6d5036');
      ctx.fillStyle = '#12161b';
      ctx.fillRect(400, 18, 86, 114);
      ctx.fillStyle = doorGrad;
      ctx.fillRect(408, 26, 70, 88);
      ctx.fillStyle = '#ffd58a';
      ctx.fillRect(398, 8, 90, 9);
      ctx.fillStyle = 'rgba(255, 220, 160, 0.7)';
      ctx.fillRect(20, 10, 350, 4);
      return new THREE.MeshBasicMaterial({ map: this._makeCanvasTexture(canvas.canvas), toneMapped: false });
    }

    _createSignMaterial(spec) {
      const canvas = createCanvas(512, 128);
      const ctx = canvas.ctx;
      ctx.fillStyle = spec.bg;
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 4;
      ctx.strokeRect(5, 5, 502, 118);
      ctx.fillStyle = spec.fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const size = spec.text.length > 12 ? 44 : 58;
      ctx.font = '800 ' + size + 'px "Russo One", Arial, sans-serif';
      ctx.fillText(spec.text, 256, 68, 470);
      return new THREE.MeshBasicMaterial({ map: this._makeCanvasTexture(canvas.canvas), toneMapped: false, side: THREE.DoubleSide });
    }

    _createGantryMaterial(lines) {
      const canvas = createCanvas(512, 200);
      const ctx = canvas.ctx;
      ctx.fillStyle = '#154d7a';
      ctx.fillRect(0, 0, 512, 200);
      ctx.strokeStyle = '#eef4f8';
      ctx.lineWidth = 7;
      ctx.strokeRect(8, 8, 496, 184);
      ctx.fillStyle = '#f3f6f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < lines.length; i += 1) {
        ctx.font = (i === 0 ? '800 58px ' : '700 40px ') + '"Russo One", Arial, sans-serif';
        ctx.fillText(lines[i], 256, 58 + i * 66, 470);
      }
      return new THREE.MeshBasicMaterial({ map: this._makeCanvasTexture(canvas.canvas), toneMapped: false });
    }

    _ensureMapMaterials() {
      if (this.facadeMats) return;
      this.facadeMats = FACADE_STYLES.map((style) => this._createFacadeMaterial(style));
      this.shopMats = [];
      for (let i = 0; i < 4; i += 1) this.shopMats.push(this._createShopMaterial(i));
      this.signMats = SHOP_SIGNS.map((spec) => this._createSignMaterial(spec));
      this.gantryMats = [
        this._createGantryMaterial(['САМАРА · ПЯТИЖОПСК', 'МОСКОВСКОЕ ШОССЕ']),
        this._createGantryMaterial(['ЦЕНТР · 2 КМ', 'ул. КУЙБЫШЕВА'])
      ];
      this.lampGlowMat = new THREE.SpriteMaterial({
        map: this.lib.textures.particle, color: 0xffd09a, transparent: true, opacity: MAP.SPRITE_OPACITY,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: true
      });
    }

    _cached(key, factory) {
      if (!this.materialCache.has(key)) this.materialCache.set(key, factory());
      return this.materialCache.get(key);
    }

    _roadMaterial() {
      const tx = this.tx || {};
      return this._cached('road:' + this.seasonKey + ':' + Boolean(tx.snowroadColor), () => {
        if (this.seasonKey === 'winter' && tx.snowroadColor) {
          return new THREE.MeshStandardMaterial({
            map: tx.snowroadColor, normalMap: tx.snowroadNormal || null, roughnessMap: tx.snowroadRough || null,
            color: 0xe6ebf0, roughness: 1, metalness: 0.04, envMapIntensity: 0.35
          });
        }
        if (tx.asphaltColor) {
          const tint = { summer: 0x9aa1a7, autumn: 0x8f8a82, spring: 0x8d959c }[this.seasonKey] || 0x8d959c;
          return new THREE.MeshStandardMaterial({
            map: tx.asphaltColor, normalMap: tx.asphaltNormal || null, roughnessMap: tx.asphaltRough || null,
            color: tint, roughness: 1, metalness: 0.05, envMapIntensity: 0.35
          });
        }
        return new THREE.MeshStandardMaterial({ color: this.seasonKey === 'winter' ? 0x707b88 : 0x4a5158, roughness: 0.92, metalness: 0.03 });
      });
    }

    _snowMaterial() {
      const tx = this.tx || {};
      return this._cached('snow:' + this.seasonKey + ':' + Boolean(tx.snowColor), () => {
        if (this.seasonKey === 'winter' && tx.snowColor) {
          return new THREE.MeshStandardMaterial({
            map: tx.snowColor, normalMap: tx.snowNormal || null, roughnessMap: tx.snowRough || null,
            color: 0xeaf0f6, roughness: 1, metalness: 0, envMapIntensity: 0.25
          });
        }
        const season = this._season();
        return new THREE.MeshStandardMaterial({ color: this.seasonKey === 'winter' ? 0xe6edf4 : season.ground, roughness: 0.95, metalness: 0 });
      });
    }

    _groundMaterial() {
      const tx = this.tx || {};
      return this._cached('ground:' + this.seasonKey + ':' + Boolean(tx.snowColor), () => {
        if (this.seasonKey === 'winter' && tx.snowColor) {
          return new THREE.MeshStandardMaterial({
            map: tx.snowColor, normalMap: tx.snowNormal || null, roughnessMap: tx.snowRough || null,
            color: 0xedf2f7, roughness: 1, metalness: 0, envMapIntensity: 0.2
          });
        }
        const season = this._season();
        return new THREE.MeshStandardMaterial({ color: this.seasonKey === 'summer' || this.seasonKey === 'spring' ? season.field : season.ground, roughness: 0.95, metalness: 0 });
      });
    }

    _sidewalkMaterial() {
      const tx = this.tx || {};
      return this._cached('walk:' + this.seasonKey + ':' + Boolean(tx.snowColor), () => {
        if (this.seasonKey === 'winter' && tx.snowColor) {
          return new THREE.MeshStandardMaterial({
            map: tx.snowColor, normalMap: tx.snowNormal || null, roughnessMap: tx.snowRough || null,
            color: 0xd6e0e9, roughness: 1, metalness: 0, envMapIntensity: 0.25
          });
        }
        return new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.9, metalness: 0.02 });
      });
    }

    // ---------- Сборка мира ----------

    _applyAtmosphere() {
      const season = this._season();
      const wet = Boolean(this.sim && this.sim.state && this.sim.state.wet);
      this.lastWet = wet;
      if (this.seasonKey === 'winter') {
        this.env.sky.visible = true;
        this.env.snow.visible = !wet;
        this.scene.background = new THREE.Color(wet ? 0x78848f : RENDER.FOG_COLOR);
        this.scene.fog = new THREE.FogExp2(wet ? 0x78848f : RENDER.FOG_COLOR, RENDER.FOG_DENSITY);
      } else {
        this.env.sky.visible = false;
        this.env.snow.visible = false;
        const color = wet ? 0x78848f : season.sky;
        this.scene.background = new THREE.Color(color);
        this.scene.fog = new THREE.Fog(color, 55, 190);
      }
    }

    build(sim, seasonKey, vehicleId) {
      this.sim = sim;
      this.seasonKey = seasonKey;
      this.playerVehicleId = vehicleId;
      this.lastD = 0;
      this._clearWorld();
      this._ensureMapMaterials();
      this._buildStaticWorld();
      this._buildScenery();
      this._applyAtmosphere();
      this.lastWet = Boolean(sim.state.wet);
      if (this.lastWet) this._createRain();
    }

    _clearWorld() {
      this._removeRain();
      const group = this.worldGroup;
      for (const child of Array.from(this.staticRoot.children)) {
        this.staticRoot.remove(child);
        if (child.geometry) child.geometry.dispose();
      }
      for (let i = 0; i < this.scenery.length; i += 1) {
        this.worldGroup.remove(this.scenery[i]);
        this.scenery[i].traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      }
      this.scenery = [];
      // Геометрии клонов транспорта общие с кэшем прототипов — их нельзя dispose-ить.
      for (const entry of this.playerCars.values()) this.scene.remove(entry.mesh);
      this.playerCars.clear();
      for (const mesh of this.entityMeshes.values()) this.scene.remove(mesh);
      this.entityMeshes.clear();
    }

    _tiledPlaneGeometry(width, length, tile) {
      const geo = new THREE.PlaneGeometry(width, length);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i += 1) uv.setXY(i, (uv.getX(i) * width) / tile, (uv.getY(i) * length) / tile);
      geo.rotateX(-Math.PI * M.HALF);
      return geo;
    }

    _buildStaticWorld() {
      const root = this.staticRoot;
      const ground = new THREE.Mesh(
        this._tiledPlaneGeometry(MAP.GROUND_W, MAP.GROUND_L, MAP.GROUND_TILE),
        this._groundMaterial()
      );
      ground.position.set(MAP.GROUND_CENTER_X, -0.04, MAP.GROUND_CENTER_Z);
      ground.receiveShadow = true;
      root.add(ground);

      const road = new THREE.Mesh(
        this._tiledPlaneGeometry(MAP.ROAD_WIDTH, MAP.ROAD_LENGTH, this.seasonKey === 'winter' ? MAP.ROAD_TILE_WINTER : MAP.ROAD_TILE_DRY),
        this._roadMaterial()
      );
      road.position.set(0, 0, MAP.ROAD_CENTER_Z);
      road.receiveShadow = true;
      root.add(road);

      const leftWalk = new THREE.Mesh(
        this._tiledPlaneGeometry(MAP.SIDEWALK_LEFT_W, MAP.ROAD_LENGTH, MAP.SIDEWALK_TILE),
        this._sidewalkMaterial()
      );
      leftWalk.position.set(MAP.SIDEWALK_LEFT_CENTER_X, 0.11, MAP.ROAD_CENTER_Z);
      leftWalk.receiveShadow = true;
      root.add(leftWalk);
      const rightWalk = new THREE.Mesh(
        this._tiledPlaneGeometry(MAP.SIDEWALK_RIGHT_W, MAP.ROAD_LENGTH, MAP.SIDEWALK_TILE),
        this._sidewalkMaterial()
      );
      rightWalk.position.set(MAP.SIDEWALK_RIGHT_CENTER_X, 0.1, MAP.ROAD_CENTER_Z);
      rightWalk.receiveShadow = true;
      root.add(rightWalk);

      const batch = new THREE.Group();
      const models = this.models;
      for (let s = -1; s <= 1; s += 2) {
        models.box(batch, this.pm.curb, MAP.CURB_W, MAP.CURB_H, MAP.ROAD_LENGTH, s * MAP.CURB_X, MAP.CURB_H * 0.5 - 0.02, MAP.ROAD_CENTER_Z);
        const snowBank = models.box(batch, this.pm.snowCap, 0.85, 0.22, MAP.ROAD_LENGTH, s * (MAP.CURB_X + 0.55), 0.22, MAP.ROAD_CENTER_Z);
        snowBank.castShadow = false;
      }
      const merged = PGS.mergeGroupByMaterial(batch, false);
      root.add(merged);
    }

    _makeFacadeBox(sx, sy, sz) {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      const uv = geo.attributes.uv;
      const bay = MAP.BAY_WIDTH;
      const floor = MAP.FLOOR_HEIGHT;
      for (let face = 0; face < 6; face += 1) {
        for (let v = 0; v < 4; v += 1) {
          const i = face * 4 + v;
          let u = uv.getX(i);
          let w = uv.getY(i);
          if (face < 2) { u *= sz / bay; w *= sy / floor; }
          else if (face < 4) { u *= 2; w *= 2; }
          else { u *= sx / bay; w *= sy / floor; }
          uv.setXY(i, u, w);
        }
      }
      uv.needsUpdate = true;
      return geo;
    }

    _addBuilding(batch, rowIndex, localZ) {
      const models = this.models;
      const styleIndex = rowIndex % FACADE_STYLES.length;
      const h = U.lerp(MAP.BUILDING_MIN_H, MAP.BUILDING_MAX_H, hash(rowIndex, 1));
      const width = U.lerp(MAP.BUILDING_MIN_W, MAP.BUILDING_MAX_W, hash(rowIndex, 2));
      const depth = U.lerp(MAP.BUILDING_MIN_D, MAP.BUILDING_MAX_D, hash(rowIndex, 3));
      const frontX = MAP.BUILDING_FRONT_X - hash(rowIndex, 4) * 0.6;
      const centerX = frontX - depth / 2;
      const centerZ = localZ - MAP.BUILDING_GAP_Z - width / 2;
      const facadeGeo = this._makeFacadeBox(depth, h, width);
      const facade = new THREE.Mesh(facadeGeo, this.facadeMats[styleIndex]);
      facade.position.set(centerX, h / 2 + 0.1, centerZ);
      batch.add(facade);

      models.box(batch, this.pm.roof, depth + 0.45, MAP.ROOF_THICKNESS, width + 0.45, centerX, h + MAP.ROOF_THICKNESS / 2 + 0.1, centerZ);
      models.box(batch, this.pm.snowCap, depth - 0.5, MAP.ROOF_SNOW_THICKNESS, width - 0.5, centerX, h + MAP.ROOF_THICKNESS + MAP.ROOF_SNOW_THICKNESS / 2 + 0.1, centerZ);
      models.box(batch, this.pm.curb, depth + 0.55, 0.2, width + 0.55, centerX, h + 0.08, centerZ);
      const units = 1 + Math.floor(hash(rowIndex, 5) * 3);
      for (let u = 0; u < units; u += 1) {
        const ux = centerX - depth * 0.25 + hash(rowIndex, 6 + u) * depth * 0.5;
        const uz = centerZ - width * 0.3 + hash(rowIndex, 9 + u) * width * 0.6;
        models.box(batch, this.pm.roof, 1.1 + hash(rowIndex, 12 + u), 0.7 + hash(rowIndex, 15 + u) * 1.1, 1.2, ux, h + 0.75, uz);
        models.box(batch, this.pm.snowCap, 1.0, 0.12, 1.1, ux, h + 1.38, uz);
      }
      this._addShopfront(batch, rowIndex, frontX, centerZ, width);
      this._addBalconies(batch, rowIndex, frontX, centerZ, width, h, styleIndex);
    }

    _addShopfront(batch, rowIndex, frontX, centerZ, width) {
      const models = this.models;
      const shopW = Math.min(width - 1.4, U.lerp(MAP.SHOP_WIDTH_MIN, MAP.SHOP_WIDTH_MAX, hash(rowIndex, 21)));
      const shopZ = centerZ + (hash(rowIndex, 22) - 0.5) * (width - shopW - 1.2);
      const shopMat = this.shopMats[rowIndex % this.shopMats.length];
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(shopW, MAP.SHOP_HEIGHT), shopMat);
      plane.position.set(frontX + 0.03, MAP.SHOP_Y, shopZ);
      plane.rotation.y = Math.PI * M.HALF;
      batch.add(plane);
      const signMat = this.signMats[(rowIndex * 2 + 1) % this.signMats.length];
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(shopW * 0.82, 4.6), MAP.SIGN_HEIGHT), signMat);
      sign.position.set(frontX + 0.16, MAP.SIGN_Y, shopZ);
      sign.rotation.y = Math.PI * M.HALF;
      batch.add(sign);
      const awnMats = [this.pm.awningRed, this.pm.awningGreen, this.pm.awningBlue];
      const awnMat = awnMats[rowIndex % awnMats.length];
      models.box(batch, awnMat, MAP.AWNING_DEPTH, 0.14, shopW + 0.4, frontX + MAP.AWNING_DEPTH / 2 + 0.02, MAP.AWNING_Y, shopZ);
      models.box(batch, this.pm.snowCap, MAP.AWNING_DEPTH - 0.1, 0.09, shopW + 0.3, frontX + MAP.AWNING_DEPTH / 2 + 0.02, MAP.AWNING_Y + 0.11, shopZ);
      models.box(batch, this.pm.plinth, 0.16, 2.9, width * 0.94, frontX - 0.07, 1.55, centerZ);
    }

    _addBalconies(batch, rowIndex, frontX, centerZ, width, height, styleIndex) {
      if (styleIndex === 3) return;
      const models = this.models;
      const step = MAP.FLOOR_HEIGHT * 2;
      for (let y = MAP.FLOOR_HEIGHT + 0.75; y < height - 1.5; y += step) {
        const bz = centerZ + (hash(rowIndex + y, 31) - 0.5) * (width - 3.4);
        models.box(batch, this.pm.curb, 0.95, 0.16, 2.2, frontX + 0.45, y, bz);
        models.box(batch, this.pm.snowCap, 0.85, 0.08, 2.1, frontX + 0.45, y + 0.12, bz);
        models.box(batch, this.pm.pole, 0.06, 0.8, 1.9, frontX + 0.9, y + 0.5, bz);
      }
    }

    _addTree(batch, x, z, scale) {
      const models = this.models;
      models.add(batch, models.unitCyl, this.pm.trunk, 0.24 * scale, 2.2 * scale, 0.24 * scale, x, 1.1 * scale, z);
      const tiers = [
        { r: 1.9, h: 2.9, y: 3.0 },
        { r: 1.45, h: 2.5, y: 4.85 },
        { r: 0.95, h: 2.0, y: 6.45 }
      ];
      for (let i = 0; i < tiers.length; i += 1) {
        const t = tiers[i];
        models.add(batch, models.unitCone, this.pm.pine, t.r * scale, t.h * scale, t.r * scale, x, t.y * scale, z);
        models.add(batch, models.unitCone, this.pm.pineSnow, t.r * 0.6 * scale, t.h * 0.6 * scale, t.r * 0.6 * scale, x, (t.y + t.h * 0.32) * scale, z);
      }
    }

    _addTreesAndSkyline(batch, chunkIndex, baseZ) {
      const models = this.models;
      for (let i = 0; i < MAP.TREES_RIGHT_COUNT; i += 1) {
        const z = baseZ - hash(chunkIndex * 7 + i, 41) * MAP.TREE_Z_SPREAD;
        const x = U.lerp(MAP.TREE_X_MIN, MAP.TREE_X_MAX, hash(chunkIndex * 7 + i, 42));
        const scale = U.lerp(MAP.TREE_MIN_SCALE, MAP.TREE_MAX_SCALE, hash(chunkIndex * 7 + i, 43));
        this._addTree(batch, x, z, scale);
      }
      for (let i = 0; i < MAP.TREES_LEFT_COUNT; i += 1) {
        const z = baseZ - hash(chunkIndex * 3 + i, 44) * MAP.TREE_Z_SPREAD;
        const x = U.lerp(MAP.TREE_BEHIND_MIN_X, MAP.TREE_BEHIND_MAX_X, hash(chunkIndex * 3 + i, 45));
        this._addTree(batch, x, z, 1.0 + hash(chunkIndex * 3 + i, 46) * 0.5);
      }
      for (let i = 0; i < MAP.SKYLINE_RIGHT_COUNT; i += 1) {
        const z = baseZ - (i + 0.5) * (MAP.TREE_Z_SPREAD / MAP.SKYLINE_RIGHT_COUNT) - hash(chunkIndex * 11 + i, 51) * 3;
        const x = U.lerp(MAP.SKYLINE_RIGHT_X_MIN, MAP.SKYLINE_RIGHT_X_MAX, hash(chunkIndex * 11 + i, 52));
        const h = 12 + hash(chunkIndex * 11 + i, 53) * 24;
        const w = 9 + hash(chunkIndex * 11 + i, 54) * 9;
        models.box(batch, i % 2 ? this.pm.skylineNear : this.pm.skylineFar, w, h, 9 + hash(chunkIndex * 11 + i, 55) * 6, x, h / 2 - 0.6, z);
      }
      for (let i = 0; i < MAP.SKYLINE_LEFT_COUNT; i += 1) {
        const z = baseZ - (i + 0.5) * (MAP.TREE_Z_SPREAD / MAP.SKYLINE_LEFT_COUNT) - hash(chunkIndex * 13 + i, 61) * 3;
        const x = U.lerp(MAP.SKYLINE_LEFT_X_MIN, MAP.SKYLINE_LEFT_X_MAX, hash(chunkIndex * 13 + i, 62));
        const h = 18 + hash(chunkIndex * 13 + i, 63) * 22;
        const w = 10 + hash(chunkIndex * 13 + i, 64) * 8;
        models.box(batch, this.pm.skylineNear, w, h, w, x, h / 2, z);
      }
    }

    _addStreetFurniture(batch, chunkIndex, localZ, chunkLength, sprites) {
      const models = this.models;
      for (let i = 0; i < MAP.DASH_XS.length; i += 1) {
        for (let r = 0; r < MAP.ROWS_PER_CHUNK; r += 1) {
          models.box(batch, this.pm.white, MAP.DASH_WIDTH, 0.02, MAP.DASH_LENGTH, MAP.DASH_XS[i], MAP.DASH_Y, localZ - r * SCENERY_ROW_STEP - MAP.DASH_LENGTH / 2);
        }
      }
      for (let s = -1; s <= 1; s += 2) {
        models.box(batch, this.pm.white, MAP.EDGE_LINE_W, 0.02, chunkLength - 0.6, s * MAP.EDGE_LINE_X, MAP.DASH_Y, localZ - chunkLength / 2 + 0.3);
      }
      const guardZ = localZ - chunkLength / 2;
      for (let z = localZ - 1; z > localZ - chunkLength; z -= MAP.GUARD_POST_STEP) {
        models.box(batch, this.pm.guard, MAP.GUARD_POST_SIZE, MAP.GUARD_POST_H, MAP.GUARD_POST_SIZE, MAP.GUARD_X, 0.46, z);
      }
      models.box(batch, this.pm.guard, 0.09, MAP.GUARD_RAIL_H, chunkLength, MAP.GUARD_X + 0.07, 0.74, guardZ);
      models.box(batch, this.pm.guard, 0.09, MAP.GUARD_RAIL_H * 0.8, chunkLength, MAP.GUARD_X + 0.07, 0.42, guardZ);
      for (let r = 0; r < MAP.ROWS_PER_CHUNK; r += 1) {
        const zRow = localZ - r * SCENERY_ROW_STEP;
        models.box(batch, this.pm.snowCap, 1.1, 0.3, 8.2, MAP.GUARD_X + 1.1, 0.16, zRow - 2.2);
        if (r % 2 === 0) this._addLamp(batch, MAP.LAMP_X_LEFT, true, zRow - 4.5, sprites);
        else this._addLamp(batch, MAP.LAMP_X_RIGHT, false, zRow - 5.2, sprites);
      }
    }

    _addLamp(batch, x, isLeft, z, sprites) {
      const models = this.models;
      const dir = isLeft ? 1 : -1;
      models.add(batch, models.unitCyl, this.pm.pole, 0.11, MAP.LAMP_POLE_H, 0.11, x, MAP.LAMP_POLE_H / 2, z);
      models.box(batch, this.pm.pole, MAP.LAMP_ARM, 0.1, 0.13, x + dir * MAP.LAMP_ARM / 2, MAP.LAMP_POLE_H - 0.18, z);
      const headX = x + dir * MAP.LAMP_ARM;
      models.box(batch, this.pm.pole, 0.75, 0.14, 0.32, headX, MAP.LAMP_POLE_H - 0.22, z);
      models.box(batch, this.pm.lamp, 0.6, 0.05, 0.24, headX, MAP.LAMP_POLE_H - 0.31, z);
      const sprite = new THREE.Sprite(this.lampGlowMat);
      sprite.position.set(headX, MAP.LAMP_POLE_H - 0.45, z);
      sprite.scale.set(MAP.LAMP_SPRITE_SCALE, MAP.LAMP_SPRITE_SCALE, 1);
      sprites.push(sprite);
    }

    _addGantry(batch, chunkIndex) {
      if (MAP.GANTRY_CHUNKS.indexOf(chunkIndex) === -1) return;
      const models = this.models;
      const z = MAP.GANTRY_Z;
      for (let s = -1; s <= 1; s += 2) {
        models.box(batch, this.pm.pole, MAP.GANTRY_POST_W, MAP.GANTRY_BEAM_Y + 0.5, MAP.GANTRY_POST_W, s * MAP.GANTRY_POST_X, (MAP.GANTRY_BEAM_Y + 0.5) / 2, z);
        models.box(batch, this.pm.plinth, 0.65, 0.3, 0.65, s * MAP.GANTRY_POST_X, 0.16, z);
      }
      models.box(batch, this.pm.pole, MAP.GANTRY_POST_X * 2 + 0.5, 0.26, 0.3, 0, MAP.GANTRY_BEAM_Y, z);
      models.box(batch, this.pm.pole, MAP.GANTRY_POST_X * 2 + 0.2, 0.12, 0.24, 0, MAP.GANTRY_BEAM_Y - 0.5, z);
      const mats = chunkIndex === 0 ? [this.gantryMats[0], this.gantryMats[1]] : [this.gantryMats[1], this.gantryMats[0]];
      for (let i = 0; i < 2; i += 1) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(5.3, 2.0), mats[i]);
        panel.position.set(i === 0 ? -2.9 : 2.9, MAP.GANTRY_SIGN_Y - 0.25, z + MAP.GANTRY_SIGN_Z);
        batch.add(panel);
        for (let s = -1; s <= 1; s += 2) {
          models.box(batch, this.pm.pole, 0.08, 0.55, 0.08, (i === 0 ? -2.9 : 2.9) + s * 1.9, MAP.GANTRY_BEAM_Y - 0.28, z + 0.04);
        }
      }
    }

    _buildScenery() {
      const chunkLength = SCENERY_ROW_STEP * MAP.ROWS_PER_CHUNK;
      for (let chunkIndex = 0; chunkIndex < MAP.SCENERY_ROWS / MAP.ROWS_PER_CHUNK; chunkIndex += 1) {
        const batch = new THREE.Group();
        const sprites = [];
        const localZ = 0;
        for (let r = 0; r < MAP.ROWS_PER_CHUNK; r += 1) {
          const rowIndex = chunkIndex * MAP.ROWS_PER_CHUNK + r;
          this._addBuilding(batch, rowIndex, localZ - r * SCENERY_ROW_STEP);
        }
        this._addStreetFurniture(batch, chunkIndex, localZ, chunkLength, sprites);
        this._addTreesAndSkyline(batch, chunkIndex, localZ);
        this._addGantry(batch, chunkIndex);
        const chunk = PGS.mergeGroupByMaterial(batch, false);
        for (let i = 0; i < sprites.length; i += 1) chunk.add(sprites[i]);
        chunk.position.z = -chunkIndex * chunkLength;
        this.worldGroup.add(chunk);
        this.scenery.push(chunk);
      }
    }

    // ---------- Погода ----------

    _createRain() {
      if (this.rain) return;
      const geometry = new THREE.BufferGeometry();
      const points = [];
      for (let i = 0; i < MAP.RAIN_DROPS; i += 1) {
        const x = Math.random() * 36 - 18;
        const y = Math.random() * 16;
        const z = 8 - Math.random() * 50;
        points.push(x, y, z, x, y + 0.7, z);
      }
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const drops = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xdcecff }));
      const group = new THREE.Group();
      group.add(drops);
      const disc = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI * M.HALF);
      const water = new THREE.MeshBasicMaterial({ color: 0x8fbbe0, transparent: true, opacity: 0.55 });
      const pools = [];
      for (let i = 0; i < MAP.RAIN_POOLS; i += 1) {
        const pool = new THREE.Mesh(disc, water);
        pool.position.set(Math.random() * 13 - 6.5, 0.05, -i * 14);
        pool.scale.set(0.8 + Math.random(), 1, 1 + Math.random() * 1.5);
        group.add(pool);
        pools.push(pool);
      }
      group.visible = false;
      this.scene.add(group);
      this.rain = { group, drops, pools, disc, water, geo: geometry };
    }

    _removeRain() {
      if (!this.rain) return;
      this.scene.remove(this.rain.group);
      this.rain.geo.dispose();
      this.rain.disc.dispose();
      this.rain.water.dispose();
      this.rain = null;
    }

    _updateWeather(sim, dt, dz) {
      const wet = Boolean(sim.state.wet);
      if (wet !== this.lastWet) {
        this._applyAtmosphere();
        if (wet) this._createRain();
        else this._removeRain();
      }
      if (!this.rain) return;
      this.rain.group.visible = wet;
      if (!wet) return;
      const drops = this.rain.drops;
      drops.position.y -= dt * 25;
      if (drops.position.y < -8) drops.position.y = 0;
      for (let i = 0; i < this.rain.pools.length; i += 1) {
        const pool = this.rain.pools[i];
        pool.position.z += dz;
        if (pool.position.z > 12) pool.position.z -= 196;
      }
    }

    // ---------- Сущности и игроки ----------

    _desiredEntities(sim) {
      const desired = [];
      for (let i = 0; i < sim.entities.length; i += 1) {
        const e = sim.entities[i];
        desired.push({ key: 'e:' + e.id, kind: e.type, entity: e });
      }
      if (sim.cop) desired.push({ key: 'cop', kind: 'cop', entity: sim.cop });
      if (sim.visitor) desired.push({ key: 'visitor:' + sim.visitor.who, kind: 'visitor', entity: sim.visitor });
      return desired;
    }

    _visitorVehicleId(who) {
      return { dm: 'liaz4292', eg: 't4', op: 'pink', gad: 'vaz' }[who] || 'vaz';
    }

    _createEntityMesh(item) {
      const e = item.entity;
      if (item.kind === 'cop') return this.models.cop();
      if (item.kind === 'visitor') return this.models.vehicle(this._visitorVehicleId(e.who));
      if (item.kind === 'car') return this.models.traffic(e.variant || 0);
      if (item.kind === 'kiosk') return this.models.kiosk();
      if (item.kind === 'vodka') return this.models.bottle();
      if (item.kind === 'coin') return this.models.coin();
      if (item.kind === 'bonus') return this.models.bonus(e.kind);
      return this.models.vehicle(e.cutId || (e.type === 'visitor' ? e.vehicleId : 'merc') || 'merc');
    }

    _syncEntities(sim, dt) {
      const desired = this._desiredEntities(sim);
      const activeKeys = new Set();
      for (let i = 0; i < desired.length; i += 1) {
        const item = desired[i];
        activeKeys.add(item.key);
        let mesh = this.entityMeshes.get(item.key);
        if (!mesh) {
          mesh = this._createEntityMesh(item);
          this.scene.add(mesh);
          this.entityMeshes.set(item.key, mesh);
        }
        const e = item.entity;
        mesh.position.set(e.x, 0, e.z);
        mesh.rotation.y = e.yaw != null ? e.yaw : (e.rotY || 0);
        if (item.kind === 'coin' || item.kind === 'vodka') mesh.rotation.y = e.spin || 0;
        if (item.kind === 'cop' && mesh.userData.lamps) {
          const blink = e.ph < 4;
          const parity = Math.floor(sim.state.t * CFG.COP.LAMP_BLINK_HZ) % 2;
          mesh.userData.lamps[0].visible = blink && parity === 0;
          mesh.userData.lamps[1].visible = blink && parity === 1;
        }
      }
      for (const entry of Array.from(this.entityMeshes.entries())) {
        if (!activeKeys.has(entry[0])) {
          this.scene.remove(entry[1]);
          this.entityMeshes.delete(entry[0]);
        }
      }
    }

    _nameTagMaterial(name) {
      if (this.nameTagMats.has(name)) return this.nameTagMats.get(name);
      const canvas = createCanvas(384, 96);
      const ctx = canvas.ctx;
      ctx.fillStyle = 'rgba(8, 13, 20, 0.74)';
      ctx.beginPath();
      const r = 26;
      ctx.moveTo(24 + r, 12);
      ctx.lineTo(360 - r, 12);
      ctx.quadraticCurveTo(372, 12, 372, 12 + r);
      ctx.lineTo(372, 84 - r);
      ctx.quadraticCurveTo(372, 84, 372 - r, 84);
      ctx.lineTo(24 + r, 84);
      ctx.quadraticCurveTo(12, 84, 12, 84 - r);
      ctx.lineTo(12, 12 + r);
      ctx.quadraticCurveTo(12, 12, 12 + r, 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd0a2';
      ctx.font = '700 38px "PT Sans", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, 192, 50, 330);
      const texture = this._makeCanvasTexture(canvas.canvas);
      const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
      this.nameTagMats.set(name, mat);
      return mat;
    }

    _syncPlayers(world, localId, nowMs) {
      let players = world.players;
      if (!players || !players.length) {
        players = [{
          id: 'solo', name: '', vehicleId: world.state.vehicleId || this.playerVehicleId,
          x: world.state.x || 0, vx: world.state.vx || 0, inv: world.state.inv == null ? -1 : world.state.inv, out: false
        }];
      }
      const active = new Set();
      const showNames = players.length > 1;
      for (let i = 0; i < players.length; i += 1) {
        const p = players[i];
        const key = p.id;
        active.add(key);
        let entry = this.playerCars.get(key);
        if (!entry) {
          const mesh = this.models.vehicle(p.vehicleId || 'gaz24');
          const height = (mesh.userData && mesh.userData.height) || 1.55;
          this.scene.add(mesh);
          entry = { mesh, vehicleId: p.vehicleId || 'gaz24', height, tag: null };
          this.playerCars.set(key, entry);
        }
        const mesh = entry.mesh;
        const out = Boolean(p.out);
        mesh.visible = !out && (p.inv <= 0 || Math.floor(world.state.t * P.BLINK_FREQUENCY) % 2 === 0);
        mesh.position.set(p.x, 0, 0);
        mesh.rotation.y = (p.vx || 0) * P.CAR_YAW_FACTOR;
        mesh.rotation.z = (p.vx || 0) * P.CAR_ROLL_FACTOR;
        if (showNames && key !== localId) {
          if (!entry.tag) {
            const sprite = new THREE.Sprite(this._nameTagMaterial(p.name || 'Пилот'));
            sprite.position.set(0, entry.height + 1.05, 0);
            sprite.scale.set(2.7, 0.68, 1);
            mesh.add(sprite);
            entry.tag = sprite;
          }
          entry.tag.visible = !out;
        } else if (entry.tag) {
          entry.tag.visible = false;
        }
      }
      for (const key of Array.from(this.playerCars.keys())) {
        if (!active.has(key)) {
          const entry = this.playerCars.get(key);
          this.scene.remove(entry.mesh);
          this.playerCars.delete(key);
        }
      }
      let local = players[0] || null;
      for (let i = 0; i < players.length; i += 1) {
        if (players[i].id === localId) { local = players[i]; break; }
      }
      return local;
    }

    _updateCamera(world, local) {
      const s = world.state;
      const x = (local ? local.x : s.x || 0) * 0.62;
      const vehicleId = (local && local.vehicleId) || this.playerVehicleId || 'gaz24';
      const length = (V[vehicleId] || V.gaz24).l;
      const k = (length - 4.7) * 0.72;
      this.camera.position.set(x, 4.35 + k, 9.9 + k);
      this.camera.lookAt(x, 1.15, -13.5);
      const drunk = local && local.drunk != null ? local.drunk : 0;
      this.camera.rotation.z += Math.sin(s.t * 1.7) * drunk * 0.07;
    }

    snapshotVehicle(id) {
      this.renderer.setSize(480, 270, false);
      const studio = new THREE.Scene();
      studio.background = new THREE.Color(MAP.STUDIO_BG);
      studio.environment = this.scene.environment;
      const light = new THREE.DirectionalLight(0xffffff, 0.9);
      light.position.set(-5, 8, -3);
      studio.add(light, new THREE.HemisphereLight(0xffffff, 0x555544, 0.75));
      const model = this.models.vehicle(id);
      studio.add(model);
      const length = V[id].l * 1.06 + 1.5;
      const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100);
      camera.position.set(-length * 0.82, length * 0.32, -length * 0.58);
      camera.lookAt(0, 1.05, 0);
      this.renderer.render(studio, camera);
      const data = this.renderer.domElement.toDataURL('image/jpeg', 0.86);
      studio.remove(model);
      this.resize();
      return data;
    }

    render(world, dt, nowMs, localId) {
      this.sim = world;
      this.cameraTime = nowMs / 1000;
      const dz = Math.max(0, world.state.d - this.lastD);
      this.lastD = world.state.d;
      for (let i = 0; i < this.scenery.length; i += 1) {
        const chunk = this.scenery[i];
        chunk.position.z += dz;
        if (chunk.position.z > MAP.SCENERY_WRAP_Z) chunk.position.z -= MAP.SCENERY_LENGTH;
      }
      const local = this._syncPlayers(world, localId, nowMs);
      this._syncEntities(world, dt);
      this._updateWeather(world, dt, dz);
      this._updateCamera(world, local || { x: world.state.x || 2, vehicleId: this.playerVehicleId });
      this.env.update(dt, this.cameraTime, this.camera, { x: local ? local.x : 0, z: 0 });
      this.renderer.render(this.scene, this.camera);
    }
  }

  PGS.ArcadeView = ArcadeView;
})(window.PGS = window.PGS || {});
