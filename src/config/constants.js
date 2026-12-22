/*
 * Единственный источник калибровочных чисел для физики, сети, рендера и звука.
 * Логические модули не содержат числовых литералов, кроме 0, 1 и индексов.
 * Комментарии поясняют смысл параметра и направление его влияния.
 */
(function (PGS) {
  'use strict';

  const CONFIG = Object.freeze({
    MATH: Object.freeze({
      TAU: Math.PI * 2,
      RAD_TO_DEG: 180 / Math.PI,
      DEG_TO_RAD: Math.PI / 180,
      CUBIC_2: 2,
      CUBIC_3: 3,
      TWO: 2,
      HALF: 0.5,
      RNG_INCREMENT: 0x6d2b79f5,
      RNG_SHIFT_A: 15,
      RNG_SHIFT_B: 7,
      RNG_SHIFT_C: 14,
      RNG_NORM: 4294967296,
      HASH_SALT_A: 17,
      HASH_SALT_B: 43,
      HASH_SALT_C: 89,
      HASH_SALT_D: 131,
      HASH_MUL: 12.9898,
      HASH_ADD: 78.233,
      HASH_SCALE: 43758.5453
    }),

    TRACK: Object.freeze({
      SEED: 1934,
      ROAD_HALF_WIDTH: 6.0,
      SHOULDER_WIDTH: 3.2,
      HARD_EDGE_MARGIN: 1.2,

      // Сумма синусов: бесконечная детерминированная трасса с плавными поворотами.
      CURVES: Object.freeze([
        Object.freeze({ AMPLITUDE: 7.5, WAVELENGTH: 262, PHASE: 0.35 }),
        Object.freeze({ AMPLITUDE: 4.2, WAVELENGTH: 127, PHASE: 1.85 }),
        Object.freeze({ AMPLITUDE: 1.55, WAVELENGTH: 59, PHASE: 2.7 })
      ]),

      // Ледяные пятна порождаются хешем номера, поэтому физика и рендер видят одни и те же зоны.
      ICE_START_OFFSET: 105,
      ICE_SPACING: 150,
      ICE_JITTER_Z: 46,
      ICE_LATERAL_LIMIT: 2.3,
      ICE_HALF_LENGTH_MIN: 6.5,
      ICE_HALF_LENGTH_MAX: 11.5,
      ICE_HALF_WIDTH_MIN: 1.9,
      ICE_HALF_WIDTH_MAX: 3.4,
      ICE_VISUAL_CAPACITY: 12,

      // Дорога строится пулом сегментов вокруг машины, а не бесконечной геометрией.
      ROAD_SEGMENT_LENGTH: 12,
      ROAD_SEGMENT_COUNT: 20,
      ROAD_ROWS_PER_SEGMENT: 4,
      ROAD_BEHIND_DISTANCE: 36,
      ROAD_TILE_LENGTH: 12,
      ROAD_Y: 0.03,
      ICE_Y: 0.05,
      SHOULDER_INNER_Y: 0.02,
      SHOULDER_MID_FRACTION: 0.42,
      SHOULDER_MID_HEIGHT_RATIO: 0.42,
      SNOWBANK_WIDTH: 1.2,
      SNOWBANK_HEIGHT: 0.58,
      ROAD_CROSS_COLUMNS: 4,

      // Декор: ячейки по 12 м, инстансинг деревьев, столбов и сугробов.
      SCENERY_CELL_LENGTH: 12,
      SCENERY_CELLS_BEHIND: 3,
      SCENERY_CELLS_AHEAD: 15,
      SCENERY_TREES_PER_SIDE: 4,
      PINE_BASE_OFFSET_MIN: 13.5,
      PINE_BASE_OFFSET_MAX: 44,
      PINE_Z_JITTER: 5.6,
      PINE_MIN_SCALE: 0.62,
      PINE_MAX_SCALE: 1.22,
      TREE_TRUNK_RADIUS: 0.21,
      TREE_TRUNK_HEIGHT: 1.5,
      TREE_TIERS: Object.freeze([
        Object.freeze({ RADIUS: 2.15, HEIGHT: 3.1, Y: 2.75 }),
        Object.freeze({ RADIUS: 1.58, HEIGHT: 2.65, Y: 4.75 }),
        Object.freeze({ RADIUS: 0.98, HEIGHT: 2.2, Y: 6.45 })
      ]),
      TREE_SNOW_RADIUS_RATIO: 0.6,
      TREE_SNOW_HEIGHT_RATIO: 0.62,
      TREE_SNOW_Y_OFFSET_RATIO: 0.34,
      POLE_OFFSET: 7.65,
      POLE_HEIGHT: 1.35,
      POLE_RADIUS: 0.038,
      POLE_JITTER: 0.38,
      POLE_CELL_LENGTH: 12,
      POLE_CAPACITY: 48,

      // Стартовые и финишные ворота.
      START_GATE_Z: 24,
      GATE_POST_OFFSET: 8.1,
      GATE_POST_RADIUS: 0.16,
      GATE_POST_HEIGHT: 5.4,
      BANNER_WIDTH: 14.2,
      BANNER_HEIGHT: 1.35,
      BANNER_Y: 4.45,
      FINISH_STRIP_LENGTH: 2.4,

      // Земля-подложка едет за камерой шагами, чтобы не было видно края мира.
      GROUND_PLANE_SIZE: 460,
      GROUND_PLANE_Y: -0.18,
      GROUND_SNAP: 40
    }),

    RENDER: Object.freeze({
      QUALITY: Object.freeze({
        auto: Object.freeze({ maxDpr: 1.75, adaptive: true }),
        high: Object.freeze({ maxDpr: 2.0, adaptive: false }),
        medium: Object.freeze({ maxDpr: 1.35, adaptive: false }),
        low: Object.freeze({ maxDpr: 1.0, adaptive: false })
      }),
      ADAPTIVE_DPR_STEPS: Object.freeze([1.75, 1.5, 1.25, 1.0, 0.85]),
      ADAPTIVE_WINDOW: 90,
      ADAPTIVE_WARMUP_FRAMES: 60,
      ADAPTIVE_LOW_FPS_MS: 19.5,
      ADAPTIVE_HIGH_FPS_MS: 14.2,
      ADAPTIVE_COOLDOWN: 180,
      TONE_EXPOSURE: 0.98,

      SHADOW_MAP_SIZE: 2048,
      SHADOW_RADIUS: 36,
      SHADOW_NEAR: 1,
      SHADOW_FAR: 160,
      SHADOW_BIAS: -0.0004,
      SHADOW_NORMAL_BIAS: 0.028,
      SUN_DISTANCE: 95,
      SUN_DIRECTION: Object.freeze({ x: -0.5, y: 0.3, z: 0.81 }),
      SUN_COLOR: 0xffc48c,
      SUN_INTENSITY: 2.15,
      HEMI_SKY_COLOR: 0xa9c3e2,
      HEMI_GROUND_COLOR: 0x566270,
      HEMI_INTENSITY: 0.72,
      SHADOW_FOCUS_AHEAD: 13,
      FOG_COLOR: 0x9caebe,
      FOG_DENSITY: 0.0092,
      SKY_RADIUS: 430,
      SKY_ROTATION_Y: -2.04,

      SNOW_COUNT: 1100,
      SNOW_BOX_X: 46,
      SNOW_BOX_Y: 22,
      SNOW_BOX_Z: 58,
      SNOW_BEHIND_FRACTION: 0.35,
      SNOW_FALL_SPEED: 1.55,
      SNOW_FALL_VARIATION: 0.85,
      SNOW_WIND_X: 1.15,
      SNOW_WIND_Z: -0.45,
      SNOW_SWAY: 0.32,
      SNOW_SIZE: 0.2,
      SNOW_OPACITY: 0.85,

      SKID_SAMPLES: 220,
      SKID_SAMPLE_DISTANCE: 0.3,
      SKID_WIDTH: 0.23,
      SKID_MIN_SLIDE: 0.16,
      SKID_MAX_ALPHA: 0.56,
      SKID_COLOR: 0x18212b,
      SPRAY_CAPACITY: 260,
      SPRAY_LIFETIME: 0.55,
      SPRAY_LIFETIME_VARIATION: 0.3,
      SPRAY_RATE: 125,
      SPRAY_MIN_SPEED: 4.0,
      SPRAY_UP_MIN: 0.8,
      SPRAY_UP_MAX: 2.4,
      SPRAY_SIDE_SPREAD: 1.8,
      SPRAY_BACK_SPREAD: 2.4,
      SPRAY_INHERIT_SPEED: 0.35,
      SPRAY_GRAVITY: 5.5,
      SPRAY_SIZE: 0.26,
      SPRAY_OPACITY: 0.6,
      SPRAY_DEAD_Y: -1000,

      TEX_ROAD_SIZE: 512,
      TEX_SNOW_SIZE: 512,
      TEX_SKY_WIDTH: 1024,
      TEX_SKY_HEIGHT: 512,
      TEX_PARTICLE_SIZE: 64,
      TEX_GLOW_SIZE: 128,
      TEX_BANNER_WIDTH: 1024,
      TEX_BANNER_HEIGHT: 128,
      TEX_NAMETAG_WIDTH: 512,
      TEX_NAMETAG_HEIGHT: 128,

      NAMETAG_Y: 2.35,
      NAMETAG_SCALE_X: 2.6,
      NAMETAG_SCALE_Y: 0.65,
      NAMETAG_FONT_SIZE: 46,
      NAMETAG_BG: 'rgba(8, 13, 20, 0.72)',
      NAMETAG_INK: '#f5f7fa',
      NAMETAG_MAX_CHARS: 14,

      ROAD_UV_REPEAT_V: 1,
      ANISOTROPY_MAX: 8
    }),

    NETWORK: Object.freeze({
      APP_ID: 'pavel/pyatizhopsks-rally/v1',
      TRYSTERO_URLS: Object.freeze([
        'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm',
        'https://esm.run/trystero@0.27.0'
      ]),
      RELAY_REDUNDANCY: 4,
      ROOM_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
      ROOM_CODE_LENGTH: 6,
      ROOM_HASH_PREFIX: '#room=',
      UNRELIABLE_CHANNEL_ID: 42,
      UNRELIABLE_CHANNEL_LABEL: 'rally-fast',
      FAST_CHANNEL_READY_TIMEOUT_MS: 2500,

      HOST_ELECTION_DELAY_MS: 4000,
      HOST_ELECTION_RECHECK_MS: 1200,
      HOST_ELECTION_MAX_ROUNDS: 3,
      HOST_LEAVE_GRACE_MS: 220,
      LOBBY_HEARTBEAT_MS: 1800,
      PING_INTERVAL_MS: 2000,
      PING_TIMEOUT_MS: 3000,
      CONNECT_TIMEOUT_MS: 12000,
      INPUT_SEND_HZ: 30,
      SNAPSHOT_SEND_HZ: 20,
      INTERP_DELAY_MS: 110,
      INTERP_BUFFER_SIZE: 40,
      MAX_EXTRAPOLATION_MS: 170,
      HERMITE_MAX_DISTANCE: 18,

      CHAT_MAX_LENGTH: 120,
      CHAT_HISTORY: 40,
      MAX_NAME_LENGTH: 16,
      FAST_KIND_INPUT: 'in',
      FAST_KIND_STATE: 'st',
      FAST_KIND_RELAYED: 'fast',

      RELAY_TYPES: Object.freeze({
        LOBBY: 'lobby',
        HELLO: 'hello',
        CHAT: 'chat',
        RACE_START: 'race-start',
        RACE_END: 'race-end',
        LOBBY_RETURN: 'lobby-return',
        HOST_CLAIM: 'host-claim',
        ARREST: 'arrest',
        ACK: 'ack',
        PLAYER_LEFT_RACE: 'player-left-race'
      }),
      ERROR_MESSAGES: Object.freeze({
        unsupported: 'Браузер не поддерживает WebRTC. Сетевая игра недоступна — одиночный заезд работает.',
        offline: 'Нет подключения к интернету. Для P2P-комнаты нужна сеть.',
        importFailed: 'Не удалось загрузить сетевой модуль Trystero. Проверьте сеть или блокировщик.',
        relayFailed: 'Публичные реле недоступны. Проверьте сеть, VPN или файрвол.',
        connectTimeout: 'Пока не удалось найти других игроков. Проверьте, что второй игрок открыл ту же ссылку.',
        generic: 'Сетевая ошибка. Попробуйте переподключиться.'
      })
    }),
  });

  PGS.CONFIG = CONFIG;
})(window.PGS = window.PGS || {});
