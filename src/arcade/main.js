/*
 * «Поездка по Пятижопску»: сборка аркадного режима с реалистичной графикой и P2P.
 * Здесь только экраны, ввод, фиксированный шаг, HUD и связка с ArcadeSession.
 */
(function (PGS) {
  'use strict';

  const CFG = PGS.ARCADE_CONFIG;
  const V = PGS.ARCADE_VEHICLES;
  const UP = CFG.UPGRADES;
  const N = PGS.CONFIG.NETWORK;
  const U = PGS.MathUtil;
  const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
  const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
  const PAUSE_KEYS = ['Escape', 'KeyP'];
  const MODE_MENU = 'menu';
  const MODE_SOLO = 'solo';
  const MODE_ONLINE = 'online';
  const SOLO_ID = 'solo';
  const HUD_INTERVAL_MS = CFG.HUD_INTERVAL * 1000;
  const OVERLAY_HTML = '<div class="eyebrow">Ошибка запуска</div><h2>Графика не запустилась</h2><p class="muted">WebGL недоступен или отключён. Включите аппаратное ускорение и перезагрузите страницу.</p><button class="main" type="button" data-act="reload">Перезагрузить</button>';

  class ArcadeApp {
    constructor() {
      this.save = new PGS.ArcadeSave();
      this.keys = { left: false, right: false };
      this.touch = { left: false, right: false };
      this.driving = false;
      this.mode = MODE_MENU;
      this.overlayState = 'loading';
      this.paused = false;
      this.acc = 0;
      this.last = 0;
      this.lastHudAt = 0;
      this.shots = {};
      this.session = null;
      this.sim = null;
      this.previewSim = null;
      this.roomCode = null;
      this.roomAsCreator = false;
      this.leaving = false;
      this.eliminated = false;
      this.arrestPayload = null;
      this.rewardEpochs = new Set();
      this.ui = new PGS.ArcadeUI({ onAction: (action, dataset, values) => this._handleAction(action, dataset, values) });
      this.previewSim = new PGS.ArcadeSimulation({ mode: 'solo', save: this.save, hooks: {} });
      try {
        this.materials = new PGS.MaterialLibrary();
        this.view = new PGS.ArcadeView(document.getElementById('arcade-scene'), this.materials);
      } catch (error) {
        console.error('Ошибка запуска графики:', error);
        this.ui.show('fatal', OVERLAY_HTML);
        return;
      }
      this._bindInput();
      this._bindContext();
      this._frame = (now) => this._tick(now);
      requestAnimationFrame(this._frame);
      PGS.arcadeApp = this;
      this.ui.show('loading', '<div class="eyebrow">Загрузка</div><h2>Готовим автопарк…</h2><p class="muted">Распаковываем модели транспорта и текстуры трассы.</p>');
      this.view.ready.then(() => {
        const invite = this._parseRoomFromUrl();
        if (invite) this._enterNetwork(invite, false);
        else this._showMenu();
      });
    }

    // ---------- Ввод ----------

    _bindContext() {
      const canvas = document.getElementById('arcade-scene');
      canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        this.driving = false;
        this.ui.setPlaying(false);
        this.overlayState = 'fatal';
        this.ui.show('fatal', '<div class="eyebrow">Ошибка</div><h2>Графический контекст потерян</h2><p class="muted">Нажмите «Перезагрузить», чтобы продолжить.</p><button class="main" type="button" data-act="reload">Перезагрузить</button>');
      }, false);
    }

    _isTyping(event) {
      const target = event.target;
      if (!target) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    _bindInput() {
      window.addEventListener('keydown', (event) => {
        if (this._isTyping(event)) return;
        if (PAUSE_KEYS.indexOf(event.code) !== -1) {
          event.preventDefault();
          if (!event.repeat) this._togglePause();
          return;
        }
        if (!this.driving) return;
        if (LEFT_KEYS.indexOf(event.code) !== -1) { event.preventDefault(); this.keys.left = true; }
        else if (RIGHT_KEYS.indexOf(event.code) !== -1) { event.preventDefault(); this.keys.right = true; }
      });
      window.addEventListener('keyup', (event) => {
        if (LEFT_KEYS.indexOf(event.code) !== -1) this.keys.left = false;
        if (RIGHT_KEYS.indexOf(event.code) !== -1) this.keys.right = false;
      });
      window.addEventListener('blur', () => this._clearKeys());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this._clearKeys(); });
      this._bindPad('L', 'left');
      this._bindPad('R', 'right');
    }

    _bindPad(id, side) {
      const button = document.getElementById(id);
      if (!button) return;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (!this.driving) return;
        try { button.setPointerCapture(event.pointerId); } catch (error) { /* синтетическое событие */ }
        this.touch[side] = true;
        button.classList.add('pressed');
      });
      const release = (event) => {
        if (event) event.preventDefault();
        this.touch[side] = false;
        button.classList.remove('pressed');
      };
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
    }

    _clearKeys() {
      this.keys.left = false;
      this.keys.right = false;
      this.touch.left = false;
      this.touch.right = false;
    }

    _setDriving(on) {
      this.driving = Boolean(on);
      if (!this.driving) this._clearKeys();
    }

    _inputState() {
      if (!this.driving) return { left: false, right: false };
      return { left: this.keys.left || this.touch.left, right: this.keys.right || this.touch.right };
    }

    // ---------- Адресация комнат ----------

    _parseRoomFromUrl() {
      const hash = window.location.hash || '';
      if (hash.indexOf(N.ROOM_HASH_PREFIX) !== 0) return null;
      const code = hash.slice(N.ROOM_HASH_PREFIX.length).toUpperCase();
      if (code.length !== N.ROOM_CODE_LENGTH) return null;
      for (let i = 0; i < code.length; i += 1) {
        if (N.ROOM_ALPHABET.indexOf(code[i]) === -1) return null;
      }
      return code;
    }

    _generateRoomCode() {
      const length = N.ROOM_CODE_LENGTH;
      const alphabet = N.ROOM_ALPHABET;
      const bytes = new Uint32Array(length);
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') window.crypto.getRandomValues(bytes);
      else for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * alphabet.length);
      let code = '';
      for (let i = 0; i < length; i += 1) code += alphabet[bytes[i] % alphabet.length];
      return code;
    }

    _setRoomHash(code) {
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search + N.ROOM_HASH_PREFIX + code); }
      catch (error) { window.location.hash = N.ROOM_HASH_PREFIX + code; }
    }

    _clearRoomHash() {
      if ((window.location.hash || '').indexOf(N.ROOM_HASH_PREFIX) !== 0) return;
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); }
      catch (error) { window.location.hash = ''; }
    }

    // ---------- Фон и меню ----------

    _buildPreviewView() {
      this.previewSim.startRun();
      this.view.build(this.previewSim, this.save.state.season, this.save.state.veh);
    }

    _showMenu() {
      this.mode = MODE_MENU;
      this.paused = false;
      this.sim = null;
      this.eliminated = false;
      this.arrestPayload = null;
      this.overlayState = 'menu';
      this._setDriving(false);
      this._clearRoomHash();
      this._buildPreviewView();
      this.ui.setPlaying(false);
      this.ui.renderMenu(this.save.state);
    }

    _renderMenuOverlay() {
      this.overlayState = 'menu';
      this.mode = MODE_MENU;
      this._setDriving(false);
      this.ui.renderMenu(this.save.state);
    }

    // ---------- Действия UI ----------

    _handleAction(action, dataset, values) {
      switch (action) {
        case 'start': this._startSolo(); break;
        case 'network': this._enterNetwork(null, true); break;
        case 'pause': this._togglePause(); break;
        case 'resume': this._resumeFromOverlay(); break;
        case 'restart': this._startSolo(); break;
        case 'pause-restart': this._restartFromPause(); break;
        case 'to-menu': this._leaveToMenu(); break;
        case 'menu': this._showMenu(); break;
        case 'lobby-leave': this._leaveToMenu(); break;
        case 'reload': window.location.reload(); break;
        case 'shop': this._showShop(); break;
        case 'fleet': this._showFleet(); break;
        case 'settings': this._openSettings(); break;
        case 'settings-cancel': this._closeSettings(); break;
        case 'settings-save': this._saveSettings(values || {}); break;
        case 'set-season': this._setSeason(values && values.value); break;
        case 'pick': this._pickVehicle(dataset.veh); break;
        case 'card': this._showCard(dataset.veh); break;
        case 'select-veh': this._selectVehicle(dataset.veh); break;
        case 'open-ups': this.overlayState = 'ups'; this.ui.renderUps(this.save.state, dataset.veh); break;
        case 'buy': this._buyUpgrade(dataset.veh, dataset.up); break;
        case 'open-rubber': this.overlayState = 'rubber'; this.ui.renderRubber(this.save.state, dataset.veh); break;
        case 'fit': this._fitTire(dataset.veh, dataset.tire); break;
        case 'hello': this.sim.answerHello(dataset.yes === '1'); this._resumeAfterDialog(); break;
        case 'visit': this.sim.answerVisitor(dataset.who, dataset.value); this._resumeAfterDialog(); break;
        case 'arrest-next': this._arrestNext(); break;
        case 'record-save': this._recordRun(values && values.name); break;
        case 'lobby-copy': this._copyInvite(); break;
        case 'lobby-start': this._lobbyStart(); break;
        case 'lobby-retry': this._retryNetwork(); break;
        case 'chat-send': this._sendChat(values && values.text); break;
        case 'results-again': this._resultsAgain(); break;
        case 'results-lobby': this._resultsLobby(); break;
        case 'spectate': this._spectate(); break;
        default: break;
      }
    }

    _openSettings() {
      this._settingsReturn = this.overlayState === 'pause' ? 'pause' : 'menu';
      this.overlayState = 'settings';
      this.ui.renderSettings({
        name: this.save.state.name, quality: 'auto',
        sound: true, fromMenu: this.mode === MODE_MENU
      });
    }

    _closeSettings() {
      const back = this._settingsReturn;
      this._settingsReturn = null;
      if (back === 'pause' && this.mode === MODE_SOLO) {
        this.overlayState = 'pause';
        this.ui.renderPause({ online: false, isHost: true });
      } else {
        this._renderMenuOverlay();
      }
    }

    _saveSettings(values) {
      this.save.state.name = String(values.name == null ? '' : values.name).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 14) || CFG.SAVE_SCHEMA_DEFAULT.name;
      this.save.save();
      this.overlayState = 'settings';
      this.ui.toast('Имя сохранено');
      this.ui.renderSettings(this.save.state);
    }

    _setSeason(season) {
      if (typeof season !== 'string' || !Object.prototype.hasOwnProperty.call(CFG.SEASONS, season)) return;
      this.save.state.season = season;
      this.save.save();
      this._buildPreviewView();
      this.ui.renderSettings({ name: this.save.state.name, quality: 'auto', sound: true, fromMenu: true });
    }

    _ensureShots(ids) {
      for (let i = 0; i < ids.length; i += 1) {
        if (!this.shots[ids[i]]) this.shots[ids[i]] = this.view.snapshotVehicle(ids[i]);
      }
    }

    _showShop() {
      const ids = Object.keys(V).filter((id) => V[id].n);
      this._ensureShots(ids);
      this.overlayState = 'shop';
      this.ui.renderShop(this.save.state, this.shots);
    }

    _showFleet() {
      this._ensureShots(this.save.state.own.filter((id) => V[id]));
      this.overlayState = 'fleet';
      this.ui.renderFleet(this.save.state, this.shots);
    }

    _showCard(id) {
      if (!V[id] || this.save.state.own.indexOf(id) === -1) return;
      this._ensureShots([id]);
      this.overlayState = 'card';
      this.ui.renderCard(this.save.state, id, this.shots);
    }

    _pickVehicle(id) {
      const v = V[id];
      if (!v || !v.n) return;
      if (this.save.state.own.indexOf(id) === -1) {
        if (this.save.state.coins < v.p) return;
        this.save.state.coins -= v.p;
        this.save.state.own.push(id);
      }
      this.save.state.veh = id;
      this.save.save();
      this._buildPreviewView();
      this._showShop();
    }

    _selectVehicle(id) {
      if (this.save.state.own.indexOf(id) === -1) return;
      this.save.state.veh = id;
      this.save.save();
      this._buildPreviewView();
      this._showFleet();
    }

    _buyUpgrade(id, key) {
      if (!UP[key] || this.save.state.own.indexOf(id) === -1) return;
      const level = this.save.upgrades(id);
      const current = level[key] || 0;
      const price = UP[key].basePrice * (current + 1);
      if (current >= UP[key].maxLevel || this.save.state.coins < price) return;
      this.save.state.coins -= price;
      level[key] = current + 1;
      this.save.save();
      this.ui.renderUps(this.save.state, id);
    }

    _fitTire(id, tire) {
      if (!CFG.TIRE_LABELS[tire] || this.save.state.own.indexOf(id) === -1) return;
      const level = this.save.upgrades(id);
      const owned = level.tires || [];
      if (owned.indexOf(tire) === -1) {
        if (this.save.state.coins < CFG.TIRE_PRICE) return;
        this.save.state.coins -= CFG.TIRE_PRICE;
        owned.push(tire);
        level.tires = owned;
      }
      level.tire = tire;
      this.save.save();
      this.ui.renderRubber(this.save.state, id);
    }

    // ---------- Одиночный заезд ----------

    _soloHooks() {
      return {
        onSave: () => this.save.save(),
        onDialog: (payload) => this._handleSoloDialog(payload),
        onGameOver: () => this._handleSoloGameOver()
      };
    }

    _startSolo() {
      this.mode = MODE_SOLO;
      this.sim = new PGS.ArcadeSimulation({ mode: 'solo', save: this.save, hooks: this._soloHooks() });
      this.acc = 0;
      this.paused = false;
      this.overlayState = null;
      this.eliminated = false;
      this.ui.hide();
      this.ui.setPlaying(true);
      this.ui.resetHudCache();
      this.view.build(this.sim, this.save.state.season, this.save.state.veh);
      this._setDriving(true);
    }

    _stepSolo(dt) {
      const sim = this.sim;
      const fixed = CFG.FIXED_DT;
      this.acc = Math.min(this.acc + dt, CFG.MAX_FRAME_DT);
      let steps = 0;
      const input = this._inputState();
      while (this.acc >= fixed && steps < CFG.MAX_STEPS_PER_FRAME) {
        this.acc -= fixed;
        sim.setInput(SOLO_ID, input);
        sim.step(fixed);
        steps += 1;
        if (sim.over || sim.dialogOpen) { this.acc = 0; break; }
      }
    }

    _handleSoloDialog(payload) {
      this.acc = 0;
      this._setDriving(false);
      this.ui.setPlaying(false);
      if (payload.type === 'arrest') {
        this.overlayState = 'arrest';
        this.arrestPayload = payload;
        this.ui.renderArrest(payload);
      } else if (payload.type === 'visitor') {
        this.overlayState = 'visitor';
        this.ui.renderVisitor(payload, this.save.state);
      } else {
        this.overlayState = 'hello';
        this.ui.renderHello();
      }
    }

    _handleSoloGameOver() {
      const sim = this.sim;
      const p = sim.players[0];
      this.acc = 0;
      this.paused = false;
      this._setDriving(false);
      this.ui.setPlaying(false);
      this.overlayState = 'over';
      this.ui.renderOver(this.save.state, {
        reason: sim.overReason, dist: sim.state.d, coins: this.save.state.coins, bottles: p.b, kiosks: p.k
      });
    }

    _arrestNext() {
      if (this.mode === MODE_ONLINE) {
        this._ackOnlineArrest();
        return;
      }
      const sim = this.sim;
      if (sim.players[0].stops >= CFG.COP.STOP_LIMIT) {
        sim.finishByRights();
      } else {
        sim.resumeAfterArrest();
        this._resumeAfterDialog();
      }
    }

    _resumeAfterDialog() {
      this.paused = false;
      this.acc = 0;
      this.overlayState = null;
      this.ui.hide();
      this.ui.setPlaying(true);
      this.ui.resetHudCache();
      this._setDriving(true);
    }

    _recordRun(name) {
      const clean = String(name == null ? '' : name).trim().slice(0, 14) || CFG.SAVE_SCHEMA_DEFAULT.name;
      this.save.state.name = clean;
      const p = this.sim.players[0];
      this.save.recordRun(clean, this.sim.state.d, p.b);
      this._showMenu();
    }

    // ---------- P2P-сессия ----------

    _sessionCallbacks() {
      return {
        onLobby: (view) => this._onLobby(view),
        onRunStart: () => this._onRunStart(),
        onRunEnd: (view) => this._onRunEnd(view),
        onReturnToLobby: () => this._onReturnToLobby(),
        onLocalArrest: (payload) => this._onLocalArrest(payload),
        onToast: (text, kind) => { if (text) this.ui.toast(text); }
      };
    }

    _enterNetwork(inviteCode, asCreator) {
      if (this.leaving) return;
      const code = inviteCode || this._generateRoomCode();
      this.roomCode = code;
      this.roomAsCreator = Boolean(asCreator && !inviteCode);
      this.mode = MODE_ONLINE;
      this.overlayState = 'lobby';
      this.eliminated = false;
      this.paused = false;
      this._setDriving(false);
      this.ui.setPlaying(false);
      this._setRoomHash(code);
      this._buildPreviewView();
      if (!this.session) {
        this.session = new PGS.ArcadeSession({ save: this.save, seasonKey: this.save.state.season, callbacks: this._sessionCallbacks() });
      }
      this.session.connect(code, this.roomAsCreator);
    }

    _retryNetwork() {
      if (!this.session) { this._enterNetwork(this.roomCode, this.roomAsCreator); return; }
      this.session.connect(this.roomCode, this.roomAsCreator);
    }

    _onLobby(view) {
      if (this.leaving || this.mode !== MODE_ONLINE || !this.session) return;
      if (this.session.phase !== 'lobby') return;
      this.overlayState = 'lobby';
      this._setDriving(false);
      this.ui.setPlaying(false);
      this.ui.renderLobby(view);
    }

    _onRunStart() {
      if (this.leaving || this.mode !== MODE_ONLINE || !this.session) return;
      this.overlayState = null;
      this.eliminated = false;
      this.paused = false;
      this.acc = 0;
      this.arrestPayload = null;
      this.ui.hide();
      this.ui.setPlaying(true);
      this.ui.resetHudCache();
      const base = this.session.role === 'host' && this.session.sim ? this.session.sim : this.previewSim;
      if (base === this.previewSim) this.previewSim.startRun();
      this.view.build(base, this.session.seasonKey, this.save.state.veh);
      this._setDriving(true);
    }

    _onRunEnd(view) {
      if (this.leaving || this.mode !== MODE_ONLINE || !this.session) return;
      this.overlayState = 'results';
      this._setDriving(false);
      this.ui.setPlaying(false);
      const epoch = view.epoch == null ? this.session.currentEpoch : view.epoch;
      if (!this.rewardEpochs.has(epoch)) {
        this.rewardEpochs.add(epoch);
        const row = (view.results || []).find((r) => r.id === this.session.selfId);
        if (row && row.coinsEarned > 0) {
          this.save.state.coins += row.coinsEarned;
          this.save.save();
        }
      }
      this.ui.renderOnlineResults(view);
    }

    _onReturnToLobby() {
      if (this.leaving || this.mode !== MODE_ONLINE || !this.session) return;
      this.overlayState = 'lobby';
      this.eliminated = false;
      this._setDriving(false);
      this.ui.setPlaying(false);
      this.ui.resetHudCache();
      this._buildPreviewView();
      if (this.session.phase === 'lobby') this.ui.renderLobby(this.session.getLobbyView());
    }

    _onLocalArrest(payload) {
      if (this.leaving || this.mode !== MODE_ONLINE) return;
      this.arrestPayload = payload;
      this.overlayState = 'arrest';
      this._setDriving(false);
      this.ui.setPlaying(false);
      this.ui.renderArrest({ fine: payload.fine, stops: payload.stops, out: payload.out, maxed: false });
    }

    _ackOnlineArrest() {
      const payload = this.arrestPayload;
      this.arrestPayload = null;
      if (this.session) this.session.ackArrest();
      if (payload && payload.out) {
        this.eliminated = true;
        this.overlayState = 'eliminated';
        this._setDriving(false);
        this.ui.setPlaying(false);
        this.ui.renderEliminated();
      } else {
        this._resumeAfterDialog();
      }
    }

    _spectate() {
      this.overlayState = null;
      this.ui.hide();
      this.ui.setPlaying(true);
      this.ui.resetHudCache();
      this._setDriving(false);
    }

    _lobbyStart() {
      if (!this.session || this.session.role !== 'host') return;
      if (!this.session.startRun(false)) this.ui.toast('Сейчас нельзя начать заезд. Подождите немного.');
    }

    _copyInvite() {
      const url = this.session && this.session.inviteUrl ? this.session.inviteUrl : (this.roomCode ? window.location.href : '');
      if (!url) return;
      const fallback = () => {
        const input = document.getElementById('invite-link');
        if (!input) return false;
        input.focus();
        input.select();
        try { return document.execCommand('copy'); } catch (error) { return false; }
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(url).then(
          () => this.ui.toast('Ссылка-приглашение скопирована'),
          () => { if (fallback()) this.ui.toast('Ссылка-приглашение скопирована'); else this.ui.toast('Не удалось скопировать. Выделите ссылку вручную.'); }
        );
      } else if (fallback()) this.ui.toast('Ссылка-приглашение скопирована');
      else this.ui.toast('Буфер обмена недоступен. Выделите ссылку вручную.');
    }

    _sendChat(text) {
      if (!this.session) return;
      this.session.sendChat(text);
      const input = document.getElementById('lobby-chat-input');
      if (input) { input.value = ''; input.focus(); }
    }

    _resultsAgain() {
      if (this.mode === MODE_ONLINE && this.session && this.session.role === 'host') {
        if (!this.session.startRun(false)) this.ui.toast('Не удалось запустить новый заезд.');
      }
    }

    _resultsLobby() {
      if (this.mode === MODE_ONLINE && this.session && this.session.role === 'host') this.session.returnToLobby();
    }

    async _leaveToMenu() {
      if (this.leaving) return;
      this.leaving = true;
      this.overlayState = 'loading';
      this._setDriving(false);
      const session = this.session;
      this.session = null;
      if (session) { try { await session.leave(); } catch (error) { console.warn('Ошибка выхода из комнаты:', error); } }
      this.leaving = false;
      this.rewardEpochs.clear();
      this._showMenu();
    }

    // ---------- Пауза ----------

    _togglePause() {
      if (!this.view) return;
      if (this.overlayState === 'pause') { this._resumeFromOverlay(); return; }
      if (this.overlayState === 'settings') { this._closeSettings(); return; }
      if (this.overlayState !== null) return;
      if (this.mode === MODE_SOLO) { this._openPause(false); return; }
      if (this.mode === MODE_ONLINE && this.session && this.session.phase === 'run') this._openPause(true);
    }

    _openPause(online) {
      this.acc = 0;
      if (online) this.paused = false;
      else this.paused = true;
      this.overlayState = 'pause';
      this._setDriving(false);
      this.ui.setPlaying(false);
      this.ui.renderPause({ online, isHost: online ? this.session.role === 'host' : true });
    }

    _resumeFromOverlay() {
      if (this.overlayState !== 'pause') return;
      this.overlayState = null;
      this.paused = false;
      this.acc = 0;
      this.ui.hide();
      this.ui.setPlaying(true);
      this._setDriving(true);
    }

    _restartFromPause() {
      if (this.mode === MODE_SOLO) { this._startSolo(); return; }
      if (this.mode === MODE_ONLINE && this.session && this.session.role === 'host') {
        this.session.startRun(true);
      }
    }

    // ---------- HUD и кадр ----------

    _localPlayer(world, localId) {
      if (!world || !world.players || !world.players.length) return null;
      for (let i = 0; i < world.players.length; i += 1) {
        if (world.players[i].id === localId) return world.players[i];
      }
      return world.players[0];
    }

    _hudModel(world, local, localId, online) {
      let players = null;
      if (online) {
        players = world.players.map((p) => ({
          id: p.id, name: p.name, coins: p.c, score: p.c + p.b * 2 + p.k * 5, out: Boolean(p.out), place: 1
        }));
        players.sort((a, b) => b.score - a.score);
        for (let i = 0; i < players.length; i += 1) players[i].place = i + 1;
      }
      return {
        d: world.state.d, c: local.c, b: local.b, k: local.k, hp: local.hp, stops: local.stops,
        boost: local.boost, msg: local.msg, msgT: local.msgT, warn: local.warn,
        players, localId
      };
    }

    _tickSolo(dt, now) {
      if (this.overlayState === null && !this.paused && this.sim) {
        this._stepSolo(dt);
      }
      this.view.render(this.sim, dt, now, SOLO_ID);
      if (this.sim && !this.sim.over && this.overlayState === null) {
        if (now - this.lastHudAt >= HUD_INTERVAL_MS) {
          this.lastHudAt = now;
          this.ui.setHud(this._hudModel(this.sim, this.sim.players[0], SOLO_ID, false));
        }
      }
    }

    _tickOnline(dt, now) {
      if (!this.session) {
        this.view.render(this.previewSim, dt, now, SOLO_ID);
        return;
      }
      const input = this.overlayState === 'eliminated' || this.eliminated ? { left: false, right: false } : this._inputState();
      this.session.update(dt, input, now);
      if (this.leaving || !this.session) return;
      if (this.session.phase !== 'run') {
        this.view.render(this.previewSim, dt, now, SOLO_ID);
        return;
      }
      const world = this.session.getWorld(now);
      if (!world) {
        this.view.render(this.previewSim, dt, now, SOLO_ID);
        return;
      }
      const localId = this.session.selfId;
      this.view.render(world, dt, now, localId);
      const local = this._localPlayer(world, localId);
      if (!local) return;
      if (now - this.lastHudAt >= HUD_INTERVAL_MS) {
        this.lastHudAt = now;
        this.ui.setHud(this._hudModel(world, local, localId, true));
      }
    }

    _tick(now) {
      requestAnimationFrame(this._frame);
      if (!this.view) return;
      const rawDt = this.last === 0 ? 0 : Math.max(0, (now - this.last) / 1000);
      this.last = now;
      const dt = U.clamp(rawDt, 0, CFG.MAX_FRAME_DT);
      if (this.mode === MODE_MENU) {
        this.view.render(this.previewSim, dt, now, SOLO_ID);
      } else if (this.mode === MODE_SOLO && this.sim) {
        this._tickSolo(dt, now);
      } else if (this.mode === MODE_ONLINE) {
        this._tickOnline(dt, now);
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    if (typeof THREE === 'undefined') {
      document.getElementById('ui').hidden = false;
      document.getElementById('box').innerHTML = '<h2>Three.js не загрузился</h2><p>Проверьте файл vendor/three.min.js и перезагрузите страницу.</p>';
      return;
    }
    new ArcadeApp();
  });
})(window.PGS = window.PGS || {});
