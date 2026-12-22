/*
 * Загрузка и подготовка реалистичных CC0-моделей tevy.dev.
 * GLB упакованы в base64 (src/arcade/assets/modelsData.js), распаковываются
 * GLTFLoader + MeshoptDecoder, склеиваются по материалам и тонируются под игру.
 * При любой ошибке загрузки ArcadeModels откатывается на процедурный транспорт.
 */
(function (PGS) {
  'use strict';

  const V = PGS.ARCADE_VEHICLES;
  const SPECS = PGS.ARCADE_MODEL_SPECS;
  const POOL = PGS.ARCADE_TRAFFIC_POOL;
  const B64 = PGS.ARCADE_MODEL_B64 || {};
  const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

  function decodeBase64(base64) {
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function isPaintName(name, spec) {
    if (spec.materialColors && spec.materialColors[name] !== undefined) return true;
    const lower = name.toLowerCase();
    return lower === 'paint' || lower.indexOf('paint_') === 0 || lower === 'roof_paint' ||
      lower === 'tractor_body2' || lower === 'semi-truck_body2';
  }

  class ArcadeRealModels {
    constructor() {
      this.base = new Map();
      this.protos = new Map();
      this.trafficProtos = new Map();
      this.paintMaterials = new Map();
      this.loaded = false;
      this.failed = [];
      this.ready = this._loadAll();
    }

    _loadAll() {
      if (typeof THREE.GLTFLoader !== 'function') {
        this.failed.push('GLTFLoader');
        return Promise.resolve(false);
      }
      const loader = new THREE.GLTFLoader();
      if (typeof MeshoptDecoder !== 'undefined' && loader.setMeshoptDecoder) loader.setMeshoptDecoder(MeshoptDecoder);
      const keys = Object.keys(B64);
      const jobs = keys.map((key) => new Promise((resolve) => {
        try {
          loader.parse(decodeBase64(B64[key]), '', (gltf) => {
            this.base.set(key, gltf.scene);
            resolve(true);
          }, (error) => {
            this.failed.push(key);
            console.warn('Модель ' + key + ' не загрузилась, используется процедурный fallback:', error);
            resolve(false);
          });
        } catch (error) {
          this.failed.push(key);
          console.warn('Ошибка разбора модели ' + key + ':', error);
          resolve(false);
        }
      }));
      return Promise.all(jobs).then(() => {
        this.loaded = this.base.size > 0;
        return this.loaded;
      });
    }

    _paintMaterial(color, spec) {
      const key = color + ':' + (spec.paintMetalness || 0.55) + ':' + (spec.paintRoughness || 0.27);
      if (this.paintMaterials.has(key)) return this.paintMaterials.get(key);
      const material = new THREE.MeshPhysicalMaterial({
        color,
        metalness: spec.paintMetalness == null ? 0.55 : spec.paintMetalness,
        roughness: spec.paintRoughness == null ? 0.27 : spec.paintRoughness,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.4
      });
      material.userData.isPaint = true;
      this.paintMaterials.set(key, material);
      return material;
    }

    _material(name, source, spec) {
      const lower = name.toLowerCase();
      if (isPaintName(name, spec)) {
        let color = spec.color;
        if (lower === 'roof_paint' && spec.roofColor != null) color = spec.roofColor;
        if (spec.materialColors && spec.materialColors[name] !== undefined) color = spec.materialColors[name];
        const material = this._paintMaterial(color, spec);
        material.name = name;
        return material;
      }
      if (lower === 'mirror_glass') {
        const mirror = new THREE.MeshStandardMaterial({ color: 0xb8ccd9, metalness: 1, roughness: 0.04, envMapIntensity: 1.5 });
        mirror.name = name;
        return mirror;
      }
      if (/glass|windscreen|screen|backlight/.test(lower)) {
        const glass = new THREE.MeshPhysicalMaterial({
          color: 0x0c161f,
          metalness: 0.2,
          roughness: 0.05,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          side: THREE.DoubleSide,
          envMapIntensity: 1.6,
          clearcoat: 1
        });
        glass.name = name;
        return glass;
      }
      if (/tire|tyre|rubber/.test(lower)) {
        return new THREE.MeshStandardMaterial({ name, color: 0x0c0d0f, roughness: 0.9, metalness: 0, envMapIntensity: 0.25 });
      }
      if (/chrome|mirror|rim_machined|aluminium/.test(lower)) {
        return new THREE.MeshStandardMaterial({ name, color: lower === 'rim_machined' ? 0xd5dbe0 : 0xe2e7eb, roughness: 0.14, metalness: 1, envMapIntensity: 1.5 });
      }
      if (lower === 'rim_paint') {
        return new THREE.MeshStandardMaterial({ name, color: 0xb4bbc2, roughness: 0.3, metalness: 0.8, envMapIntensity: 1.2 });
      }
      if (/light_front|headlight/.test(lower)) {
        return new THREE.MeshStandardMaterial({ name, color: 0xfff3dc, emissive: 0xffd6a0, emissiveIntensity: 0.95, roughness: 0.15, metalness: 0.1 });
      }
      if (/lamp_red|light_rear|tail_light/.test(lower) || lower === 'red') {
        return new THREE.MeshStandardMaterial({ name, color: 0x8f1010, emissive: 0xff2018, emissiveIntensity: 0.85, roughness: 0.22, metalness: 0.1 });
      }
      if (/lamp_amber/.test(lower)) {
        return new THREE.MeshStandardMaterial({ name, color: 0xd9861c, emissive: 0xff7a0a, emissiveIntensity: 0.45, roughness: 0.28, metalness: 0.1 });
      }
      if (lower === 'beacon') {
        return new THREE.MeshStandardMaterial({ name, color: 0xff7a1a, emissive: 0xff5a00, emissiveIntensity: 0.9, roughness: 0.25 });
      }
      if (lower === 'skirt') {
        return new THREE.MeshStandardMaterial({ name, color: spec.skirtColor == null ? 0x1b2024 : spec.skirtColor, roughness: 0.38, metalness: 0.25, envMapIntensity: 0.8 });
      }
      if (lower === 'accent') {
        return new THREE.MeshStandardMaterial({ name, color: spec.accentColor == null ? (spec.roofColor == null ? 0xdddddd : spec.roofColor) : spec.accentColor, roughness: 0.36, metalness: 0.25, envMapIntensity: 0.8 });
      }
      if (lower === 'dest') {
        return new THREE.MeshStandardMaterial({ name, color: 0x11151a, emissive: 0x3a2a10, emissiveIntensity: 0.35, roughness: 0.4 });
      }
      if (/lamp/.test(lower) && !/amber|red/.test(lower)) {
        return new THREE.MeshStandardMaterial({ name, color: 0xfff3dc, emissive: 0xffdcae, emissiveIntensity: 0.8, roughness: 0.18 });
      }
      if (/plate/.test(lower)) {
        return new THREE.MeshStandardMaterial({ name, color: 0xf1f1ea, roughness: 0.55, metalness: 0.05 });
      }
      if (/trim_matte|panel_gap|chequer_plate|chassis|rubber/.test(lower)) {
        const base = source && source.color ? source.color.getHex() : 0x1b1e22;
        return new THREE.MeshStandardMaterial({ name, color: base, roughness: 0.72, metalness: 0.1, envMapIntensity: 0.5 });
      }
      if (source && source.isMeshStandardMaterial) {
        const copy = source.clone();
        copy.name = name;
        copy.envMapIntensity = 0.55;
        if (copy.map) { copy.map = null; }
        if ('transmission' in copy) copy.transmission = 0;
        if (copy.transparent) { copy.transparent = false; copy.opacity = 1; }
        copy.needsUpdate = true;
        return copy;
      }
      return new THREE.MeshStandardMaterial({ name, color: 0x2b3035, roughness: 0.6, metalness: 0.1, envMapIntensity: 0.5 });
    }

    _removeNodes(scene, patterns) {
      if (!patterns || !patterns.length) return;
      const targets = [];
      scene.traverse((object) => {
        if (!object.name) return;
        const lower = object.name.toLowerCase();
        for (let i = 0; i < patterns.length; i += 1) {
          if (lower.indexOf(patterns[i].toLowerCase()) !== -1) {
            targets.push(object);
            break;
          }
        }
      });
      for (let i = 0; i < targets.length; i += 1) {
        const node = targets[i];
        if (node.parent) node.parent.remove(node);
      }
    }

    _addPoliceExtras(wrapper, spec, dims) {
      const box = new THREE.BoxGeometry(1, 1, 1);
      const redMat = new THREE.MeshStandardMaterial({ color: 0xff2828, emissive: 0xff1010, emissiveIntensity: 2.4, roughness: 0.3 });
      const blueMat = new THREE.MeshStandardMaterial({ color: 0x2c5cff, emissive: 0x1848ff, emissiveIntensity: 2.4, roughness: 0.3 });
      const barY = spec.height + 0.05;
      const red = new THREE.Mesh(box, redMat);
      red.scale.set(0.44, 0.11, 0.26);
      red.position.set(-0.24, barY, 0.12);
      const blue = new THREE.Mesh(box, blueMat);
      blue.scale.set(0.44, 0.11, 0.26);
      blue.position.set(0.24, barY, 0.12);
      wrapper.add(red, blue);
      wrapper.userData.lamps = [red, blue];
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x1c4fc4, roughness: 0.35, metalness: 0.25, envMapIntensity: 0.8 });
      for (let s = -1; s <= 1; s += 2) {
        const stripe = new THREE.Mesh(box, stripeMat);
        stripe.scale.set(0.025, 0.16, dims.l * 0.7);
        stripe.position.set(s * (dims.w * spec.widthMul * 0.5 + 0.012), spec.height * 0.43, 0);
        stripe.castShadow = false;
        wrapper.add(stripe);
      }
      const plateMat = new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.55 });
      const plate = new THREE.Mesh(box, plateMat);
      plate.scale.set(0.5, 0.13, 0.02);
      plate.position.set(0, spec.height * 0.33, dims.l * 0.5 + 0.02);
      wrapper.add(plate);
    }

    _buildPrototype(spec, dims) {
      const base = this.base.get(spec.model);
      if (!base) return null;
      const scene = base.clone(true);
      this._removeNodes(scene, spec.remove || []);
      const merged = PGS.mergeSceneByMaterial(scene, (name, source) => this._material(name, source, spec));
      if (!merged.children.length) return null;
      merged.updateMatrixWorld(true);
      const bbox = new THREE.Box3().setFromObject(merged);
      const size = bbox.getSize(new THREE.Vector3());
      const center = bbox.getCenter(new THREE.Vector3());
      if (size.x < 0.01 || size.y < 0.01 || size.z < 0.01) return null;
      const sx = (dims.w * spec.widthMul) / size.x;
      const sy = spec.height / size.y;
      const sz = (dims.l * (spec.lengthMul || 1)) / size.z;
      merged.scale.set(sx, sy, sz);
      merged.position.set(-center.x * sx, -bbox.min.y * sy, -center.z * sz);
      const rotator = new THREE.Group();
      rotator.rotation.y = Math.PI;
      rotator.add(merged);
      const wrapper = new THREE.Group();
      wrapper.add(rotator);
      wrapper.userData.realVehicle = true;
      wrapper.userData.height = spec.height;
      if (spec.police) this._addPoliceExtras(wrapper, spec, dims);
      return wrapper;
    }

    _prototypeForVehicle(id) {
      if (this.protos.has(id)) return this.protos.get(id);
      const baseSpec = SPECS[id];
      if (!baseSpec) { this.protos.set(id, null); return null; }
      const spec = Object.assign({}, baseSpec);
      const proto = this._buildPrototype(spec, { w: V[id].w, l: V[id].l });
      this.protos.set(id, proto);
      return proto;
    }

    _prototypeForTraffic(index) {
      if (this.trafficProtos.has(index)) return this.trafficProtos.get(index);
      const entry = POOL[index];
      if (!entry) return null;
      const spec = {
        model: entry.model,
        color: entry.colors[0],
        roofColor: entry.colors[0],
        widthMul: entry.widthMul,
        height: entry.height,
        lengthMul: entry.lengthMul
      };
      const proto = this._buildPrototype(spec, { w: entry.w, l: entry.l });
      this.trafficProtos.set(index, proto);
      return proto;
    }

    createVehicle(id) {
      const proto = this._prototypeForVehicle(id);
      return proto ? proto.clone(true) : null;
    }

    createTraffic(seed) {
      if (!POOL.length) return null;
      const variant = Math.abs(Math.floor(seed * 1000003)) % POOL.length;
      const proto = this._prototypeForTraffic(variant);
      if (!proto) return null;
      const entry = POOL[variant];
      const color = entry.colors[Math.abs(Math.floor(seed * 9176)) % entry.colors.length];
      const instance = proto.clone(true);
      const paint = this._paintMaterial(color, {});
      instance.traverse((object) => {
        if (object.isMesh && object.material && object.material.userData && object.material.userData.isPaint) {
          object.material = paint;
        }
      });
      return instance;
    }
  }

  PGS.ArcadeRealModels = ArcadeRealModels;
})(window.PGS = window.PGS || {});
