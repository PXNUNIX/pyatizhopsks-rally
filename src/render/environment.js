/*
 * Зимнее окружение: небо-панорама, PBR-окружение для отражений, низкое солнце,
 * следующие за машиной тени и снегопад. Не знает о физике и сети.
 */
(function (PGS) {
  'use strict';

  const CONFIG = PGS.CONFIG;
  const RENDER = CONFIG.RENDER;
  const M = CONFIG.MATH;
  const U = PGS.MathUtil;

  const ENV = Object.freeze({
    SKY_SEGMENTS_W: 40,
    SKY_SEGMENTS_H: 20,
    SKY_RENDER_ORDER: -10,
    SNOW_SWAY_FREQ: 1.7,
    SNOW_FALL_FREQ: 0.9,
    SNOW_WIND_FREQ: 0.6,
    FALL_VARIATION_MIN: 1
  });

  class Environment {
    constructor(scene, renderer, materials) {
      this.scene = scene;
      this.renderer = renderer;
      this.materials = materials;
      this.sunDir = new THREE.Vector3(RENDER.SUN_DIRECTION.x, RENDER.SUN_DIRECTION.y, RENDER.SUN_DIRECTION.z).normalize();
      this.tmpTarget = new THREE.Vector3();
      this._buildSkyAndReflections();
      this._buildLights();
      this._buildSnow();
    }

    _buildSkyAndReflections() {
      const skyTexture = this.materials.textures.sky;
      skyTexture.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const envTarget = pmrem.fromEquirectangular(skyTexture);
      this.scene.environment = envTarget.texture;
      this.envTarget = envTarget;
      pmrem.dispose();
      skyTexture.mapping = THREE.UVMapping;

      const geo = new THREE.SphereGeometry(RENDER.SKY_RADIUS, ENV.SKY_SEGMENTS_W, ENV.SKY_SEGMENTS_H);
      const mat = new THREE.MeshBasicMaterial({
        map: skyTexture,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
        toneMapped: false
      });
      this.sky = new THREE.Mesh(geo, mat);
      this.sky.rotation.y = RENDER.SKY_ROTATION_Y;
      this.sky.renderOrder = ENV.SKY_RENDER_ORDER;
      this.scene.add(this.sky);
      this.scene.background = new THREE.Color(RENDER.FOG_COLOR);
      this.scene.fog = new THREE.FogExp2(RENDER.FOG_COLOR, RENDER.FOG_DENSITY);
    }

    _buildLights() {
      this.hemi = new THREE.HemisphereLight(RENDER.HEMI_SKY_COLOR, RENDER.HEMI_GROUND_COLOR, RENDER.HEMI_INTENSITY);
      this.scene.add(this.hemi);

      const sun = new THREE.DirectionalLight(RENDER.SUN_COLOR, RENDER.SUN_INTENSITY);
      sun.castShadow = true;
      sun.shadow.mapSize.set(RENDER.SHADOW_MAP_SIZE, RENDER.SHADOW_MAP_SIZE);
      const cam = sun.shadow.camera;
      cam.left = -RENDER.SHADOW_RADIUS;
      cam.right = RENDER.SHADOW_RADIUS;
      cam.top = RENDER.SHADOW_RADIUS;
      cam.bottom = -RENDER.SHADOW_RADIUS;
      cam.near = RENDER.SHADOW_NEAR;
      cam.far = RENDER.SHADOW_FAR;
      cam.updateProjectionMatrix();
      sun.shadow.bias = RENDER.SHADOW_BIAS;
      sun.shadow.normalBias = RENDER.SHADOW_NORMAL_BIAS;
      this.sunTarget = new THREE.Object3D();
      this.scene.add(this.sunTarget);
      sun.target = this.sunTarget;
      this.scene.add(sun);
      this.sun = sun;
    }

    _buildSnow() {
      const count = RENDER.SNOW_COUNT;
      const positions = new Float32Array(count * 3);
      this.snowSpeed = new Float32Array(count);
      this.snowPhase = new Float32Array(count);
      const rng = new U.Rng(CONFIG.TRACK.SEED + M.HASH_SALT_C);
      this.snowMinZ = -RENDER.SNOW_BOX_Z * RENDER.SNOW_BEHIND_FRACTION;
      this.snowMaxZ = RENDER.SNOW_BOX_Z * (1 - RENDER.SNOW_BEHIND_FRACTION);
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = (rng.next() - M.HALF) * RENDER.SNOW_BOX_X;
        positions[i * 3 + 1] = rng.next() * RENDER.SNOW_BOX_Y;
        positions[i * 3 + 2] = U.lerp(this.snowMinZ, this.snowMaxZ, rng.next());
        this.snowSpeed[i] = RENDER.SNOW_FALL_SPEED * (ENV.FALL_VARIATION_MIN + rng.next() * RENDER.SNOW_FALL_VARIATION);
        this.snowPhase[i] = rng.next() * M.TAU;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      this.snow = new THREE.Points(geo, this.materials.mats.particle);
      this.snow.frustumCulled = false;
      this.scene.add(this.snow);
    }

    _updateSnow(dt, time, camera) {
      const attr = this.snow.geometry.attributes.position;
      const arr = attr.array;
      const halfX = RENDER.SNOW_BOX_X * M.HALF;
      const minZ = this.snowMinZ;
      const maxZ = this.snowMaxZ;
      for (let i = 0; i < this.snowSpeed.length; i += 1) {
        const k = i * 3;
        const phase = this.snowPhase[i];
        const wind = RENDER.SNOW_WIND_X + Math.sin(time * ENV.SNOW_SWAY_FREQ + phase) * RENDER.SNOW_SWAY;
        arr[k] += wind * dt;
        arr[k + 1] -= this.snowSpeed[i] * dt;
        arr[k + 2] += (RENDER.SNOW_WIND_Z + Math.cos(time * ENV.SNOW_WIND_FREQ + phase) * RENDER.SNOW_SWAY * M.HALF) * dt;
        if (arr[k + 1] < 0) arr[k + 1] += RENDER.SNOW_BOX_Y;
        if (arr[k] > halfX) arr[k] -= RENDER.SNOW_BOX_X;
        else if (arr[k] < -halfX) arr[k] += RENDER.SNOW_BOX_X;
        if (arr[k + 2] > maxZ) arr[k + 2] -= RENDER.SNOW_BOX_Z;
        else if (arr[k + 2] < minZ) arr[k + 2] += RENDER.SNOW_BOX_Z;
      }
      attr.needsUpdate = true;
      this.snow.position.set(camera.position.x, 0, camera.position.z);
    }

    update(dt, time, camera, focus) {
      this.sky.position.copy(camera.position);
      this.tmpTarget.set(focus.x, 0, focus.z + RENDER.SHADOW_FOCUS_AHEAD);
      this.sunTarget.position.copy(this.tmpTarget);
      this.sun.position.copy(this.tmpTarget).addScaledVector(this.sunDir, RENDER.SUN_DISTANCE);
      this._updateSnow(dt, Math.max(0, time), camera);
    }
  }

  PGS.Environment = Environment;
})(window.PGS = window.PGS || {});
