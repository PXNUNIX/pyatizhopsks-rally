/*
 * Процедурные модели исходной игры: транспорт, ларьки, бутылки, монеты, бонусы, ГИБДД.
 * Геометрии и материалы кэшируются, поэтому перезапуски не текут памятью.
 */
(function (PGS) {
  'use strict';

  const V = PGS.ARCADE_VEHICLES;
  const CFG = PGS.ARCADE_CONFIG;

  class ArcadeModels {
    constructor(materials) {
      this.lib = materials;
      this.mats = new Map();
      this.geos = new Map();
      this.paintCache = new Map();
      this.litCache = new Map();
      this.texCache = new Map();
      this.unitBox = new THREE.BoxGeometry(1, 1, 1);
      this.unitCyl = new THREE.CylinderGeometry(1, 1, 1, 12);
      this.unitCone = new THREE.ConeGeometry(1, 1, 8);
      this.unitBall = new THREE.SphereGeometry(1, 10, 8);
      this.trim = new THREE.MeshStandardMaterial({ color: 0x30363b, roughness: 0.48, metalness: 0.42 });
      this.chrome = new THREE.MeshStandardMaterial({ color: 0xd9e0e5, roughness: 0.2, metalness: 0.82, envMapIntensity: 1.2 });
      this.rubber = new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.94, metalness: 0 });
      this.window = new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.08, metalness: 0.35, envMapIntensity: 1.4 });
      this.lamp = new THREE.MeshStandardMaterial({ color: 0xfff4ce, emissive: 0x665022, emissiveIntensity: 0.55, roughness: 0.2 });
      this.real = new PGS.ArcadeRealModels();
      this.ready = this.real.ready;
      this.axis = { x: Math.PI / 2, y: Math.PI, z: Math.PI / 2 };
      this.flame = this._flat((shape) => {
        shape.moveTo(0, 0);
        shape.bezierCurveTo(-1, 0, -0.95, 0.9, -0.45, 1.35);
        shape.quadraticCurveTo(-0.5, 0.9, -0.2, 0.85);
        shape.bezierCurveTo(-0.45, 1.4, 0, 1.7, 0.15, 2.1);
        shape.bezierCurveTo(0.2, 1.5, 0.9, 1.3, 0.8, 0.6);
        shape.quadraticCurveTo(0.75, 0, 0, 0);
      });
      this.shield = this._flat((shape) => {
        shape.moveTo(0, 0);
        shape.quadraticCurveTo(-0.9, 0.5, -0.85, 1.6);
        shape.quadraticCurveTo(-0.4, 1.6, 0, 1.9);
        shape.quadraticCurveTo(0.4, 1.6, 0.85, 1.6);
        shape.quadraticCurveTo(0.9, 0.5, 0, 0);
      });
    }

    material(color) {
      if (!this.mats.has(color)) {
        this.mats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.04 }));
      }
      return this.mats.get(color);
    }

    paint(color) {
      if (!this.paintCache.has(color)) {
        this.paintCache.set(color, new THREE.MeshStandardMaterial({
          color, roughness: 0.3, metalness: 0.42, envMapIntensity: 1.15
        }));
      }
      return this.paintCache.get(color);
    }

    lit(color) {
      if (!this.litCache.has(color)) this.litCache.set(color, new THREE.MeshBasicMaterial({ color }));
      return this.litCache.get(color);
    }

    _flat(draw) {
      const shape = new THREE.Shape();
      draw(shape);
      return new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: false });
    }

    add(parent, geometry, materialOrColor, sx, sy, sz, x, y, z) {
      const material = typeof materialOrColor === 'number' ? this.material(materialOrColor) : materialOrColor;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    }

    box(parent, color, sx, sy, sz, x, y, z) {
      return this.add(parent, this.unitBox, color, sx, sy, sz, x, y, z);
    }

    canvasTexture(key, lines, bg) {
      if (this.texCache.has(key)) return this.texCache.get(key);
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 512, 160);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < lines.length; i += 1) {
        const size = lines.length > 1 ? 58 : 52;
        ctx.font = 'bold ' + size + 'px sans-serif';
        const y = (160 / (lines.length + 1)) * (i + 1) + (lines.length > 1 ? (i - 0.5) * 14 : 0);
        ctx.fillText(lines[i], 256, y, 490);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.encoding = THREE.sRGBEncoding;
      const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
      this.texCache.set(key, material);
      return material;
    }

    prism(group, key, points, width, colorOrMaterial) {
      if (!this.geos.has(key)) {
        const shape = new THREE.Shape(points.map((point) => new THREE.Vector2(point[0], point[1])));
        const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 });
        geo.translate(0, 0, -width / 2);
        geo.rotateY(Math.PI / 2);
        this.geos.set(key, geo);
      }
      return this.add(group, this.geos.get(key), colorOrMaterial, 1, 1, 1, 0, 0, 0);
    }

    _beam(group, color, x, s1, y1, s2, y2) {
      const mesh = this.box(group, color, 0.1, 0.1, Math.hypot(s2 - s1, y2 - y1), x, (y1 + y2) / 2, -(s1 + s2) / 2);
      mesh.rotation.x = Math.atan2(y2 - y1, s2 - s1);
      return mesh;
    }

    vehicle(id) {
      const real = this.real.createVehicle(id);
      if (real) return real;
      return this._proceduralVehicle(id);
    }

    _proceduralVehicle(id) {
      const v = V[id];
      if (!v) throw new Error('Неизвестный транспорт: ' + id);
      const group = new THREE.Group();
      const chrome = 0xdde3e8;
      const b0 = v.k[0];
      const b1 = v.k[1];
      const t0 = v.k[2];
      const t1 = v.k[3];
      const y0 = v.k[4];
      const y1 = v.k[5];
      const width = v.w;
      const f = v.l / 2 + 0.07;
      const roofColor = v.rc || v.c;
      const roofExtra = v.rh || 0;

      this.prism(group, id + 'b', v.b, width - 0.1, this.paint(v.c));
      this.prism(group, id + 'g', [[b0, y0], [t0, y1], [t1, y1], [b1, y0]], width - 0.28, this.window);
      this.prism(group, id + 'r', [[t0 - 0.05, y1], [t1 + 0.05, y1], [t1 - 0.3, y1 + 0.1 + roofExtra], [t0 + 0.3, y1 + 0.1 + roofExtra]], width - 0.22, this.paint(roofColor));

      for (const x of [-width / 2 + 0.12, width / 2 - 0.12]) {
        this._beam(group, v.c, x, b0, y0, t0, y1);
        this._beam(group, v.c, x, b1, y0, t1, y1);
        for (let i = 1; i <= v.q; i += 1) {
          const s = t0 + ((t1 - t0) * i) / (v.q + 1);
          this._beam(group, v.c, x, s, y0, s, y1);
        }
      }
      this._buildWheels(group, v);
      this._buildFront(group, v, f, chrome);
      this._buildTrim(group, v, f, chrome, width, y0, y1, roofColor, roofExtra);
      this._buildSpecial(group, v, f, width, y0, y1, roofColor, roofExtra);
      this._buildPassengers(group, v, width, t0, t1, y0);
      this._buildDetails(group, v, f, width, y0, y1, chrome);
      group.traverse((object) => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      return PGS.mergeGroupByMaterial(group);
    }

    _buildWheels(group, v) {
      for (let ai = 0; ai < v.a.length; ai += 1) {
        for (const xSign of [-1, 1]) {
          const x = xSign * (v.w / 2 - 0.1);
          const z = -v.a[ai];
          const outer = this.add(group, this.unitCyl, this.rubber, v.r * 1.22, 0.13, v.r * 1.22, xSign * (v.w / 2 + 0.01), v.r, z);
          outer.rotation.z = Math.PI / 2;
          const tire = this.add(group, this.unitCyl, this.rubber, v.r, 0.34, v.r, x, v.r, z);
          tire.rotation.z = Math.PI / 2;
          const rim = this.add(group, this.unitCyl, this.chrome, v.r * 0.57, 0.39, v.r * 0.57, x, v.r, z);
          rim.rotation.z = Math.PI / 2;
          const hub = this.add(group, this.unitCyl, this.trim, v.r * 0.23, 0.405, v.r * 0.23, x, v.r, z);
          hub.rotation.z = Math.PI / 2;
          for (let q = 0; q < 8; q += 1) {
            const angle = (q * Math.PI) / 4;
            this.box(group, 0xb8c1c8, 0.045, 0.045, v.r * 0.43, x + Math.sin(angle) * v.r * 0.25, v.r + Math.cos(angle) * v.r * 0.25, z);
          }
        }
      }
    }

    _buildFront(group, v, f, chrome) {
      const grille = v.gr;
      const gw = grille[0];
      const gh = grille[1];
      const gy = grille[2];
      const gc = grille[3];
      const count = grille[4];
      const vertical = grille[5];
      this.box(group, gc, gw, gh, 0.06, 0, gy, -f);
      for (let i = 1; i < count; i += 1) {
        const t = i / count - 0.5;
        this.box(group, 0x444a50, vertical ? 0.03 : gw, vertical ? gh : 0.03, 0.08, vertical ? t * gw : 0, gy + (vertical ? 0 : t * gh), -f);
      }
      const lx = v.li[0];
      const ly = v.li[1];
      const lr = v.li[2];
      const square = v.li[3];
      for (const side of [-lx, lx]) {
        this.add(group, square ? this.unitBox : this.unitBall, this.lamp, square ? lr * 2.6 : lr, square ? lr * 1.5 : lr, 0.09, side, ly, -f);
        this.box(group, 0xc8321e, 0.18, 0.28, 0.07, side, ly, f);
        this.box(group, chrome, 0.12, 0.08, 0.08, side, ly - 0.2, -f - 0.04);
      }
    }

    _buildTrim(group, v, f, chrome, width, y0, y1, roofColor, roofExtra) {
      const front = Math.max.apply(null, v.b.map((point) => point[0]));
      for (const s of [front + 0.08, -v.l / 2 - 0.08]) {
        this.box(group, v.tint ? v.c : chrome, width + 0.08, 0.16, 0.16, 0, v.b[0][1] + 0.02, -s);
      }
      this.box(group, 0xffffff, 0.7, 0.17, 0.04, 0, v.b[0][1] + 0.25, f + 0.02);
      if (v.stripe) this.box(group, chrome, width + 0.02, 0.05, v.l - 0.3, 0, y0 - 0.14, 0);
      if (v.band != null) this.box(group, v.band, width + 0.02, 0.22, v.l - 0.04, 0, y0 - 0.25, 0);
      if (v.deer) this.box(group, chrome, 0.06, 0.16, 0.3, 0, 1.36, -1.9);
    }

    _buildSpecial(group, v, f, width, y0, y1, roofColor, roofExtra) {
      if (v.stacks) {
        this.box(group, 0x222222, 1.2, 0.3, 3, 0, 0.95, 2.4);
        for (const x of [-1.15, 1.15]) {
          this.add(group, this.unitCyl, this.chrome, 0.13, 2.6, 0.13, x, 2.4, 1.55);
        }
      }
      if (v.tractor) {
        this.box(group, v.c, 1.5, 0.6, 1.5, 0, 1, 0.95);
        for (const x of [-1, 1]) {
          const rear = this.add(group, this.unitCyl, this.rubber, 0.95, 0.5, 0.95, x, 0.95, 1.1);
          rear.rotation.z = Math.PI / 2;
          const cap = this.add(group, this.unitCyl, this.material(0xf2efe2), 0.45, 0.54, 0.45, x, 0.95, 1.1);
          cap.rotation.z = Math.PI / 2;
        }
        const pipe = this.add(group, this.unitCyl, this.material(0x333333), 0.09, 1.2, 0.09, 0.45, 2.1, -0.7);
        pipe.rotation.x = 0;
      }
      if (v.spare) {
        const spare = this.add(group, this.unitCyl, this.material(0x1c1c1c), 0.45, 0.26, 0.45, 0.3, 1.3, f + 0.1);
        spare.rotation.x = Math.PI / 2;
      }
      if (v.scoop) {
        this.box(group, roofColor, 1.5, 0.45, 1.3, 0, y1 + 0.6, 3.4);
        this.box(group, 0x222222, 1.3, 0.25, 0.06, 0, y1 + 0.65, 2.73);
      }
      if (v.bed) this._buildBed(group, v, width);
      if (v.logo) this._buildLogo(group, v, f);
    }

    _buildBed(group, v, width) {
      const bed = v.bed;
      const s0 = bed[0];
      const s1 = bed[1];
      const a = bed[2];
      const b = bed[3];
      const color = bed[4];
      const tent = bed[5];
      const length = s1 - s0;
      const z = -(s0 + s1) / 2;
      this.box(group, 0x222222, 1.1, 0.25, v.l - 0.4, 0, a - 0.2, 0);
      this.box(group, color, width, b - a, length, 0, (a + b) / 2, z);
      for (let i = 0; i < 6; i += 1) {
        this.box(group, 0x2a2a22, width + 0.04, b - a, 0.07, 0, (a + b) / 2, z - length / 2 + (i * length) / 5);
      }
      if (tent) {
        this.box(group, 0x7a7650, width - 0.05, tent, length - 0.1, 0, b + tent / 2, z);
        const roll = this.add(group, this.unitCyl, this.material(0x7a7650), width / 2 - 0.03, length - 0.1, 0.3, 0, b + tent, z);
        roll.rotation.x = Math.PI / 2;
      }
    }

    _buildLogo(group, v, f) {
      for (const z of [-f - 0.04, f + 0.04]) {
        const isBmw = v.logo === 'b';
        const disc = this.add(group, this.unitCyl, isBmw ? 0xffffff : this.chrome, 0.13, 0.03, 0.13, 0, 1, z);
        disc.rotation.x = Math.PI / 2;
        if (isBmw) {
          this.box(group, 0x1c69d4, 0.1, 0.1, 0.04, -0.05, 1.05, z);
          this.box(group, 0x1c69d4, 0.1, 0.1, 0.04, 0.05, 0.95, z);
        } else {
          for (const angle of [0, 2.09, -2.09]) {
            const ray = this.box(group, 0x08080a, 0.025, 0.12, 0.04, Math.sin(angle) * 0.06, 1 + Math.cos(angle) * 0.06, z);
            ray.rotation.z = -angle;
          }
        }
      }
    }

    _buildPassengers(group, v, width, t0, t1, y0) {
      const passengers = v.m || 0;
      const colors = [0x4a4a52, 0x6b4a2f, 0x2f3f5c, 0xa03050];
      const rowHeight = Math.min(0.9, (t1 - t0) / Math.ceil(passengers / 2));
      for (let i = 0; i < passengers; i += 1) {
        const x = (i % 2 ? 1 : -1) * width * 0.22;
        const s = t1 - 0.25 - Math.floor(i / 2) * rowHeight;
        const y = y0 + 0.22;
        const z = -s;
        this.add(group, this.unitBall, 0xe8a98a, 0.23, 0.25, 0.23, x, y, z);
        this.box(group, colors[i % 4], 0.5, 0.15, 0.48, x, y + 0.24, z);
        this.add(group, this.unitBall, 0xd04a3a, 0.07, 0.07, 0.07, x, y, z - 0.23);
      }
    }

    _buildDetails(group, v, f, width, y0, y1, chrome) {
      for (const side of [-1, 1]) {
        const xx = side * (width / 2 + 0.12);
        this.box(group, this.trim, 0.16, 0.11, 0.24, xx, y1 - 0.12, -0.15);
        for (const z of [-0.65, 0.65]) this.box(group, chrome, 0.055, 0.045, 0.18, xx, y0 + 0.02, z);
        this.box(group, this.trim, 0.07, 0.07, 0.24, side * (width / 2 + 0.13), y0 + 0.23, -f * 0.15);
      }
      this.box(group, chrome, Math.min(width * 0.62, 1.45), 0.13, 0.035, 0, 0.62, -f - 0.055);
      this.box(group, 0x20262b, 0.48, 0.12, 0.035, 0, 0.62, f + 0.055);
    }

    traffic(seed) {
      const real = this.real.createTraffic(seed);
      if (real) return real;
      return this._proceduralTraffic(seed);
    }

    _proceduralTraffic(seed) {
      const ids = ['vaz', 'izh', 'm412', 'gaz24', 'merc', 'bmw'];
      const pick = Math.abs(Math.floor(seed * 1000003)) % ids.length;
      const id = ids[pick];
      const group = this._proceduralVehicle(id);
      const variants = [0x263b58, 0x8b2922, 0x66745c, 0xb7b9b7, 0x25282c, 0x9b7b45];
      const colorPick = Math.abs(Math.floor(seed * 9176)) % variants.length;
      const body = group.children.find((child) => child.isMesh && child.material === this.paint(V[id].c));
      if (body) body.material = this.paint(variants[colorPick]);
      return group;
    }

    kiosk() {
      const sign = this.canvasTexture('kiosk', ['Шаурма', 'от Гусева'], '#b3261a');
      const group = new THREE.Group();
      this.box(group, 0xe8c96a, 3, 2, 2, 0, 1, 0);
      this.box(group, 0x222222, 2, 0.8, 0.1, 0, 1.2, 1);
      this.box(group, 0x2f7a3a, 3.4, 0.2, 2.6, 0, 2.1, 0);
      this.add(group, new THREE.PlaneGeometry(1, 1), sign, 3.2, 1.1, 1, 0, 2.75, 1.05);
      this.add(group, this.unitCyl, this.material(0x8a4b25), 0.25, 0.7, 0.25, 0.9, 1.2, 1.15);
      return PGS.mergeGroupByMaterial(group);
    }

    bottle() {
      const group = new THREE.Group();
      this.add(group, this.unitCyl, this.material(0xbfeaff), 0.3, 0.9, 0.3, 0, 0.8, 0);
      this.add(group, this.unitCyl, this.material(0xbfeaff), 0.12, 0.45, 0.12, 0, 1.45, 0);
      this.add(group, this.unitCyl, this.material(0xc8321e), 0.14, 0.14, 0.14, 0, 1.72, 0);
      this.box(group, 0xffffff, 0.62, 0.35, 0.62, 0, 0.8, 0);
      return PGS.mergeGroupByMaterial(group);
    }

    coin() {
      const group = new THREE.Group();
      const mesh = this.add(group, this.unitCyl, this.material(0xffc928), 0.55, 0.14, 0.55, 0, 1, 0);
      mesh.rotation.x = Math.PI / 2;
      return PGS.mergeGroupByMaterial(group);
    }

    icon(kind) {
      const group = new THREE.Group();
      if (kind === 'nitro') {
        this.add(group, this.flame, this.lit(0xff7a00), 1, 1, 1, 0, 0.3, 0);
        this.add(group, this.flame, this.lit(0xffa733), 0.5, 0.55, 1, 0, 0.4, 0.12);
      } else if (kind === 'heal') {
        this.add(group, this.shield, this.lit(0x1f8f3a), 1, 1, 1, 0, 0.35, 0);
        this.add(group, this.shield, this.lit(0x45d365), 0.78, 0.78, 1, 0, 0.56, 0.08);
        this.box(group, this.lit(0xffffff), 0.2, 0.75, 0.05, 0, 1.35, 0.36);
        this.box(group, this.lit(0xffffff), 0.65, 0.2, 0.05, 0, 1.4, 0.37);
      } else {
        this.add(group, this.unitCyl, this.material(0x22262c), 0.8, 0.35, 0.8, 0, 0.55, 0);
        this.add(group, this.unitCyl, this.lit(0x1e6bff), 0.6, 0.7, 0.6, 0, 1.05, 0);
        this.add(group, this.unitBall, this.lit(0x1e6bff), 0.6, 0.55, 0.6, 0, 1.4, 0);
        this.add(group, this.unitCyl, this.lit(0xbfe0ff), 0.62, 0.12, 0.62, 0, 1.15, 0);
        for (const a of [-1, 1]) {
          for (const t of [-0.5, 0, 0.5]) {
            const arm = this.box(group, this.lit(0x6fb4ff), 0.55, 0.08, 0.08, a * 1.05, 1.35 + t * 0.8, 0);
            arm.rotation.z = a * t;
          }
        }
      }
      return group;
    }

    bonus(kind) {
      const bonus = CFG.BONUS[kind];
      const group = this.icon(kind);
      const sign = this.canvasTexture('bonus:' + kind, [bonus.label], bonus.bg);
      this.add(group, new THREE.PlaneGeometry(1, 1), sign, 2.4, 0.75, 1, 0, 2.9, 0);
      return PGS.mergeGroupByMaterial(group);
    }

    cop() {
      const group = this.vehicle('gibdd');
      if (group.userData.realVehicle) return group;
      const sign = this.canvasTexture('gibdd', ['ГИБДД'], '#1c4fc4');
      this.add(group, new THREE.PlaneGeometry(1, 1), sign, 1.3, 0.4, 1, 0, 0.9, 2.45);
      group.userData.lamps = [
        this.box(group, 0xff2020, 0.5, 0.22, 0.35, -0.3, 2, 0.3),
        this.box(group, 0x2050ff, 0.5, 0.22, 0.35, 0.3, 2, 0.3)
      ];
      return group;
    }
  }

  PGS.ArcadeModels = ArcadeModels;
})(window.PGS = window.PGS || {});

