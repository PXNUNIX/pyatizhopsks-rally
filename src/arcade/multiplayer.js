/*
 * P2P-сессия аркадного режима: лобби по ссылке, автоматический хост,
 * миграция хоста, ввод клиентов 30 Гц по unreliable-каналу и снимки мира 20 Гц.
 * Хост авторитетен по позициям, столкновениям и счёту; клиенты только шлют ввод.
 */
(function (PGS) {
  'use strict';

  const CONFIG = PGS.CONFIG;
  const N = CONFIG.NETWORK;
  const CFG = PGS.ARCADE_CONFIG;
  const V = PGS.ARCADE_VEHICLES;
  const UP = CFG.UPGRADES;
  const RELAY = N.RELAY_TYPES;
  const U = PGS.MathUtil;
  const PHASE_LOBBY = 'lobby';
  const PHASE_RUN = 'run';
  const INPUT_INTERVAL = 1 / N.INPUT_SEND_HZ;
  const SNAPSHOT_INTERVAL = 1 / N.SNAPSHOT_SEND_HZ;
  const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
  const DEFAULT_NAME = 'Пилот';
  const NEUTRAL = Object.freeze({ left: false, right: false });

  class ArcadeSession {
    constructor(options) {
      this.save = options.save;
      this.callbacks = options.callbacks || {};
      this.seasonKey = options.seasonKey || CFG.DEFAULT_SEASON;
      this.maxPlayers = CFG.MAX_PLAYERS;
      this.adapter = new PGS.NetworkAdapter();
      this._simHooks = {
        onArrest: (payload) => this._onHostArrest(payload),
        onGameOver: (payload) => this._onHostGameOver(payload)
      };
      this._initState();
    }

    _initState() {
      this.adapter = new PGS.NetworkAdapter();
      this.selfId = null;
      this.hostId = null;
      this.role = 'idle';
      this.phase = PHASE_LOBBY;
      this.hostInRace = false;
      this.roomCode = null;
      this.inviteUrl = null;
      this.asCreator = false;
      this.leaving = false;
      this.lobbyPlayers = new Map();
      this.pings = new Map();
      this.chat = [];
      this.lastError = null;
      this.slowConnect = false;
      this.sim = null;
      this.interpolator = new PGS.ArcadeInterpolator();
      this.lastSnapshot = null;
      this.results = null;
      this.remoteInputs = new Map();
      this.roster = [];
      this.epochCounter = 0;
      this.currentEpoch = 0;
      this.endAnnounced = false;
      this.pendingArrest = false;
      this.accumulator = 0;
      this.inputSeq = 0;
      this.snapSeq = 0;
      this.chatSeq = 0;
      this.nextSnapshotAt = 0;
      this.nextInputAt = 0;
      this.electionAt = 0;
      this.electionRounds = 0;
      this.nextHeartbeatAt = 0;
      this.nextPingAt = 0;
      this.nextConnectHintAt = 0;
      this.lastHelloHostId = null;
      this.sendWarnings = 0;
    }

    _call(name) {
      const fn = this.callbacks[name];
      if (typeof fn !== 'function') return;
      const args = Array.prototype.slice.call(arguments, 1);
      try { fn.apply(null, args); } catch (error) { console.error('Ошибка обработчика сетевой сессии:', error); }
    }

    _now() { return performance.now(); }

    _sanitizeName(raw) {
      const clean = String(raw == null ? '' : raw).replace(CONTROL_CHARS, '').trim().slice(0, 14);
      return clean || DEFAULT_NAME;
    }

    _sanitizeText(raw) {
      return String(raw == null ? '' : raw).replace(CONTROL_CHARS, '').trim().slice(0, N.CHAT_MAX_LENGTH);
    }

    _sanitizeUpgrades(raw, vehicleId) {
      const src = raw && typeof raw === 'object' ? raw : {};
      const stored = vehicleId === this.save.state.veh ? this.save.upgrades(vehicleId) : {};
      const clampLevel = (value, max) => U.clamp(Math.round(Number(value) || 0), 0, max);
      const tire = src.tire || stored.tire || null;
      return {
        engine: clampLevel(src.engine == null ? stored.engine : src.engine, UP.engine.maxLevel),
        steer: clampLevel(src.steer == null ? stored.steer : src.steer, UP.steer.maxLevel),
        armor: clampLevel(src.armor == null ? stored.armor : src.armor, UP.armor.maxLevel),
        tire: CFG.TIRE_LABELS[tire] ? tire : null
      };
    }

    _localProfile() {
      const state = this.save.state;
      const vehicleId = V[state.veh] ? state.veh : 'gaz24';
      const stored = this.save.upgrades(vehicleId);
      return {
        name: this._sanitizeName(state.name),
        vehicleId,
        upgrades: {
          engine: stored.engine || 0, steer: stored.steer || 0, armor: stored.armor || 0,
          tire: CFG.TIRE_LABELS[stored.tire] ? stored.tire : null
        }
      };
    }

    _sanitizeProfile(data, fallbackName) {
      const src = data && typeof data === 'object' ? data : {};
      const vehicleId = V[src.vehicleId] ? src.vehicleId : 'gaz24';
      const upgrades = src.upgrades && typeof src.upgrades === 'object' ? src.upgrades : {};
      const clamp = (value, max) => U.clamp(Math.round(Number(value) || 0), 0, max);
      return {
        name: this._sanitizeName(src.name || fallbackName || DEFAULT_NAME),
        vehicleId,
        upgrades: {
          engine: clamp(upgrades.engine, UP.engine.maxLevel),
          steer: clamp(upgrades.steer, UP.steer.maxLevel),
          armor: clamp(upgrades.armor, UP.armor.maxLevel),
          tire: CFG.TIRE_LABELS[upgrades.tire] ? upgrades.tire : null
        }
      };
    }

    _buildInviteUrl(roomCode) {
      const base = window.location.href.split('#')[0];
      return base + N.ROOM_HASH_PREFIX + roomCode;
    }

    _profileOf(player) {
      return {
        id: player.id, name: player.name, vehicleId: player.vehicleId,
        upgrades: {
          engine: player.upgrades.engine || 0, steer: player.upgrades.steer || 0,
          armor: player.upgrades.armor || 0, tire: player.upgrades.tire || null
        }
      };
    }

    async connect(roomCode, asCreator) {
      await this.leave();
      this._initState();
      this.roomCode = roomCode;
      this.asCreator = Boolean(asCreator);
      this.inviteUrl = this._buildInviteUrl(roomCode);
      this.role = 'pending';
      this._emitLobby();
      const handlers = {
        onPeerJoin: (peerId) => this._handlePeerJoin(peerId),
        onPeerLeave: (peerId) => this._handlePeerLeave(peerId),
        onReliable: (peerId, data) => this._handleReliable(peerId, data),
        onFast: (peerId, kind, data) => this._handleFast(peerId, kind, data),
        onError: (error) => this._handleRoomError(error),
        onReliableError: (error) => this._handleSendError(error)
      };
      try {
        const result = await this.adapter.join(roomCode, handlers);
        if (this.leaving) { await this.adapter.leave(); return; }
        this.selfId = result.selfId;
        const profile = this._localProfile();
        this.lobbyPlayers.set(this.selfId, { id: this.selfId, name: profile.name, vehicleId: profile.vehicleId, upgrades: profile.upgrades, joinedAt: Date.now() });
        const now = this._now();
        this.nextHeartbeatAt = now + N.LOBBY_HEARTBEAT_MS;
        this.nextPingAt = now + N.PING_INTERVAL_MS;
        this.nextConnectHintAt = now + N.CONNECT_TIMEOUT_MS;
        this.adapter.attachPeers();
        if (this.asCreator) {
          this._promoteToHost('creator');
        } else {
          this.electionAt = now + N.HOST_ELECTION_DELAY_MS;
          this._sendHello();
        }
        this._emitLobby();
      } catch (error) {
        if (this.leaving) return;
        this._handleConnectFailure(error);
      }
    }

    _handleConnectFailure(error) {
      const code = error && error.code ? error.code : 'generic';
      const message = error && error.message ? error.message : N.ERROR_MESSAGES.generic;
      this.role = 'idle';
      this.lastError = { code, message };
      this._emitLobby();
      this.adapter.leave().catch(() => {});
      this.adapter = new PGS.NetworkAdapter();
    }

    _lobbyMessage() {
      return {
        type: RELAY.LOBBY,
        hostId: this.selfId,
        hostName: this._localProfile().name,
        racing: this.phase === PHASE_RUN,
        players: Array.from(this.lobbyPlayers.values()).map((p) => ({
          id: p.id, name: p.name, vehicleId: p.vehicleId, upgrades: p.upgrades, joinedAt: p.joinedAt
        }))
      };
    }

    _broadcastLobby() {
      if (this.role !== 'host' || this.leaving) return;
      this.adapter.sendReliable(this._lobbyMessage());
      this._emitLobby();
    }

    _sendLobbyTo(peerId) { this.adapter.sendReliable(this._lobbyMessage(), peerId); }

    _sendHello(targetPeerId) {
      if (this.leaving) return;
      this.adapter.sendReliable(Object.assign({ type: RELAY.HELLO }, this._localProfile()), targetPeerId || null);
    }

    _promoteToHost(reason) {
      const wasRun = this.phase === PHASE_RUN || this.hostInRace;
      const snapshot = this.lastSnapshot || this.interpolator.getLatest();
      const connected = new Set(this.adapter.getPeerIds());
      connected.add(this.selfId);
      for (const id of Array.from(this.lobbyPlayers.keys())) {
        if (!connected.has(id)) this.lobbyPlayers.delete(id);
      }
      if (!this.lobbyPlayers.has(this.selfId)) {
        const profile = this._localProfile();
        this.lobbyPlayers.set(this.selfId, { id: this.selfId, name: profile.name, vehicleId: profile.vehicleId, upgrades: profile.upgrades, joinedAt: Date.now() });
      }
      const now = this._now();
      this.role = 'host';
      this.hostId = this.selfId;
      this.electionAt = 0;
      this.electionRounds = 0;
      this.lastError = null;
      this.slowConnect = false;
      this.lastHelloHostId = null;
      this.nextHeartbeatAt = now + N.LOBBY_HEARTBEAT_MS;
      this.nextPingAt = now + N.PING_INTERVAL_MS;
      this.nextConnectHintAt = now + N.CONNECT_TIMEOUT_MS;
      const resumable = wasRun && snapshot && snapshot.state && !snapshot.state.over &&
        snapshot.players && snapshot.players.some((p) => connected.has(p.id));
      if (resumable) {
        this._resumeAsHost(snapshot, connected);
        return;
      }
      this._becomeLobbyHost(wasRun, reason);
    }

    _becomeLobbyHost(wasRun, reason) {
      this.phase = PHASE_LOBBY;
      this.sim = null;
      this.hostInRace = false;
      this.roster = [];
      this.results = null;
      this.endAnnounced = false;
      this.lastSnapshot = null;
      this.interpolator.reset();
      this.remoteInputs.clear();
      if (wasRun) {
        this.epochCounter += 1;
        this.currentEpoch = this.epochCounter;
        this.adapter.sendReliable({ type: RELAY.LOBBY_RETURN });
        this._call('onReturnToLobby');
        this._call('onToast', 'Хост вышел до конца заезда. Возвращаемся в лобби.', 'info');
      } else if (reason !== 'creator') {
        this._call('onToast', 'Вы стали хостом комнаты.', 'info');
      }
      this._broadcastLobby();
    }

    _resumeAsHost(snapshot, connected) {
      this.epochCounter = Math.max(this.epochCounter, Number(snapshot.epoch) || 0) + 1;
      this.currentEpoch = this.epochCounter;
      const roster = snapshot.players.map((p) => ({ id: p.id }));
      this.sim = PGS.ArcadeSimulation.fromSnapshot(snapshot, {
        mode: 'host', hooks: this._simHooks, seasonKey: this.seasonKey, roster
      });
      this.sim.players = this.sim.players.filter((p) => connected.has(p.id));
      for (let i = 0; i < this.sim.players.length; i += 1) {
        const p = this.sim.players[i];
        p.dialog = false;
        if (p.inv < 0.6) p.inv = 0.6;
      }
      if (this.sim.cop && this.sim.cop.targetId && !this.sim._player(this.sim.cop.targetId)) this.sim.cop = null;
      this.phase = PHASE_RUN;
      this.hostInRace = true;
      this.endAnnounced = false;
      this.results = null;
      this.lastSnapshot = null;
      this.interpolator.reset();
      this.remoteInputs.clear();
      this.accumulator = 0;
      this.snapSeq = 0;
      this.nextSnapshotAt = this._now() + SNAPSHOT_INTERVAL;
      this.roster = this.sim.players.map((p) => this._profileOf(p));
      this.adapter.sendReliable({
        type: RELAY.HOST_CLAIM, epoch: this.currentEpoch, hostId: this.selfId, phase: PHASE_RUN,
        seasonKey: this.seasonKey, roster: this.roster, snapshot: this.sim.toNetSnapshot(this.currentEpoch, 0)
      });
      this._broadcastLobby();
      this._call('onRunStart');
      this._call('onToast', 'Хост вышел. Вы приняли заезд — игра продолжается.', 'info');
    }

    _mergeLobbyPlayers(list) {
      const next = new Map();
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (!item || typeof item.id !== 'string' || !item.id) continue;
        const profile = this._sanitizeProfile(item, 'Пилот');
        next.set(item.id, {
          id: item.id, name: profile.name, vehicleId: profile.vehicleId, upgrades: profile.upgrades,
          joinedAt: typeof item.joinedAt === 'number' ? item.joinedAt : Date.now()
        });
      }
      if (this.selfId) {
        const local = this._localProfile();
        const me = next.get(this.selfId);
        if (me) { me.name = local.name; me.vehicleId = local.vehicleId; me.upgrades = local.upgrades; }
        else next.set(this.selfId, { id: this.selfId, name: local.name, vehicleId: local.vehicleId, upgrades: local.upgrades, joinedAt: Date.now() });
      }
      this.lobbyPlayers = next;
    }

    _handleLobbyMessage(senderId, data) {
      if (this.leaving || !data || typeof data !== 'object' || !data.hostId) return;
      if (data.hostId === this.selfId) return;
      if (this.role === 'host') {
        if (data.hostId < this.selfId) {
          this.role = 'client';
          this.hostId = data.hostId;
          if (this.phase === PHASE_RUN) {
            this.phase = PHASE_LOBBY;
            this.sim = null;
            this.hostInRace = false;
            this.interpolator.reset();
            this.lastSnapshot = null;
            this._call('onReturnToLobby');
          }
        } else {
          this._sendLobbyTo(senderId);
          return;
        }
      } else {
        const changedHost = this.hostId !== data.hostId;
        this.role = 'client';
        this.hostId = data.hostId;
        this.electionAt = 0;
        this.electionRounds = 0;
        this.lastError = null;
        if (changedHost) { this.lastHelloHostId = null; this.pings.clear(); }
      }
      if (this.phase === PHASE_LOBBY) this.hostInRace = Boolean(data.racing);
      this._mergeLobbyPlayers(Array.isArray(data.players) ? data.players : []);
      const now = this._now();
      this.slowConnect = false;
      this.nextConnectHintAt = now + N.CONNECT_TIMEOUT_MS;
      if (this.lastHelloHostId !== this.hostId) {
        this.lastHelloHostId = this.hostId;
        this._sendHello(this.hostId);
      }
      this._emitLobby();
    }

    _handleHello(senderId, data) {
      if (this.leaving || this.role !== 'host') return;
      const existing = this.lobbyPlayers.get(senderId);
      const profile = this._sanitizeProfile(data, existing ? existing.name : 'Пилот');
      if (existing) {
        existing.name = profile.name;
        existing.vehicleId = profile.vehicleId;
        existing.upgrades = profile.upgrades;
      } else {
        this.lobbyPlayers.set(senderId, { id: senderId, name: profile.name, vehicleId: profile.vehicleId, upgrades: profile.upgrades, joinedAt: Date.now() });
      }
      this.slowConnect = false;
      this._sendLobbyTo(senderId);
      this._broadcastLobby();
    }

    _handlePeerJoin(peerId) {
      if (this.leaving || !this.selfId) return;
      this.pings.delete(peerId);
      if (this.role === 'host') {
        if (!this.lobbyPlayers.has(peerId)) {
          this.lobbyPlayers.set(peerId, {
            id: peerId, name: DEFAULT_NAME, vehicleId: 'gaz24',
            upgrades: { engine: 0, steer: 0, armor: 0, tire: null }, joinedAt: Date.now()
          });
        }
        this.slowConnect = false;
        this._sendLobbyTo(peerId);
        this._broadcastLobby();
      } else {
        // Коллега по комнате появился — даём хосту время прислать лобби, а не выбираем себя раньше срока.
        if (this.role === 'pending') {
          this.electionAt = this._now() + N.HOST_ELECTION_DELAY_MS;
          this.electionRounds = 0;
        }
        this._sendHello(peerId);
      }
    }

    _handlePeerLeave(peerId) {
      if (this.leaving || !this.selfId) return;
      this.lobbyPlayers.delete(peerId);
      this.pings.delete(peerId);
      this.remoteInputs.delete(peerId);
      if (this.role === 'host') {
        if (this.sim && this.phase === PHASE_RUN && this.sim._player(peerId)) {
          this.sim.removePlayer(peerId);
        }
        this._broadcastLobby();
        return;
      }
      if (peerId === this.hostId) {
        this.hostId = null;
        this.role = 'pending';
        this.electionAt = this._now() + N.HOST_LEAVE_GRACE_MS;
        this.electionRounds = 0;
        this.lastHelloHostId = null;
        this._call('onToast', 'Хост вышел. Выбираем нового хоста…', 'info');
        this._emitLobby();
      }
    }

    _handleReliable(senderId, data) {
      if (this.leaving || !data || typeof data !== 'object') return;
      switch (data.type) {
        case RELAY.LOBBY: this._handleLobbyMessage(senderId, data); break;
        case RELAY.HELLO: this._handleHello(senderId, data); break;
        case RELAY.CHAT: this._handleChat(senderId, data); break;
        case RELAY.RACE_START: this._handleRunStart(senderId, data); break;
        case RELAY.RACE_END: this._handleRunEnd(senderId, data); break;
        case RELAY.LOBBY_RETURN: this._handleLobbyReturn(senderId); break;
        case RELAY.HOST_CLAIM: this._handleHostClaim(senderId, data); break;
        case RELAY.ARREST: this._handleArrestMessage(senderId, data); break;
        case RELAY.ACK: this._handleAck(senderId); break;
        default: break;
      }
    }

    _handleRoomError(error) {
      if (this.leaving) return;
      const code = error && error.code ? error.code : 'generic';
      console.warn('Сетевая ошибка Trystero:', code, error && error.message);
      if (code === 'relay-failed') {
        this.lastError = { code: 'relayFailed', message: N.ERROR_MESSAGES.relayFailed };
        this._emitLobby();
      } else if (code === 'room-full') {
        this.lastError = { code: 'room-full', message: 'Комната заполнена: максимум ' + this.maxPlayers + ' пилотов.' };
        this._emitLobby();
      } else if (code === 'peer-connect-failed') {
        this._call('onToast', 'Не удалось установить прямое WebRTC-соединение с игроком (NAT или файрвол).', 'error');
      } else if (code === 'decrypt-failed' || code === 'handshake-failed') {
        this.lastError = { code, message: 'Не удалось согласовать соединение. Убедитесь, что у всех игроков одна версия игры.' };
        this._emitLobby();
      } else if (code === 'banned') {
        this.lastError = { code, message: 'Хост отклонил подключение.' };
        this._emitLobby();
      }
    }

    _handleSendError(error) {
      if (this.sendWarnings >= 1) return;
      this.sendWarnings += 1;
      console.warn('Не удалось отправить reliable-сообщение:', error);
    }

    _handleFast(senderId, kind, data) {
      if (this.leaving || !data) return;
      if (kind === N.FAST_KIND_INPUT) {
        if (this.role !== 'host' || this.phase !== PHASE_RUN || !this.sim) return;
        if (!this.sim._player(senderId)) return;
        this.remoteInputs.set(senderId, { left: Boolean(data.left), right: Boolean(data.right) });
      } else if (kind === N.FAST_KIND_STATE) {
        if (this.role !== 'client' || this.phase !== PHASE_RUN || senderId !== this.hostId) return;
        if (this.interpolator.push(data, this._now())) {
          this.lastSnapshot = data;
          this.currentEpoch = data.epoch;
          this.epochCounter = Math.max(this.epochCounter, data.epoch);
        }
      }
    }

    _handleChat(senderId, data) {
      const text = this._sanitizeText(data && data.text);
      if (!text) return;
      const player = this.lobbyPlayers.get(senderId);
      const name = player ? player.name : DEFAULT_NAME;
      this.chatSeq += 1;
      this.chat.push({ id: 'r' + this.chatSeq, name, text, ts: Date.now(), self: false });
      if (this.chat.length > N.CHAT_HISTORY) this.chat.shift();
      if (this.phase === PHASE_RUN) this._call('onToast', name + ': ' + text, 'info');
      else this._emitLobby();
    }

    _handleRunStart(senderId, data) {
      if (this.leaving || !data || this.role === 'host') return;
      if (this.hostId && this.hostId !== senderId) return;
      this.role = 'client';
      this.hostId = senderId;
      if (!this.lobbyPlayers.has(senderId)) {
        this.lobbyPlayers.set(senderId, { id: senderId, name: DEFAULT_NAME, vehicleId: 'gaz24', upgrades: { engine: 0, steer: 0, armor: 0, tire: null }, joinedAt: Date.now() });
      }
      const roster = Array.isArray(data.roster) ? data.roster : [];
      if (roster.length && !roster.some((p) => p.id === this.selfId)) {
        this.phase = PHASE_LOBBY;
        this.hostInRace = true;
        this._emitLobby();
        return;
      }
      this.roster = roster;
      if (data.seasonKey && CFG.SEASONS[data.seasonKey]) this.seasonKey = data.seasonKey;
      this.currentEpoch = Number(data.epoch) || this.epochCounter + 1;
      this.epochCounter = Math.max(this.epochCounter, this.currentEpoch);
      this.interpolator.reset();
      this.lastSnapshot = null;
      this.results = null;
      this.phase = PHASE_RUN;
      this.hostInRace = true;
      this.endAnnounced = false;
      this.pendingArrest = false;
      this.electionAt = 0;
      this.electionRounds = 0;
      this.lastError = null;
      this.nextInputAt = this._now();
      this._call('onRunStart');
    }

    _handleRunEnd(senderId, data) {
      if (this.leaving || !data || this.role !== 'client' || senderId !== this.hostId) return;
      if (this.phase !== PHASE_RUN) return;
      if (data.epoch != null && data.epoch < this.currentEpoch) return;
      this.endAnnounced = true;
      this.results = { mode: 'online', results: Array.isArray(data.results) ? data.results : [], localId: this.selfId, isHost: false, epoch: this.currentEpoch };
      this._call('onRunEnd', this.results);
    }

    _handleLobbyReturn(senderId) {
      if (this.leaving || this.role !== 'client' || senderId !== this.hostId) return;
      if (this.phase !== PHASE_RUN) return;
      this.phase = PHASE_LOBBY;
      this.hostInRace = false;
      this.lastSnapshot = null;
      this.results = null;
      this.roster = [];
      this.interpolator.reset();
      this.endAnnounced = false;
      this.pendingArrest = false;
      this._call('onReturnToLobby');
      this._emitLobby();
    }

    _handleHostClaim(senderId, data) {
      if (this.leaving || !data || !data.snapshot || senderId === this.selfId) return;
      if (this.role === 'host' && !(data.epoch > this.currentEpoch && senderId < this.selfId)) return;
      if (data.epoch != null && data.epoch < this.currentEpoch) return;
      const wasLobby = this.phase === PHASE_LOBBY;
      this.hostId = senderId;
      this.role = 'client';
      this.electionAt = 0;
      this.electionRounds = 0;
      this.lastError = null;
      this.slowConnect = false;
      this.currentEpoch = Number(data.epoch) || this.currentEpoch;
      this.epochCounter = Math.max(this.epochCounter, this.currentEpoch);
      this.lastHelloHostId = null;
      if (data.seasonKey && CFG.SEASONS[data.seasonKey]) this.seasonKey = data.seasonKey;
      if (data.phase === PHASE_RUN) {
        this.phase = PHASE_RUN;
        this.hostInRace = true;
        this.interpolator.reset();
        this.interpolator.push(data.snapshot, this._now());
        this.lastSnapshot = data.snapshot;
        this.roster = Array.isArray(data.roster) ? data.roster : [];
        this.results = null;
        this.endAnnounced = false;
        this.pendingArrest = false;
        this.nextInputAt = this._now();
        this._sendHello(this.hostId);
        this._call('onRunStart');
        this._call('onToast', 'Новый хост принял заезд — игра продолжается.', 'info');
      } else {
        this.phase = PHASE_LOBBY;
        this.hostInRace = Boolean(data.racing);
        this.lastSnapshot = null;
        if (!wasLobby) {
          this._call('onReturnToLobby');
          this._call('onToast', 'Новый хост вернул всех в лобби.', 'info');
        }
      }
      this._emitLobby();
    }

    _handleArrestMessage(senderId, data) {
      if (this.leaving || this.role !== 'client' || senderId !== this.hostId) return;
      if (data.playerId !== this.selfId) return;
      this.pendingArrest = true;
      this._call('onLocalArrest', { fine: data.fine, stops: data.stops, out: Boolean(data.out) });
    }

    _handleAck(senderId) {
      if (this.leaving || this.role !== 'host' || !this.sim || this.phase !== PHASE_RUN) return;
      this.sim.ackArrest(senderId);
    }

    _onHostArrest(payload) {
      this.adapter.sendReliable(Object.assign({ type: RELAY.ARREST, epoch: this.currentEpoch }, payload));
      if (payload.playerId === this.selfId) this._call('onLocalArrest', payload);
    }

    _onHostGameOver() {
      if (this.endAnnounced || !this.sim) return;
      this.endAnnounced = true;
      this._broadcastSnapshot();
      const results = this.sim.buildResults();
      this.results = { mode: 'online', results, localId: this.selfId, isHost: true, epoch: this.currentEpoch };
      this.adapter.sendReliable({ type: RELAY.RACE_END, epoch: this.currentEpoch, results });
      this._call('onRunEnd', this.results);
    }

    _broadcastSnapshot() {
      if (!this.sim || this.phase !== PHASE_RUN) return;
      this.snapSeq += 1;
      const snapshot = this.sim.toNetSnapshot(this.currentEpoch, this.snapSeq);
      const peerIds = this.adapter.getPeerIds();
      for (let i = 0; i < peerIds.length; i += 1) this.adapter.sendFast(peerIds[i], N.FAST_KIND_STATE, snapshot);
    }

    _updateHost(dt, localInput, now) {
      if (this.phase !== PHASE_RUN || !this.sim || this.sim.over) return;
      const fixed = CFG.FIXED_DT;
      this.accumulator = Math.min(this.accumulator + dt, CFG.MAX_FRAME_DT);
      const local = { left: Boolean(localInput && localInput.left), right: Boolean(localInput && localInput.right) };
      let steps = 0;
      while (this.accumulator >= fixed && steps < CFG.MAX_STEPS_PER_FRAME) {
        this.accumulator -= fixed;
        for (let i = 0; i < this.sim.players.length; i += 1) {
          const p = this.sim.players[i];
          if (p.id === this.selfId) this.sim.setInput(p.id, local);
          else this.sim.setInput(p.id, this.remoteInputs.get(p.id) || NEUTRAL);
        }
        this.sim.step(fixed);
        steps += 1;
        if (this.sim.over) break;
      }
      if (this.sim.over) return;
      if (now >= this.nextSnapshotAt) {
        this.nextSnapshotAt = now + SNAPSHOT_INTERVAL;
        this._broadcastSnapshot();
      }
    }

    _updateClient(dt, localInput, now) {
      if (this.phase !== PHASE_RUN || !this.hostId) return;
      if (now < this.nextInputAt) return;
      this.nextInputAt = now + INPUT_INTERVAL;
      this.adapter.sendFast(this.hostId, N.FAST_KIND_INPUT, {
        left: Boolean(localInput && localInput.left),
        right: Boolean(localInput && localInput.right),
        seq: this.inputSeq
      });
      this.inputSeq += 1;
    }

    _updateElection(now) {
      if (this.role !== 'pending' || !this.selfId) return;
      if (now < this.electionAt) return;
      const candidates = [this.selfId].concat(this.adapter.getPeerIds()).sort();
      const lowest = candidates[0] === this.selfId;
      if (lowest || this.electionRounds >= N.HOST_ELECTION_MAX_ROUNDS) {
        this._promoteToHost('election');
        return;
      }
      this.electionRounds += 1;
      this.electionAt = now + N.HOST_ELECTION_RECHECK_MS;
      this._sendHello();
    }

    _refreshPings() {
      const ids = Array.from(this.lobbyPlayers.keys()).filter((id) => id !== this.selfId);
      if (!ids.length || !this.adapter.room) return;
      const pending = ids.map((id) => this.adapter.ping(id).then((ms) => ({ id, ms })));
      Promise.all(pending).then((results) => {
        if (this.leaving) return;
        let changed = false;
        for (let i = 0; i < results.length; i += 1) {
          const item = results[i];
          if (item.ms == null) continue;
          if (this.pings.get(item.id) !== item.ms) { this.pings.set(item.id, item.ms); changed = true; }
        }
        if (changed && this.phase === PHASE_LOBBY) this._emitLobby();
      }).catch(() => {});
    }

    _updateTimers(now) {
      if (now >= this.nextHeartbeatAt) {
        this.nextHeartbeatAt = now + N.LOBBY_HEARTBEAT_MS;
        if (this.role === 'host' && this.adapter.room) this.adapter.sendReliable(this._lobbyMessage());
        else if (this.role === 'pending') this._sendHello();
      }
      if (now >= this.nextPingAt) {
        this.nextPingAt = now + N.PING_INTERVAL_MS;
        this._refreshPings();
      }
      if (!this.slowConnect && this.role !== 'idle' && this.nextConnectHintAt > 0 && now >= this.nextConnectHintAt) {
        this.slowConnect = true;
        if (this.phase === PHASE_LOBBY) this._emitLobby();
      }
    }

    update(dt, localInput, nowMs) {
      if (this.leaving || this.role === 'idle') return;
      const now = nowMs == null ? this._now() : nowMs;
      if (this.role === 'pending') this._updateElection(now);
      if (this.role === 'host') this._updateHost(dt, localInput, now);
      else if (this.role === 'client') this._updateClient(dt, localInput, now);
      this._updateTimers(now);
    }

    startRun(force) {
      if (this.role !== 'host' || this.leaving) return false;
      if (this.phase === PHASE_RUN && this.sim && !this.sim.over && !force) return false;
      const players = Array.from(this.lobbyPlayers.values())
        .sort((a, b) => Number(b.id === this.selfId) - Number(a.id === this.selfId) || a.joinedAt - b.joinedAt)
        .slice(0, this.maxPlayers)
        .map((p) => ({ id: p.id, name: p.name, vehicleId: p.vehicleId, upgrades: Object.assign({}, p.upgrades) }));
      if (!players.length) return false;
      this.epochCounter += 1;
      this.currentEpoch = this.epochCounter;
      this.roster = players;
      this.sim = new PGS.ArcadeSimulation({
        mode: 'host', hooks: this._simHooks, seasonKey: this.seasonKey, roster: players
      });
      this.phase = PHASE_RUN;
      this.hostInRace = true;
      this.endAnnounced = false;
      this.results = null;
      this.accumulator = 0;
      this.snapSeq = 0;
      this.inputSeq = 0;
      this.pendingArrest = false;
      this.remoteInputs.clear();
      const now = this._now();
      this.nextSnapshotAt = now + SNAPSHOT_INTERVAL;
      this.nextInputAt = now;
      this.adapter.sendReliable({
        type: RELAY.RACE_START, epoch: this.currentEpoch, seasonKey: this.seasonKey, roster: players
      });
      this._call('onRunStart');
      return true;
    }

    returnToLobby() {
      if (this.role !== 'host' || this.leaving) return;
      this.phase = PHASE_LOBBY;
      this.hostInRace = false;
      this.sim = null;
      this.roster = [];
      this.lastSnapshot = null;
      this.results = null;
      this.endAnnounced = false;
      this.pendingArrest = false;
      this.interpolator.reset();
      this.remoteInputs.clear();
      this.adapter.sendReliable({ type: RELAY.LOBBY_RETURN });
      this._broadcastLobby();
      this._call('onReturnToLobby');
    }

    ackArrest() {
      this.pendingArrest = false;
      if (this.role === 'host' && this.sim) {
        this.sim.ackArrest(this.selfId);
      } else if (this.role === 'client' && this.hostId) {
        this.adapter.sendReliable({ type: RELAY.ACK, playerId: this.selfId }, this.hostId);
      }
    }

    sendChat(raw) {
      const text = this._sanitizeText(raw);
      if (!text || this.leaving || this.role === 'idle') return false;
      const local = this._localProfile();
      this.chatSeq += 1;
      this.chat.push({ id: 'l' + this.chatSeq, name: local.name, text, ts: Date.now(), self: true });
      if (this.chat.length > N.CHAT_HISTORY) this.chat.shift();
      this.adapter.sendReliable({ type: RELAY.CHAT, text });
      this._emitLobby();
      return true;
    }

    async leave() {
      if (this.leaving) return;
      this.leaving = true;
      const adapter = this.adapter;
      this.role = 'idle';
      this.hostId = null;
      this.phase = PHASE_LOBBY;
      this.sim = null;
      try { await adapter.leave(); } catch (error) { console.warn('Ошибка при выходе из комнаты:', error); }
      const callbacks = this.callbacks;
      const save = this.save;
      const seasonKey = this.seasonKey;
      const simHooks = this._simHooks;
      this._initState();
      this.callbacks = callbacks;
      this.save = save;
      this.seasonKey = seasonKey;
      this._simHooks = simHooks;
    }

    getLobbyView() {
      const players = Array.from(this.lobbyPlayers.values())
        .sort((a, b) => Number(b.id === this.hostId) - Number(a.id === this.hostId) || a.joinedAt - b.joinedAt)
        .map((p) => {
          const profile = p.id === this.selfId ? this._localProfile() : p;
          return {
            id: p.id, name: profile.name, isHost: p.id === this.hostId, isSelf: p.id === this.selfId,
            ping: p.id === this.selfId ? null : (this.pings.get(p.id) == null ? null : this.pings.get(p.id)),
            vehicleId: profile.vehicleId
          };
        });
      const host = players.find((p) => p.isHost);
      let status = '';
      let statusKind = 'ok';
      if (this.lastError) { status = 'Подключение не удалось'; statusKind = 'error'; }
      else if (this.role === 'host') {
        status = players.length > 1 ? 'Комната открыта. Когда все на месте — начинайте заезд.' : 'Комната создана. Отправьте ссылку другу — он подключится автоматически.';
        if (this.slowConnect && players.length <= 1) statusKind = 'warn';
      } else if (this.role === 'pending' || this.role === 'idle') {
        status = this.slowConnect ? 'Пока никого не нашли. Проверьте, что второй игрок открыл ту же ссылку.' : 'Ищем хоста и подключаемся к комнате…';
        statusKind = this.slowConnect ? 'warn' : 'ok';
      } else if (this.role === 'client') {
        if (this.phase === PHASE_LOBBY && this.hostInRace) {
          status = 'Заезд уже идёт. Дождитесь финиша или попросите хоста начать новый — вы попадёте в следующий состав.';
          statusKind = 'warn';
        } else {
          status = 'Вы в комнате у хоста ' + (host ? host.name : '…') + '. Ждите старта.';
        }
      }
      return {
        roomCode: this.roomCode, inviteUrl: this.inviteUrl, role: this.role, phase: this.phase,
        selfId: this.selfId, hostId: this.hostId, hostInRace: this.hostInRace, players,
        maxPlayers: this.maxPlayers, chat: this.chat.slice(), status, statusKind,
        error: this.lastError,
        canStart: this.role === 'host' && this.phase === PHASE_LOBBY && !this.hostInRace && !this.lastError
      };
    }

    getWorld(nowMs) {
      if (this.role === 'host' && this.phase === PHASE_RUN && this.sim) return this.sim;
      if (this.role === 'client' && this.phase === PHASE_RUN) {
        const now = nowMs == null ? this._now() : nowMs;
        return this.interpolator.sample(now) || this.lastSnapshot;
      }
      return null;
    }

    _emitLobby() {
      this._call('onLobby', this.getLobbyView());
    }
  }

  PGS.ArcadeSession = ArcadeSession;
})(window.PGS = window.PGS || {});
