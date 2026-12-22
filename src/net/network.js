/*
 * Транспорт P2P: Trystero (публичные Nostr-реле, без своего signaling-сервера)
 * + отдельный unreliable DataChannel для 30 Гц ввода и 20 Гц снимков.
 * Все ошибки транспорта превращаются в понятные сообщения или fallback на reliable.
 */
(function (PGS) {
  'use strict';

  const CONFIG = PGS.CONFIG;
  const N = CONFIG.NETWORK;

  class NetworkError extends Error {
    constructor(code, message, cause) {
      super(message);
      this.name = 'NetworkError';
      this.code = code;
      this.cause = cause || null;
    }
  }

  function withTimeout(promise, timeoutMs, fallback) {
    let timer = null;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => {
      if (timer !== null) clearTimeout(timer);
    });
  }

  class NetworkAdapter {
    constructor() {
      this.room = null;
      this.selfId = null;
      this.handlers = {};
      this.reliable = null;
      this.channels = new Map();
      this.pending = new Map();
      this.knownPeers = new Set();
      this.leaving = false;
      this.ready = false;
      this.loadedModule = null;
      this.fastWarnings = 0;
    }

    static isSupported() {
      return (
        typeof window.RTCPeerConnection === 'function' &&
        typeof window.RTCSessionDescription === 'function' &&
        typeof window.RTCIceCandidate === 'function'
      );
    }

    async _loadTrystero() {
      if (this.loadedModule) return this.loadedModule;
      let lastError = null;
      for (let i = 0; i < N.TRYSTERO_URLS.length; i += 1) {
        try {
          const module = await import(/* webpackIgnore: true */ N.TRYSTERO_URLS[i]);
          if (module && typeof module.joinRoom === 'function') {
            this.loadedModule = module;
            return module;
          }
          lastError = new Error('Модуль Trystero не экспортирует joinRoom');
        } catch (error) {
          lastError = error;
        }
      }
      throw new NetworkError('importFailed', N.ERROR_MESSAGES.importFailed, lastError);
    }

    async join(roomCode, handlers) {
      if (!NetworkAdapter.isSupported()) {
        throw new NetworkError('unsupported', N.ERROR_MESSAGES.unsupported);
      }
      if (navigator.onLine === false) {
        throw new NetworkError('offline', N.ERROR_MESSAGES.offline);
      }
      const trystero = await this._loadTrystero();
      let room = null;
      try {
        room = trystero.joinRoom({
          appId: N.APP_ID,
          identity: 'none',
          relayConfig: { redundancy: N.RELAY_REDUNDANCY, warnOnRelayFailure: false }
        }, roomCode);
        this.room = room;
        this.handlers = handlers || {};
        this.leaving = false;
        this.ready = false;
        this.reliable = room.makeAction('rel');
        this.reliable.onMessage((data, context) => this._onReliable(data, context && context.peerId));
        room.onPeerJoin((context) => this._onPeerJoin(context.peerId));
        room.onPeerLeave((context) => this._onPeerLeave(context.peerId));
        room.onError((error) => {
          if (this.handlers.onError) this.handlers.onError(error);
        });
        await room.ready;
        const self = await room.getSelf();
        this.selfId = self.peerId;
        this.ready = true;
      } catch (error) {
        this.room = null;
        if (error instanceof NetworkError) throw error;
        throw new NetworkError('generic', N.ERROR_MESSAGES.generic, error);
      }
      return { selfId: this.selfId, peerIds: this.getPeerIds() };
    }

    // Вызывается после того, как сессия узнала selfId и создала локальную запись.
    attachPeers() {
      if (!this.room) return;
      const peers = this.room.getPeers();
      for (const peerId of Object.keys(peers)) {
        if (peerId !== this.selfId) this._onPeerJoin(peerId);
      }
    }

    _onPeerJoin(peerId) {
      if (!this.ready || !peerId || peerId === this.selfId || this.knownPeers.has(peerId)) return;
      this.knownPeers.add(peerId);
      this._setupChannel(peerId);
      if (this.handlers.onPeerJoin) this.handlers.onPeerJoin(peerId);
    }

    _onPeerLeave(peerId) {
      if (!this.knownPeers.has(peerId)) return;
      this.knownPeers.delete(peerId);
      this._dropChannel(peerId);
      this.pending.delete(peerId);
      if (this.handlers.onPeerLeave) this.handlers.onPeerLeave(peerId);
    }

    _setupChannel(peerId) {
      const room = this.room;
      if (!room) return;
      const info = room.getPeers()[peerId];
      const pc = info && info.connection;
      if (!pc || typeof pc.createDataChannel !== 'function') return;
      try {
        const channel = pc.createDataChannel(N.UNRELIABLE_CHANNEL_LABEL, {
          negotiated: true,
          id: N.UNRELIABLE_CHANNEL_ID,
          ordered: false,
          maxRetransmits: 0
        });
        const record = { channel, ready: false, failed: false, createdAt: Date.now() };
        this.channels.set(peerId, record);
        channel.onopen = () => {
          if (this.channels.get(peerId) !== record) return;
          record.ready = true;
          this._flushPending(peerId);
        };
        channel.onmessage = (event) => this._onFastMessage(peerId, event.data);
        channel.onclose = () => {
          if (this.channels.get(peerId) === record) this._failChannel(peerId, record, null);
        };
        channel.onerror = (event) => {
          if (this.channels.get(peerId) === record) this._failChannel(peerId, record, event);
        };
      } catch (error) {
        this._warnFast('Не удалось открыть быстрый канал, используется reliable:', error);
      }
    }

    _warnFast(message, error) {
      if (this.fastWarnings >= 1) return;
      this.fastWarnings += 1;
      console.warn(message, error);
    }

    _dropChannel(peerId) {
      const record = this.channels.get(peerId);
      if (!record) return;
      this.channels.delete(peerId);
      try { record.channel.close(); } catch (error) { /* канал уже закрыт */ }
    }

    _failChannel(peerId, record, error) {
      if (record.failed) return;
      record.failed = true;
      this.channels.delete(peerId);
      if (error) this._warnFast('Быстрый DataChannel недоступен, включён reliable-fallback:', error);
      try { record.channel.close(); } catch (closeError) { /* игнорируем */ }
      this._flushPending(peerId);
    }

    _pendingFor(peerId) {
      if (!this.pending.has(peerId)) this.pending.set(peerId, new Map());
      return this.pending.get(peerId);
    }

    _flushPending(peerId) {
      const record = this.channels.get(peerId);
      const queue = this.pending.get(peerId);
      if (!record || !record.ready || record.channel.readyState !== 'open') {
        if (queue && queue.size > 0) this._flushPendingReliable(peerId, queue);
        return;
      }
      if (queue && queue.size > 0) {
        for (const entry of queue.entries()) this._sendOnChannel(peerId, record, entry[0], entry[1]);
        queue.clear();
      }
    }

    _flushPendingReliable(peerId, queue) {
      for (const entry of queue.entries()) {
        this.sendReliable({ type: N.FAST_KIND_RELAYED, k: entry[0], d: entry[1] }, peerId);
      }
      queue.clear();
      if (this.pending.get(peerId) === queue) this.pending.delete(peerId);
    }

    _sendOnChannel(peerId, record, kind, payload) {
      try {
        record.channel.send(JSON.stringify({ k: kind, d: payload }));
        return true;
      } catch (error) {
        this._failChannel(peerId, record, error);
        return false;
      }
    }

    sendFast(peerId, kind, payload) {
      if (!this.room || this.leaving || !peerId) return false;
      const record = this.channels.get(peerId);
      if (record && !record.failed) {
        if (record.ready && record.channel.readyState === 'open') {
          return this._sendOnChannel(peerId, record, kind, payload);
        }
        if (Date.now() - record.createdAt <= N.FAST_CHANNEL_READY_TIMEOUT_MS) {
          this._pendingFor(peerId).set(kind, payload);
          return true;
        }
        this._failChannel(peerId, record, null);
      }
      this.sendReliable({ type: N.FAST_KIND_RELAYED, k: kind, d: payload }, peerId);
      return false;
    }

    async sendReliable(payload, targetPeerId) {
      if (!this.reliable || this.leaving) return false;
      try {
        if (targetPeerId) await this.reliable.send(payload, { target: targetPeerId });
        else await this.reliable.send(payload);
        return true;
      } catch (error) {
        if (this.handlers.onReliableError) this.handlers.onReliableError(error, targetPeerId || null);
        return false;
      }
    }

    _onReliable(data, senderId) {
      if (!senderId || !data || typeof data !== 'object') return;
      if (this.leaving) return;
      if (data.type === N.FAST_KIND_RELAYED) {
        if (this.handlers.onFast) this.handlers.onFast(senderId, data.k, data.d);
        return;
      }
      if (this.handlers.onReliable) this.handlers.onReliable(senderId, data);
    }

    _onFastMessage(peerId, raw) {
      if (this.leaving) return;
      try {
        const message = JSON.parse(raw);
        if (message && typeof message.k === 'string' && 'd' in message) {
          if (this.handlers.onFast) this.handlers.onFast(peerId, message.k, message.d);
        }
      } catch (error) {
        this._warnFast('Повреждённый пакет быстрого канала проигнорирован:', error);
      }
    }

    getPeerIds() {
      if (!this.room) return [];
      return Object.keys(this.room.getPeers()).filter((id) => id !== this.selfId);
    }

    async ping(peerId) {
      if (!this.room || !peerId) return null;
      try {
        const result = await withTimeout(this.room.ping(peerId), N.PING_TIMEOUT_MS, null);
        return typeof result === 'number' && Number.isFinite(result) ? Math.round(result) : null;
      } catch (error) {
        return null;
      }
    }

    async leave() {
      if (this.leaving) return;
      this.leaving = true;
      this.ready = false;
      for (const peerId of Array.from(this.channels.keys())) this._dropChannel(peerId);
      this.channels.clear();
      this.pending.clear();
      this.knownPeers.clear();
      const room = this.room;
      this.room = null;
      this.reliable = null;
      this.selfId = null;
      if (room) {
        try { await room.leave(); } catch (error) { console.warn('Ошибка при выходе из комнаты:', error); }
      }
    }
  }

  PGS.NetworkAdapter = NetworkAdapter;
  PGS.NetworkError = NetworkError;
})(window.PGS = window.PGS || {});
