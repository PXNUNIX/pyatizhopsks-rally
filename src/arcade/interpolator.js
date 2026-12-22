/*
 * Буфер снимков аркадного мира для P2P-клиента.
 * Рендер идёт на INTERP_DELAY_MS позади получения снимков; позиции игроков,
 * сущностей и копов интерполируются линейно, при пропуске пакетов — короткая
 * экстраполяция по последней скорости.
 */
(function (PGS) {
  'use strict';

  const CONFIG = PGS.CONFIG;
  const N = CONFIG.NETWORK;
  const U = PGS.MathUtil;
  const STEP = PGS.ARCADE_CONFIG.FIXED_DT;

  class ArcadeInterpolator {
    constructor() {
      this.buffer = [];
      this.epoch = -1;
      this.lastSeq = -1;
      this.lastSnapshot = null;
    }

    reset() {
      this.buffer = [];
      this.epoch = -1;
      this.lastSeq = -1;
      this.lastSnapshot = null;
    }

    push(snapshot, nowMs) {
      if (!snapshot || !snapshot.state || !Array.isArray(snapshot.players)) return false;
      if (snapshot.epoch < this.epoch) return false;
      if (snapshot.epoch > this.epoch) {
        this.epoch = snapshot.epoch;
        this.buffer = [];
        this.lastSeq = -1;
      }
      if (snapshot.seq > 0 && this.lastSeq >= 0 && snapshot.seq <= this.lastSeq) return false;
      if (snapshot.seq > 0) this.lastSeq = snapshot.seq;
      this.lastSnapshot = snapshot;
      this.buffer.push({ t: nowMs / 1000, snapshot });
      while (this.buffer.length > N.INTERP_BUFFER_SIZE) this.buffer.shift();
      return true;
    }

    getLatest() {
      return this.lastSnapshot;
    }

    sample(nowMs) {
      if (!this.buffer.length) return this.lastSnapshot;
      const delay = N.INTERP_DELAY_MS / 1000;
      const renderTime = nowMs / 1000 - delay;
      const first = this.buffer[0];
      const last = this.buffer[this.buffer.length - 1];
      if (renderTime <= first.t) return first.snapshot;
      if (renderTime >= last.t) {
        if (last.snapshot.state.over) return last.snapshot;
        const ahead = Math.min(renderTime - last.t, N.MAX_EXTRAPOLATION_MS / 1000);
        return this._extrapolate(last.snapshot, ahead);
      }
      for (let i = this.buffer.length - 2; i >= 0; i -= 1) {
        const a = this.buffer[i];
        const b = this.buffer[i + 1];
        if (a.t <= renderTime && renderTime <= b.t) {
          const span = b.t - a.t;
          const k = span > 0 ? (renderTime - a.t) / span : 0;
          return this._interpolate(a.snapshot, b.snapshot, k);
        }
      }
      return last.snapshot;
    }

    _extrapolate(snapshot, ahead) {
      const speed = snapshot.state.dz / STEP;
      const shift = speed * ahead;
      const players = snapshot.players.map((p) => {
        const copy = Object.assign({}, p);
        copy.x = U.clamp(p.x + p.vx * ahead, -PGS.ARCADE_CONFIG.PLAYER.LANE_LIMIT, PGS.ARCADE_CONFIG.PLAYER.LANE_LIMIT);
        return copy;
      });
      const entities = snapshot.entities.map((e) => {
        const copy = Object.assign({}, e);
        copy.z += shift;
        return copy;
      });
      const cop = snapshot.cop ? Object.assign({}, snapshot.cop, { z: snapshot.cop.z + shift }) : null;
      const state = Object.assign({}, snapshot.state, { d: snapshot.state.d + shift });
      return { epoch: snapshot.epoch, seq: snapshot.seq, state, players, entities, cop };
    }

    _interpolate(a, b, k) {
      const aPlayers = new Map();
      for (let i = 0; i < a.players.length; i += 1) aPlayers.set(a.players[i].id, a.players[i]);
      const players = b.players.map((pb) => {
        const pa = aPlayers.get(pb.id);
        if (!pa) return pb;
        const out = Object.assign({}, pb);
        out.x = U.lerp(pa.x, pb.x, k);
        out.vx = U.lerp(pa.vx, pb.vx, k);
        return out;
      });
      const aEntities = new Map();
      for (let i = 0; i < a.entities.length; i += 1) aEntities.set(a.entities[i].id, a.entities[i]);
      const entities = b.entities.map((eb) => {
        const ea = aEntities.get(eb.id);
        if (!ea) return eb;
        const out = Object.assign({}, eb);
        out.x = U.lerp(ea.x, eb.x, k);
        out.z = U.lerp(ea.z, eb.z, k);
        out.yaw = U.lerp(ea.yaw || 0, eb.yaw || 0, k);
        out.spin = U.lerp(ea.spin || 0, eb.spin || 0, k);
        return out;
      });
      let cop = b.cop;
      if (a.cop && b.cop) {
        cop = Object.assign({}, b.cop, { x: U.lerp(a.cop.x, b.cop.x, k), z: U.lerp(a.cop.z, b.cop.z, k) });
      }
      const state = Object.assign({}, b.state, {
        d: U.lerp(a.state.d, b.state.d, k),
        dz: U.lerp(a.state.dz, b.state.dz, k),
        t: U.lerp(a.state.t, b.state.t, k)
      });
      return { epoch: b.epoch, seq: b.seq, state, players, entities, cop };
    }
  }

  PGS.ArcadeInterpolator = ArcadeInterpolator;
})(window.PGS = window.PGS || {});
