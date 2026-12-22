/*
 * Симуляция «Поездки по Пятижопску»: общая для одиночной игры и P2P-хоста.
 * Мир (дорога, трафик, ларьки, бонусы, ГИБДД, чёрные иномарки) общий,
 * у каждого игрока свои полоса, прочность, монеты, бутылки, остановки и занос.
 * В сетевом режиме встречи с персонажами отключены — они остаются в одиночной игре.
 */
(function (PGS) {
  'use strict';

  const CFG = PGS.ARCADE_CONFIG;
  const V = PGS.ARCADE_VEHICLES;
  const P = CFG.PLAYER;
  const E = CFG.ENTITIES;
  const C = CFG.COP;
  const EV = CFG.EVENTS;
  const U = PGS.MathUtil;
  const START_LANES = Object.freeze([2, -2, 6, -6]);

  class ArcadeSimulation {
    constructor(options) {
      const opts = options || {};
      this.mode = opts.mode === 'host' ? 'host' : 'solo';
      this.save = opts.save || null;
      this.hooks = opts.hooks || {};
      this.seasonKey = opts.seasonKey || (this.save ? this.save.state.season : CFG.DEFAULT_SEASON);
      this.inputs = new Map();
      this.entities = [];
      this.nextId = 1;
      this.cop = null;
      this.visitor = null;
      this.dialogOpen = false;
      this.over = false;
      this.overReason = null;
      this.state = null;
      this.players = [];
      this.roster = opts.roster || null;
      this.startRun(this.roster);
    }

    _call(name, payload) {
      const fn = this.hooks[name];
      if (typeof fn === 'function') fn(payload);
    }

    _persist() {
      if (this.save) this._call('onSave');
    }

    _solo() {
      return this.mode !== 'host';
    }

    _player(id) {
      for (let i = 0; i < this.players.length; i += 1) {
        if (this.players[i].id === id) return this.players[i];
      }
      return null;
    }

    _activePlayers() {
      return this.players.filter((p) => !p.out);
    }

    _firstActive() {
      const active = this._activePlayers();
      return active.length ? active[0] : null;
    }

    _pickTarget() {
      const active = this._activePlayers();
      if (!active.length) return null;
      return active[Math.floor(Math.random() * active.length)];
    }

    _vehicleOf(p) {
      return V[p.vehicleId] || V.gaz24;
    }

    _upgradesOf(p) {
      return p.upgrades || {};
    }

    _soloRoster() {
      const save = this.save.state;
      const vehicleId = V[save.veh] ? save.veh : 'gaz24';
      return [{
        id: 'solo',
        name: save.name,
        vehicleId,
        upgrades: this.save.upgrades(vehicleId)
      }];
    }

    _buildPlayer(entry, index) {
      const vehicleId = V[entry.vehicleId] ? entry.vehicleId : 'gaz24';
      const vehicle = V[vehicleId];
      const upgrades = entry.upgrades || {};
      const armor = upgrades.armor || 0;
      const startX = this._solo() ? P.START_X : START_LANES[index % START_LANES.length];
      return {
        id: entry.id,
        name: entry.name || 'Пилот',
        vehicleId,
        upgrades: {
          engine: upgrades.engine || 0,
          steer: upgrades.steer || 0,
          armor,
          tire: upgrades.tire || null
        },
        x: startX, vx: 0,
        hp: vehicle.hp + armor,
        maxHp: vehicle.hp + armor,
        c: 0, b: 0, k: 0, coinsEarned: 0,
        boost: 0, stops: 0, drunk: 0, inv: -1,
        out: false, dialog: false,
        warn: '', msg: '', msgT: 0
      };
    }

    startRun(roster) {
      const source = roster || (this._solo() ? this._soloRoster() : this.roster) || [];
      this.roster = source;
      this.players = source.map((entry, index) => this._buildPlayer(entry, index));
      this.entities = [];
      this.nextId = 1;
      this.cop = null;
      this.visitor = null;
      this.inputs.clear();
      this.dialogOpen = false;
      this.over = false;
      this.overReason = null;
      this.state = {
        d: 0, t: 0, dz: 0,
        cut: P.START_COOLDOWN_CUT,
        bonusT: E.BONUS_FIRST,
        copT: C.FIRST_MIN + Math.random() * C.FIRST_RANDOM,
        spawnAt: 0,
        km: 0,
        wantDm: false, wantAl: false, wantEg: false, wantOp: false,
        gadT: EV.INITIAL_GADGET + Math.random() * EV.INITIAL_GADGET_RANDOM,
        rain: 0, wet: false,
        rage: 0, boost: 0,
        warn: '', msg: '', msgT: 0
      };
    }

    setInput(id, input) {
      const src = input || {};
      this.inputs.set(id, { left: Boolean(src.left), right: Boolean(src.right) });
    }

    removePlayer(id) {
      const p = this._player(id);
      if (!p) return;
      p.out = true;
      this.inputs.delete(id);
      if (this.cop && this.cop.targetId === id) this.cop = null;
      if (!this.over) this._checkRunEnd();
    }

    _say(player, text, seconds) {
      player.msg = text;
      player.msgT = seconds == null ? 3 : seconds;
    }

    // ---------- Спавн ----------

    _newEntity(type, x, z, extra) {
      const entity = Object.assign({ id: this.nextId, type, x, z, rotY: 0, spin: 0 }, extra || {});
      this.nextId += 1;
      this.entities.push(entity);
      return entity;
    }

    _spawnAmbient() {
      const roll = Math.random();
      const lanes = E.BONUS_LANES;
      let x = lanes[Math.floor(Math.random() * lanes.length)];
      if (roll < E.SPAWN_ROLL_TRAFFIC) {
        this._newEntity('car', x, E.SPAWN_Z, { variant: Math.random() });
      } else if (roll < E.SPAWN_ROLL_KIOSK) {
        x = E.KIOSK_LANES[Math.random() < 0.5 ? 0 : 1];
        this._newEntity('kiosk', x, E.SPAWN_Z, {});
      } else if (roll < E.SPAWN_ROLL_VODKA) {
        this._newEntity('vodka', x, E.SPAWN_Z, {});
      } else {
        for (let i = 0; i < E.COIN_GROUP_COUNT; i += 1) {
          this._newEntity('coin', x, E.SPAWN_Z - i * E.COIN_GROUP_Z_STEP, {});
        }
      }
    }

    _spawnBonus() {
      const kind = CFG.BONUS_KINDS[Math.floor(Math.random() * CFG.BONUS_KINDS.length)];
      const lanes = E.BONUS_LANES;
      this._newEntity('bonus', lanes[Math.floor(Math.random() * lanes.length)], E.BONUS_SPAWN_Z, { kind });
    }

    _updateCutSpawn(dt) {
      const s = this.state;
      if (this.cop) s.cut = Math.max(s.cut, 2);
      s.cut -= dt;
      if (s.cut >= 0) return;
      s.cut = s.rage > 0 ? EV.RAGE_CUT_TIMER + Math.random() : EV.FIRST_CUT_TIMER + Math.random() * EV.FIRST_CUT_RANDOM;
      const cutId = Math.random() < 0.5 ? 'merc' : 'bmw';
      const target = this._pickTarget();
      if (!target) return;
      const side = target.x > 0 ? -1 : 1;
      this._newEntity('cut', target.x + side * P.CUT_SPAWN_X_OFFSET, P.CUT_SPAWN_Z, {
        cutId, tx: null, targetId: target.id, yaw: 0
      });
    }

    // ---------- Шаг ----------

    step(dt) {
      if (this.dialogOpen || this.over) return;
      const s = this.state;
      const active = this._activePlayers();
      if (!active.length) {
        this._checkRunEnd();
        return;
      }
      s.t += dt;
      s.dz = 0;

      let engineLevel = 0;
      let hasBoost = false;
      for (let i = 0; i < active.length; i += 1) {
        const p = active[i];
        engineLevel = Math.max(engineLevel, (p.upgrades.engine || 0));
        hasBoost = hasBoost || p.boost > 0;
      }
      s.rage = Math.max(0, s.rage - dt);
      s.boost = hasBoost ? 1 : 0;
      const speed = (P.BASE_SPEED + Math.min(s.t * P.SPEED_RAMP_PER_SECOND, P.SPEED_RAMP_MAX) + engineLevel * P.ENGINE_BONUS_PER_LEVEL) *
        (hasBoost ? P.BOOST_MULTIPLIER : 1);
      const dz = speed * dt;
      s.dz = dz;
      s.d += dz;

      for (let i = 0; i < this.players.length; i += 1) {
        const p = this.players[i];
        if (p.out) continue;
        p.inv -= dt;
        p.boost = Math.max(0, p.boost - dt);
        p.drunk = Math.max(0, p.drunk - dt * P.DRUNK_DECAY_PER_SECOND);
        p.msgT -= dt;
        p.warn = '';
        if (!p.dialog) this._steerPlayer(p, dt);
        else p.vx *= Math.exp(-P.DRUNK_DECAY_PER_SECOND * dt);
      }

      s.bonusT -= dt;
      if (s.bonusT < 0) {
        s.bonusT = U.lerp(E.BONUS_MIN_GAP, E.BONUS_MAX_GAP, Math.random());
        this._spawnBonus();
      }
      if (s.d > s.spawnAt) {
        this._spawnAmbient();
        s.spawnAt = s.d + E.SPAWN_GAP;
      }
      this._updateCutSpawn(dt);
      this._updateEntities(dt, dz);
      if (this.dialogOpen) return;
      this._updateCop(dt, dz);
      if (this.dialogOpen) return;
      this._updateWeather(dt);
      if (this._solo()) {
        this._visit(dt);
        if (this.dialogOpen) return;
      }
      this._checkRunEnd();
    }

    _grip(seasonKey, tire, wet) {
      if (seasonKey === 'winter') return P.WINTER_GRIP_BY_TIRE[tire || 'none'];
      if (wet) return tire === 'summer' ? P.RAIN_GRIP_BY_TIRE.summer : P.RAIN_GRIP_BY_TIRE.other;
      if (tire === 'summer') return P.DRY_GRIP_BY_TIRE.summer;
      return tire ? P.DRY_GRIP_BY_TIRE.other : P.DRY_GRIP_BY_TIRE.none;
    }

    _tireBonus(seasonKey, tire) {
      if (!tire) return 0;
      return (tire === 'winter') === (seasonKey === 'winter') ? P.TIRE_MATCH_BONUS : P.TIRE_MISMATCH_PENALTY;
    }

    _steerPlayer(p, dt) {
      const s = this.state;
      const input = this.inputs.get(p.id) || { left: false, right: false };
      const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const up = this._upgradesOf(p);
      const tire = up.tire;
      const grip = this._grip(this.seasonKey, tire, s.rain > 0);
      const steerLevel = up.steer || 0;
      const force = dir * (P.STEER_FORCE_BASE + this._tireBonus(this.seasonKey, tire) + steerLevel * P.STEER_FORCE_PER_STEER_LEVEL);
      const response = Math.min(P.GRIP_RESPONSE_MIN, dt * (grip + steerLevel));
      p.vx += (force - p.vx) * response;
      const sway = Math.sin(s.t * P.DRUNK_SWAY_FREQ) * p.drunk * P.DRUNK_SWAY_AMPLITUDE;
      p.x = U.clamp(p.x + (p.vx + sway) * dt * P.X_RESPONSE_SCALE, -P.LANE_LIMIT, P.LANE_LIMIT);
    }

    // ---------- Сущности ----------

    _updateEntities(dt, dz) {
      for (let i = this.entities.length - 1; i >= 0; i -= 1) {
        const entity = this.entities[i];
        let gone = this._moveEntity(entity, dt, dz);
        if (!gone) gone = this._collideWithPlayers(entity);
        if (gone || entity.z > (entity.type === 'cut' || entity.type === 'wreck' ? E.CUT_DESPAWN_Z : E.DESPAWN_Z + 5)) {
          this.entities.splice(i, 1);
        }
      }
    }

    _moveEntity(entity, dt, dz) {
      const s = this.state;
      if (entity.type === 'cut') {
        const target = this._player(entity.targetId) || this._firstActive();
        if (entity.tx == null) {
          entity.z -= P.CUT_PASS_SPEED * dt;
          if (target) {
            const label = entity.cutId === 'bmw' ? 'БМВ' : 'Мерседес';
            target.warn = 'Чёрный ' + label + ' ' + (entity.x < target.x ? 'слева' : 'справа') + '!';
          }
          if (entity.z < -this._vehicleOf(target || this.players[0]).l / 2 - P.CUT_CLEAR_DISTANCE) {
            entity.tx = target ? target.x : 0;
          }
        } else {
          const goal = target ? target.x : entity.tx;
          const delta = U.clamp(goal - entity.x, -P.CUT_MERGE_SPEED * dt, P.CUT_MERGE_SPEED * dt);
          entity.x += delta;
          entity.yaw = -(delta / dt) * P.CUT_YAW_FACTOR;
          entity.z += P.CUT_FLEE_SPEED * dt;
          if (target) target.warn = 'Подрезает! Уходите в сторону';
        }
        return false;
      }
      entity.z += dz + (entity.type === 'car' ? dt * E.TRAFFIC_EXTRA_SPEED : 0);
      if (entity.type === 'coin' || entity.type === 'vodka') {
        entity.spin += dt * E.COIN_SPIN_SPEED;
        if (entity.type === 'coin') {
          const active = this._activePlayers();
          for (let i = 0; i < active.length; i += 1) {
            const p = active[i];
            const magnet = this._upgradesOf(p).magnet || 0;
            const rangeZ = -E.COIN_MAGNET_Z_BASE - magnet * E.COIN_MAGNET_Z_PER_LEVEL;
            if (magnet && entity.z > rangeZ && Math.abs(entity.x - p.x) < E.COIN_MAGNET_BASE_RADIUS + magnet) {
              entity.x += (p.x - entity.x) * Math.min(1, dt * E.COIN_MAGNET_PULL);
              break;
            }
          }
        }
      }
      return false;
    }

    _collideWithPlayers(entity) {
      const active = this._activePlayers();
      for (let i = 0; i < active.length; i += 1) {
        if (this._collideEntity(entity, active[i])) return true;
      }
      return false;
    }

    _collideEntity(entity, p) {
      const widths = { car: E.WIDTH_CAR, cut: E.WIDTH_CUT, kiosk: E.WIDTH_KIOSK, vodka: E.WIDTH_VODKA, coin: E.WIDTH_COIN, bonus: E.WIDTH_BONUS };
      const zs = { car: E.Z_CAR, cut: E.Z_CUT, kiosk: E.Z_KIOSK, vodka: E.Z_VODKA, coin: E.Z_COIN, bonus: E.Z_BONUS };
      if (!(entity.type in widths)) return false;
      const me = this._vehicleOf(p);
      const halfWidth = widths[entity.type] + (me.w - E.WIDTH_PLAYER_BASE) * E.WIDTH_PLAYER_PER_EXTRA;
      if (Math.abs(entity.z) >= me.l / 2 + zs[entity.type] || Math.abs(entity.x - p.x) >= halfWidth) return false;
      switch (entity.type) {
        case 'coin':
          p.c += 1;
          p.coinsEarned += E.COIN_VALUE;
          if (this._solo()) this.save.state.coins += E.COIN_VALUE;
          return true;
        case 'vodka':
          p.b += E.VODKA_VALUE;
          p.drunk = Math.min(E.VODKA_DRUNK_MAX, p.drunk + E.VODKA_DRUNK_STEP);
          return true;
        case 'bonus':
          this.applyBonus(p, entity.kind);
          return true;
        case 'kiosk':
          p.k += E.KIOSK_VALUE;
          this._loot(p);
          return true;
        case 'car':
        case 'cut':
          if (p.inv < 0) {
            p.hp -= 1;
            p.inv = P.INVINCIBILITY_TIME;
            return true;
          }
          return false;
        default:
          return false;
      }
    }

    _loot(p) {
      const roll = Math.random();
      if (roll < E.LOOT_COINS_CHANCE) {
        p.c += E.LOOT_COINS_AMOUNT;
        p.coinsEarned += E.LOOT_COINS_AMOUNT;
        if (this._solo()) this.save.state.coins += E.LOOT_COINS_AMOUNT;
        this._say(p, 'Из ларька: ' + E.LOOT_COINS_AMOUNT + ' монет');
      } else if (roll < E.LOOT_HEAL_CHANCE) {
        this.applyBonus(p, 'heal');
      } else {
        this.applyBonus(p, 'bribe');
      }
    }

    applyBonus(p, kind) {
      const chase = this.cop && this.cop.ph < 3 && this.cop.targetId === p.id;
      if (kind === 'nitro') {
        p.boost = P.BOOST_SECONDS;
        if (chase) this.cop.ph = 4;
        this._say(p, chase ? 'Ускорение! Погоня отстала' : 'Ускорение!');
      } else if (kind === 'heal') {
        p.hp = Math.min(p.maxHp, p.hp + 1);
        this._say(p, 'Кузов подлатали');
      } else if (kind === 'bribe') {
        p.stops = 0;
        if (chase) this.cop.ph = 4;
        this._say(p, 'Взятка принята, остановки обнулены');
      }
    }

    // ---------- ГИБДД ----------

    _toward(entity, axis, target, speed, dt) {
      entity[axis] += U.clamp(target - entity[axis], -speed * dt, speed * dt);
    }

    _updateCop(dt, dz) {
      const s = this.state;
      if (!this.cop) {
        s.copT -= dt;
        if (s.copT < 0) {
          const target = this._pickTarget();
          if (!target) return;
          this.cop = {
            x: target.x + (target.x > 0 ? -1 : 1) * P.CUT_SPAWN_X_OFFSET, z: P.CUT_SPAWN_Z,
            ph: 0, t: 0, rotY: 0, targetId: target.id
          };
        }
        return;
      }
      const c = this.cop;
      let target = this._player(c.targetId);
      if (!target || target.out) {
        target = this._pickTarget();
        if (!target) { this.cop = null; return; }
        c.targetId = target.id;
      }
      const me = this._vehicleOf(target);
      if (c.ph === 0) {
        c.z -= C.PASS_SPEED * dt;
        if (c.z < -me.l / 2 - C.BUSTED_Z_OFFSET) { c.ph = 1; c.t = C.CUT_ARC_TIME; }
      } else if (c.ph === 1) {
        this._toward(c, 'x', target.x, C.FOLLOW_SPEED, dt);
        c.t -= dt;
        if (c.t < 0) c.ph = 2;
      } else if (c.ph === 2) {
        c.z += C.LIFT_SPEED * dt;
        if (c.z > me.l / 2 + C.BUSTED_GAP) {
          c.ph = 0;
          c.x = target.x + (target.x > 0 ? -1 : 1) * P.CUT_SPAWN_X_OFFSET;
        }
      } else if (c.ph === 3) {
        c.z += dz;
        this._toward(c, 'x', c.x < 0 ? -C.COP_LEAVE_X : C.COP_LEAVE_X, C.COP_LEAVE_SPEED, dt);
      } else {
        c.z += C.FLEE_SPEED * dt;
      }
      if (c.ph < 3 && !target.dialog) {
        target.warn = c.ph === 2 ? 'ГИБДД тормозит! Объезжайте!' : 'За вами погоня ГИБДД!';
        if (this._copHitsTraffic(c)) {
          c.ph = 3;
          c.rotY = C.COP_LEAVE_YAW;
          this._say(target, 'ГИБДД врезались! Вы ушли от погони');
        } else if (c.ph > 0 && Math.abs(c.z) < me.l / 2 + C.COLLISION_Z_PAD &&
          Math.abs(c.x - target.x) < C.COLLISION_X_BASE + (me.w - E.WIDTH_PLAYER_BASE) * E.WIDTH_PLAYER_PER_EXTRA) {
          this._arrest(target);
          return;
        }
      }
      if (c.z > C.RETURN_Z) {
        this.cop = null;
        s.copT = C.RESUME_MIN + Math.random() * C.RESUME_RANDOM;
      }
    }

    _copHitsTraffic(c) {
      for (let i = 0; i < this.entities.length; i += 1) {
        const e = this.entities[i];
        if (e.type !== 'car' && e.type !== 'kiosk' && e.type !== 'cut' && e.type !== 'wreck') continue;
        const isVehicle = e.type !== 'kiosk';
        if (Math.abs(e.z - c.z) < C.HIT_WRECK_Z && Math.abs(e.x - c.x) < (isVehicle ? C.HIT_WRECK_X : C.HIT_WRECK_KIOSK_X)) return true;
      }
      return false;
    }

    _arrest(p) {
      const s = this.state;
      const fine = Math.min(20, this._availableCoins(p));
      p.stops += 1;
      this._deductCoins(p, fine);
      p.c = Math.max(0, p.c - fine);
      const maxed = p.stops >= C.STOP_LIMIT;
      if (this._solo()) {
        this.dialogOpen = true;
        this._persist();
        this._call('onDialog', { type: 'arrest', fine, stops: p.stops, maxed });
        return;
      }
      this.cop = null;
      s.copT = C.RESUME_MIN + Math.random() * C.RESUME_RANDOM;
      p.dialog = !maxed;
      p.inv = P.RESUME_INVINCIBILITY;
      if (maxed) p.out = true;
      this._call('onArrest', { playerId: p.id, fine, stops: p.stops, out: maxed });
    }

    _availableCoins(p) {
      return this._solo() ? this.save.state.coins : p.coinsEarned;
    }

    _deductCoins(p, fine) {
      if (this._solo()) this.save.state.coins = Math.max(0, this.save.state.coins - fine);
      else p.coinsEarned = Math.max(0, p.coinsEarned - fine);
    }

    ackArrest(playerId) {
      const p = this._player(playerId);
      if (!p) return;
      p.dialog = false;
      p.inv = P.RESUME_INVINCIBILITY;
    }

    resumeAfterArrest() {
      const s = this.state;
      this.cop = null;
      s.copT = C.RESUME_MIN + Math.random() * C.RESUME_RANDOM;
      const p = this.players[0];
      p.inv = P.RESUME_INVINCIBILITY;
      this.dialogOpen = false;
    }

    finishByRights() {
      this.dialogOpen = false;
      const p = this.players[0];
      if (p) p.out = true;
      this._finish('rights');
    }

    _checkRunEnd() {
      let alive = 0;
      for (let i = 0; i < this.players.length; i += 1) {
        const p = this.players[i];
        if (!p.out && p.hp <= 0) p.out = true;
        if (!p.out) alive += 1;
      }
      if (alive === 0) {
        this._finish(this._solo() ? 'wrecked' : 'finished');
      }
    }

    _finish(reason) {
      if (this.over) return;
      this.over = true;
      this.overReason = reason;
      this._call('onGameOver', { reason });
    }

    // ---------- Погода ----------

    _updateWeather(dt) {
      const s = this.state;
      if (!s.wet) return;
      s.rain -= dt;
      if (s.rain <= 0) {
        s.rain = 0;
        s.wet = false;
      }
    }

    triggerRain() {
      const s = this.state;
      if (s.wet) return;
      s.rain = 30;
      s.wet = true;
      const me = this.players[0];
      if (me) this._say(me, 'Пошёл дождь, дорога скользкая!');
    }

    // ---------- Встречи (только одиночная игра) ----------

    _visit(dt) {
      const s = this.state;
      const me = this.players[0];
      const km = Math.floor(s.d / 1000);
      if (km > s.km) {
        s.km = km;
        if (Math.random() < EV.KM_EVENT_DM) s.wantDm = true;
        if (Math.random() < EV.KM_EVENT_AL) s.wantAl = true;
        if (Math.random() < EV.KM_EVENT_EG) s.wantEg = true;
        if (Math.random() < EV.KM_EVENT_OP) s.wantOp = true;
        if (this.seasonKey !== 'winter' && Math.random() < EV.KM_EVENT_RAIN) this.triggerRain();
      }
      if (s.wantAl && !this.cop && (!this.visitor || this.visitor.ph > 1)) {
        s.wantAl = false;
        this.dialogOpen = true;
        this._call('onDialog', { type: 'hello' });
        return;
      }
      if (!this.visitor) {
        s.gadT -= dt;
        if (this.cop || !(s.wantDm || s.wantEg || s.wantOp || s.gadT < 0)) return;
        const who = s.wantDm ? 'dm' : s.wantEg ? 'eg' : s.wantOp ? 'op' : 'gad';
        const side = me.x > 0 ? -1 : 1;
        if (who === 'op') s.wantOp = false;
        if (who === 'dm') s.wantDm = false;
        if (who === 'eg') s.wantEg = false;
        this.visitor = { who, side, ph: 0, t: 0, x: me.x + side * EV.VISIT_SIDE_OFFSET, z: EV.VISIT_SPAWN_Z, rotY: 0 };
        const lines = { op: 'Рядом розовая машина…', eg: 'Подъезжает тёмно-зелёный Фольксваген…', dm: 'Рядом голубой ЛиАЗ…', gad: 'Сзади хасанит ВАЗ-2114!' };
        this._say(me, lines[who]);
        return;
      }
      const v = this.visitor;
      s.copT = Math.max(s.copT, C.VISIT_COP_HOLD);
      if (Math.abs(me.x + v.side * EV.VISIT_SIDE_OFFSET) > EV.VISIT_SIDE_LIMIT) v.side *= -1;
      if (v.ph === 0) {
        this._toward(v, 'x', me.x + v.side * EV.VISIT_SIDE_OFFSET, EV.VISIT_SIDE_CHANGE_SPEED, dt);
        v.z -= EV.VISIT_FOLLOW_SPEED * dt;
        if (v.z <= EV.VISIT_TAKEN_Z) {
          v.ph = 1;
          this.dialogOpen = true;
          this._call('onDialog', { type: 'visitor', who: v.who });
        }
      } else if (v.ph === 3) {
        v.t -= dt;
        const bad = this._findCutForVisitor(v.who);
        if (bad) {
          this._toward(v, 'x', bad.x, EV.MIRROR_DODGE_X, dt);
          this._toward(v, 'z', bad.z, EV.MIRROR_DODGE_SPEED, dt);
          if (Math.abs(bad.x - v.x) < EV.MIRROR_DODGE_RADIUS && Math.abs(bad.z - v.z) < EV.MIRROR_DODGE_Z) {
            bad.type = 'wreck';
            bad.rotY = EV.MIRROR_DODGE_YAW;
            bad.x = bad.x < 0 ? -9 : 9;
            this._say(me, v.who === 'eg' ? 'Накано протаранил чёрную иномарку!' : 'Гадиятов сбил чёрную иномарку!');
          }
        } else {
          this._toward(v, 'x', me.x + v.side * EV.VISIT_SIDE_OFFSET, EV.VISIT_SIDE_CHANGE_SPEED, dt);
          this._toward(v, 'z', EV.VISIT_TAKEN_Z, EV.VISIT_CLEAR_SPEED, dt);
        }
        if (v.t < 0) {
          v.ph = 2;
          this._say(me, v.who === 'eg' ? 'Накано уехал' : 'Гадиятов уехал за зеркалами');
        }
      } else if (v.ph === 4) {
        this._toward(v, 'x', me.x, EV.VISIT_SIDE_CHANGE_SPEED, dt);
        this._toward(v, 'z', -this._vehicleOf(me).l / 2 - EV.MIRROR_OFFSET_Z, EV.MIRROR_CLOSE_SPEED, dt);
        if (Math.abs(v.x - me.x) < EV.MIRROR_HIT_X && v.z < -this._vehicleOf(me).l / 2 - EV.MIRROR_HIT_Z) {
          me.hp -= 1;
          me.inv = P.INVINCIBILITY_TIME;
          v.ph = 2;
          this._say(me, 'Гадиятов подрезал вас! −1 прочность');
        }
      } else {
        v.z -= EV.VISIT_CLEAR_SPEED * dt;
        if (v.z < -EV.VISIT_CLEAR_DISTANCE) {
          this.visitor = null;
          if (v.who === 'gad') s.gadT = EV.GADGET_COOLDOWN + Math.random() * EV.GADGET_RANDOM;
        }
      }
    }

    _findCutForVisitor(who) {
      for (let i = 0; i < this.entities.length; i += 1) {
        const e = this.entities[i];
        if (e.type !== 'cut') continue;
        if (who !== 'eg' || e.z < 0) return e;
      }
      return null;
    }

    answerHello(yes) {
      this.dialogOpen = false;
      if (yes) {
        this.entities = this.entities.filter((e) => e.type !== 'cut');
        this.state.cut = EV.HELLO_CUT_FREEZE;
        this._say(this.players[0], 'Чёрные иномарки исчезли на 20 секунд');
      }
    }

    answerVisitor(who, value) {
      this.dialogOpen = false;
      const s = this.state;
      const me = this.players[0];
      const v = this.visitor;
      if (who === 'al' || !v) return;
      if (who === 'op') {
        if (value === 'pay' && this.save.state.coins >= EV.RACKET_PRICE) {
          this.save.state.coins -= EV.RACKET_PRICE;
          me.c = Math.max(0, me.c - EV.RACKET_PRICE);
          this._persist();
          this._say(me, 'ОПГей уехал');
        } else {
          s.rage = EV.RACKET_REFUSE_RAGE;
          s.cut = EV.RACKET_REFUSE_CUT;
          this._say(me, 'Иномарок стало больше!');
        }
        v.ph = 2;
      } else if (who === 'eg') {
        if (value === 'yes') {
          v.ph = 3;
          v.t = EV.TCK_COVER_TIME;
          this._say(me, 'Накано прикрывает вас 40 секунд');
        } else {
          v.ph = 2;
          this._say(me, 'Бусик уезжает');
        }
      } else if (who === 'dm') {
        if (value === 'coins') {
          me.c += EV.DM_GIFT_COINS;
          this.save.state.coins += EV.DM_GIFT_COINS;
          this._say(me, '+' + EV.DM_GIFT_COINS + ' монет');
        } else {
          this.applyBonus(me, value);
        }
        this._persist();
        v.ph = 2;
      } else if (who === 'gad') {
        if (value === 'yes') {
          v.ph = 3;
          v.t = EV.MIRROR_COVER_TIME;
          this._say(me, 'Гадиятов прикрывает вас 30 секунд');
        } else {
          v.ph = 4;
          this._say(me, '«Ну ладно…»');
        }
      }
    }

    // ---------- Снимки для сети и миграции хоста ----------

    toNetSnapshot(epoch, seq) {
      const r = (v) => U.roundTo(v, CFG.ROUND_PRECISION);
      const s = this.state;
      return {
        epoch, seq,
        state: {
          d: r(s.d), t: r(s.t), dz: r(s.dz), cut: r(s.cut), bonusT: r(s.bonusT), copT: r(s.copT),
          spawnAt: r(s.spawnAt), km: s.km, rain: r(s.rain), wet: s.wet, rage: r(s.rage), boost: s.boost,
          over: this.over, overReason: this.overReason
        },
        players: this.players.map((p) => ({
          id: p.id, name: p.name, vehicleId: p.vehicleId, upgrades: p.upgrades,
          x: r(p.x), vx: r(p.vx), hp: p.hp, maxHp: p.maxHp, c: p.c, b: p.b, k: p.k,
          coinsEarned: p.coinsEarned, boost: r(p.boost), stops: p.stops, drunk: r(p.drunk),
          inv: r(p.inv), out: p.out, dialog: p.dialog, msg: p.msg, msgT: r(p.msgT), warn: p.warn
        })),
        entities: this.entities.map((e) => Object.assign({}, e, {
          x: r(e.x), z: r(e.z), yaw: e.yaw == null ? 0 : r(e.yaw), spin: r(e.spin || 0)
        })),
        cop: this.cop ? Object.assign({}, this.cop, { x: r(this.cop.x), z: r(this.cop.z), t: r(this.cop.t) }) : null
      };
    }

    static fromSnapshot(snapshot, options) {
      const opts = Object.assign({}, options, { roster: [] });
      const sim = new ArcadeSimulation(opts);
      sim.players = snapshot.players.map((p) => Object.assign({}, p, { upgrades: Object.assign({}, p.upgrades) }));
      sim.state = Object.assign({}, snapshot.state);
      sim.state.msg = '';
      sim.state.msgT = 0;
      sim.state.warn = '';
      sim.entities = (snapshot.entities || []).map((e) => Object.assign({}, e));
      sim.nextId = 1;
      for (let i = 0; i < sim.entities.length; i += 1) sim.nextId = Math.max(sim.nextId, sim.entities[i].id + 1);
      sim.cop = snapshot.cop ? Object.assign({}, snapshot.cop) : null;
      sim.visitor = null;
      sim.over = Boolean(snapshot.state.over);
      sim.overReason = snapshot.state.overReason || null;
      sim.dialogOpen = false;
      sim.inputs.clear();
      return sim;
    }

    buildResults() {
      const s = this.state;
      const rows = this.players.map((p) => ({
        id: p.id, name: p.name, km: s.d, coins: p.c, bottles: p.b, kiosks: p.k,
        stops: p.stops, coinsEarned: p.coinsEarned, out: p.out, vehicleId: p.vehicleId
      }));
      rows.sort((a, b) => (b.coins + b.bottles * 2 + b.kiosks * 5) - (a.coins + a.bottles * 2 + a.kiosks * 5));
      for (let i = 0; i < rows.length; i += 1) rows[i].place = i + 1;
      return rows;
    }
  }

  PGS.ArcadeSimulation = ArcadeSimulation;
})(window.PGS = window.PGS || {});
