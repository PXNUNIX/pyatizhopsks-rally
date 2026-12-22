/*
 * Совместимое сохранение исходной игры (localStorage 'volga').
 * Формат намеренно сохранён, чтобы старые монеты, машины, улучшения и рекорды не потерялись.
 */
(function (PGS) {
  'use strict';

  const CFG = PGS.ARCADE_CONFIG;
  const VEHICLES = PGS.ARCADE_VEHICLES;

  class ArcadeSave {
    constructor() {
      this.available = true;
      this.state = this._load();
    }

    _defaults() {
      return {
        coins: CFG.START_COINS,
        season: CFG.DEFAULT_SEASON,
        up: { engine: 0, steer: 0, armor: 0, magnet: 0 },
        top: [],
        name: CFG.SAVE_SCHEMA_DEFAULT.name,
        own: ['gaz24'],
        veh: 'gaz24',
        ups: { gaz24: { engine: 0, steer: 0, armor: 0 } }
      };
    }

    _load() {
      const result = this._defaults();
      let raw = null;
      try {
        raw = window.localStorage.getItem(CFG.STORAGE_KEY);
      } catch (error) {
        this.available = false;
        console.warn('localStorage недоступен — прогресс не сохранится:', error);
        return result;
      }
      if (!raw) return result;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') Object.assign(result, parsed);
      } catch (error) {
        console.warn('Старое сохранение повреждено — используется новое:', error);
        return result;
      }
      this._migrate(result);
      this._sanitize(result);
      return result;
    }

    // Перенос прогресса из старой схемы (общее улучшение -> улучшения по машинам).
    _migrate(save) {
      if (save.ups && typeof save.ups === 'object') return;
      const source = save.up && typeof save.up === 'object' ? save.up : {};
      const magnet = this._level(source.magnet);
      save.ups = {};
      const own = Array.isArray(save.own) ? save.own : [];
      for (let i = 0; i < own.length; i += 1) {
        const id = own[i];
        if (!VEHICLES[id]) continue;
        save.ups[id] = {
          engine: this._level(source.engine),
          steer: this._level(source.steer),
          armor: this._level(source.armor)
        };
      }
      if (magnet > 0) save.coins = this._coins(save.coins) + 10 * magnet * (magnet + 1);
      this._storeRaw(save);
    }

    _level(value) {
      const number = Number(value);
      return Number.isFinite(number) ? Math.max(0, Math.min(5, Math.round(number))) : 0;
    }

    _coins(value) {
      const number = Number(value);
      return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : 0;
    }

    _sanitize(save) {
      save.coins = this._coins(save.coins);
      if (!CFG.SEASONS[save.season]) save.season = CFG.DEFAULT_SEASON;
      save.name = String(save.name == null ? '' : save.name).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 14) || CFG.SAVE_SCHEMA_DEFAULT.name;
      save.own = Array.isArray(save.own) ? save.own.filter((id) => Boolean(VEHICLES[id])) : [];
      if (save.own.indexOf('gaz24') === -1) save.own.unshift('gaz24');
      save.own = Array.from(new Set(save.own));
      if (save.own.indexOf(save.veh) === -1) save.veh = 'gaz24';
      if (!save.ups || typeof save.ups !== 'object') save.ups = {};
      for (let i = 0; i < save.own.length; i += 1) {
        const id = save.own[i];
        if (!save.ups[id] || typeof save.ups[id] !== 'object') save.ups[id] = { engine: 0, steer: 0, armor: 0 };
        save.ups[id].engine = this._level(save.ups[id].engine);
        save.ups[id].steer = this._level(save.ups[id].steer);
        save.ups[id].armor = this._level(save.ups[id].armor);
      }
      if (!save.up || typeof save.up !== 'object') save.up = { engine: 0, steer: 0, armor: 0, magnet: 0 };
      save.top = Array.isArray(save.top) ? save.top
        .filter((row) => row && Number.isFinite(row.d))
        .map((row) => ({ n: String(row.n || 'Михалыч').slice(0, 14), d: Math.max(0, row.d), b: Math.max(0, Math.floor(Number(row.b) || 0)) }))
        .sort((a, b) => b.d - a.d)
        .slice(0, 5) : [];
    }

    _storeRaw(save) {
      try {
        window.localStorage.setItem(CFG.STORAGE_KEY, JSON.stringify(save));
      } catch (error) {
        this.available = false;
        console.warn('Не удалось сохранить прогресс:', error);
      }
    }

    save() {
      this._storeRaw(this.state);
    }

    upgrades(id) {
      if (!this.state.ups[id]) this.state.ups[id] = { engine: 0, steer: 0, armor: 0 };
      return this.state.ups[id];
    }

    recordRun(name, distance, bottles) {
      this.state.top.push({ n: name, d: distance, b: bottles });
      this.state.top.sort((a, b) => b.d - a.d);
      this.state.top.length = Math.min(5, this.state.top.length);
      this.save();
    }
  }

  PGS.ArcadeSave = ArcadeSave;
})(window.PGS = window.PGS || {});
