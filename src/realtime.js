import { io } from 'socket.io-client';
import {
  REACTION_KINDS,
  isValidRoomCode,
  normalizeRoomCode,
  partnerActor,
  sanitizeChatMessage,
  sanitizePeerState,
  smoothRemoteState,
} from './realtimeProtocol.js';

export const LIVE_STATUS = Object.freeze({
  offline: 'offline',
  connecting: 'connecting',
  waiting: 'waiting',
  paired: 'paired',
  reconnecting: 'reconnecting',
  unavailable: 'unavailable',
});

/**
 * Browser side of the live mode: one Socket.IO connection per device.
 * Handlers are plain callbacks passed in by the game; nothing here touches the DOM.
 */
export class RealtimeClient {
  constructor({ url = null, handlers = {}, socketFactory = null, now = () => Date.now(), sendInterval = 0.085 } = {}) {
    this.url = url;
    this.handlers = handlers;
    this.socketFactory = socketFactory;
    this.now = now;
    this.sendInterval = sendInterval;
    this.socket = null;
    this.status = LIVE_STATUS.offline;
    this.code = null;
    this.actor = null;
    this.partner = null;
    this.desired = null;
    this.target = null;
    this.remote = null;
    this.lastSent = null;
    this.sendAccumulator = 0;
    this.sentCount = 0;
    this.receivedCount = 0;
    this.typing = false;
    this.attempt = 0;
  }

  get paired() {
    return this.status === LIVE_STATUS.paired && Boolean(this.partner);
  }

  get hasRoom() {
    return Boolean(this.code);
  }

  emit(name, payload) {
    try { this.handlers[name]?.(payload); } catch (error) { console.error('[live] handler failed', error); }
  }

  snapshot(extra = {}) {
    return {
      status: this.status,
      code: this.code,
      actor: this.actor,
      partner: this.partner,
      paired: this.paired,
      ...extra,
    };
  }

  setStatus(status, extra = {}) {
    if (this.status === status && !extra.force) return;
    this.status = status;
    this.emit('onStatus', this.snapshot({ error: extra.error ?? null }));
  }

  ensureSocket() {
    if (this.socket) return this.socket;
    const options = {
      autoConnect: false,
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 4000,
      timeout: 8000,
    };
    const socket = this.socketFactory ? this.socketFactory(options) : io(this.url ?? undefined, options);
    this.socket = socket;
    socket.on('connect', () => this.onConnected());
    socket.on('disconnect', (reason) => this.onDisconnected(reason));
    socket.on('connect_error', (error) => this.onConnectError(error));
    socket.on('room:peer', (payload) => this.onPeer(payload));
    socket.on('peer:state', (payload) => this.onPeerState(payload));
    socket.on('peer:chat', (payload) => this.onPeerChat(payload));
    socket.on('peer:typing', (payload) => this.onPeerTyping(payload));
    socket.on('peer:reaction', (payload) => this.onPeerReaction(payload));
    return socket;
  }

  request(event, payload, timeout = 8000) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (response) => { if (!settled) { settled = true; resolve(response ?? { ok: false, error: 'timeout' }); } };
      try {
        const socket = this.ensureSocket();
        if (typeof socket.timeout === 'function') {
          socket.timeout(timeout).emit(event, payload, (error, response) => {
            if (error) finish({ ok: false, error: 'timeout' });
            else finish(response);
          });
        } else {
          socket.emit(event, payload, finish);
        }
      } catch {
        finish({ ok: false, error: 'unavailable' });
      }
    });
  }

  async createRoom(preferred) {
    this.desired = null;
    this.attempt = 0;
    this.setStatus(LIVE_STATUS.connecting, { force: true });
    const socket = this.ensureSocket();
    if (!socket.connected) socket.connect();
    const response = await this.request('room:create', { preferred });
    return this.applyRoomResponse(response, 'create');
  }

  async joinRoom(rawCode, preferred) {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      this.emit('onError', { error: 'invalid_code', mode: 'join' });
      return { ok: false, error: 'invalid_code' };
    }
    this.desired = null;
    this.attempt = 0;
    this.setStatus(LIVE_STATUS.connecting, { force: true });
    const socket = this.ensureSocket();
    if (!socket.connected) socket.connect();
    const response = await this.request('room:join', { code, preferred });
    return this.applyRoomResponse(response, 'join');
  }

  applyRoomResponse(response, mode) {
    if (!response || !response.ok) {
      const error = response?.error ?? 'unavailable';
      if (!this.code) {
        const status = ['timeout', 'unavailable', 'unreachable', 'busy'].includes(error) ? LIVE_STATUS.unavailable : LIVE_STATUS.offline;
        this.setStatus(status, { force: true, error });
      }
      this.emit('onError', { error, mode });
      return response ?? { ok: false, error };
    }
    this.code = response.code;
    this.actor = response.actor;
    this.partner = response.partner ?? null;
    this.target = null;
    this.remote = null;
    this.lastSent = null;
    this.desired = { code: this.code, preferred: this.actor };
    this.attempt = 0;
    this.setStatus(this.partner ? LIVE_STATUS.paired : LIVE_STATUS.waiting, { force: true });
    this.emit('onJoined', { code: this.code, actor: this.actor, partner: this.partner, rejoined: false });
    return response;
  }

  onConnected() {
    this.attempt = 0;
    if (this.desired?.code && this.code && this.status !== LIVE_STATUS.paired) this.rejoin();
  }

  async rejoin() {
    const { code, preferred } = this.desired ?? {};
    if (!code) return;
    const response = await this.request('room:join', { code, preferred });
    if (response?.ok) {
      this.code = response.code;
      this.actor = response.actor;
      this.partner = response.partner ?? null;
      this.target = null;
      this.remote = null;
      this.desired = { code: this.code, preferred: this.actor };
      this.setStatus(this.partner ? LIVE_STATUS.paired : LIVE_STATUS.waiting, { force: true });
      this.emit('onJoined', { code: this.code, actor: this.actor, partner: this.partner, rejoined: true });
      return;
    }
    const error = response?.error ?? 'timeout';
    const lost = ['not_found', 'full', 'invalid_code'].includes(error);
    this.code = null;
    this.actor = null;
    this.partner = null;
    this.target = null;
    this.remote = null;
    this.desired = null;
    this.setStatus(lost ? LIVE_STATUS.offline : LIVE_STATUS.unavailable, { force: true, error });
    if (lost) this.emit('onLeft', { reason: 'room_lost', error });
  }

  onDisconnected(reason) {
    if (reason === 'io client disconnect') return;
    if (this.code) this.setStatus(LIVE_STATUS.reconnecting, { force: true });
    else if (this.status !== LIVE_STATUS.offline) this.setStatus(LIVE_STATUS.unavailable, { force: true, error: 'unreachable' });
  }

  onConnectError() {
    this.attempt += 1;
    if (this.status === LIVE_STATUS.connecting) this.setStatus(LIVE_STATUS.unavailable, { force: true, error: 'unreachable' });
    else if (this.status === LIVE_STATUS.reconnecting && this.attempt > 6) this.setStatus(LIVE_STATUS.unavailable, { force: true, error: 'unreachable' });
  }

  retry() {
    this.attempt = 0;
    if (this.desired?.code && this.code) {
      this.setStatus(LIVE_STATUS.reconnecting, { force: true });
      const socket = this.ensureSocket();
      if (socket.connected) this.rejoin(); else socket.connect();
      return;
    }
    this.setStatus(LIVE_STATUS.offline, { force: true });
  }

  leave() {
    const socket = this.socket;
    if (socket?.connected) { try { socket.emit('room:leave', {}, () => {}); } catch { /* closing anyway */ } }
    this.code = null;
    this.actor = null;
    this.partner = null;
    this.desired = null;
    this.target = null;
    this.remote = null;
    this.lastSent = null;
    this.sendAccumulator = 0;
    this.sentCount = 0;
    this.receivedCount = 0;
    this.typing = false;
    this.setStatus(LIVE_STATUS.offline, { force: true });
    if (socket) socket.disconnect();
  }

  onPeer(payload) {
    if (!this.code || !payload) return;
    if (payload.joined) {
      this.partner = payload.actor ?? this.partner ?? partnerActor(this.actor);
      this.target = null;
      this.remote = null;
      this.setStatus(LIVE_STATUS.paired, { force: true });
      this.emit('onPeer', { joined: true, actor: this.partner });
      return;
    }
    const actor = payload.actor ?? this.partner ?? partnerActor(this.actor);
    this.partner = null;
    this.target = null;
    this.remote = null;
    this.setStatus(LIVE_STATUS.waiting, { force: true });
    this.emit('onPeer', { joined: false, actor });
  }

  onPeerState(payload) {
    if (!this.paired || !payload) return;
    if (payload.actor && payload.actor !== this.partner) return;
    this.target = sanitizePeerState(payload);
    this.receivedCount += 1;
  }

  onPeerChat(payload) {
    if (!this.code || !payload) return;
    const text = sanitizeChatMessage(payload.text);
    if (!text) return;
    const from = payload.from ?? this.partner;
    if (!from || from === this.actor) return;
    this.receivedCount += 1;
    this.emit('onChat', { id: payload.id, from, text, at: payload.at ?? this.now() });
  }

  onPeerTyping(payload) {
    if (!payload) return;
    const actor = payload.actor ?? this.partner;
    if (!actor || actor === this.actor) return;
    this.emit('onTyping', { actor, typing: Boolean(payload.typing) });
  }

  onPeerReaction(payload) {
    if (!payload || payload.actor === this.actor) return;
    if (!REACTION_KINDS.includes(payload.kind)) return;
    const actor = payload.actor ?? this.partner;
    if (!actor) return;
    this.emit('onReaction', { actor, kind: payload.kind });
  }

  sendState(raw) {
    if (!this.socket?.connected || !this.code) return false;
    const state = sanitizePeerState(raw);
    this.lastSent = state;
    this.socket.emit('state', state);
    this.sentCount += 1;
    return true;
  }

  /** Called from the game loop: ~10 updates a second, plus immediately when the pose changes. */
  tick(dt, state) {
    if (!this.paired || !this.socket?.connected) return;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.sendAccumulator += step;
    const clean = sanitizePeerState(state);
    const poseChanged = !this.lastSent || this.lastSent.pose !== clean.pose || this.lastSent.activity !== clean.activity;
    if (this.sendAccumulator < (poseChanged ? 0.03 : this.sendInterval)) return;
    this.sendAccumulator = 0;
    const last = this.lastSent;
    const unchanged = last && last.x === clean.x && last.y === clean.y && last.z === clean.z && last.heading === clean.heading && last.pose === clean.pose && last.activity === clean.activity;
    if (unchanged) return;
    this.sendState(clean);
  }

  /** Smoothed pose for the partner's character this frame, or null when nothing has arrived yet. */
  remoteStep(dt) {
    if (!this.target) return null;
    if (!this.remote) this.remote = { ...this.target };
    this.remote = smoothRemoteState(this.remote, this.target, dt);
    return {
      x: this.remote.x,
      y: this.remote.y,
      z: this.remote.z,
      heading: this.remote.heading,
      pose: this.target.pose,
      activity: this.target.activity,
    };
  }

  sendChat(raw) {
    if (!this.paired || !this.socket?.connected) return null;
    const text = sanitizeChatMessage(raw);
    if (!text) return null;
    this.setTyping(false);
    try { this.socket.emit('chat', { text }, () => {}); } catch { return null; }
    return text;
  }

  setTyping(typing) {
    const value = Boolean(typing);
    if (!this.paired || !this.socket?.connected || this.typing === value) return false;
    this.typing = value;
    try { this.socket.emit('typing', { typing: value }); } catch { /* next input will try again */ }
    return true;
  }

  sendReaction(kind) {
    if (!this.paired || !this.socket?.connected || !REACTION_KINDS.includes(kind)) return false;
    try { this.socket.emit('reaction', { kind }); } catch { return false; }
    return true;
  }

  debug() {
    return {
      status: this.status,
      connected: Boolean(this.socket?.connected),
      code: this.code,
      actor: this.actor,
      partner: this.partner,
      paired: this.paired,
      target: this.target,
      remote: this.remote ? { x: this.remote.x, y: this.remote.y, z: this.remote.z, heading: this.remote.heading } : null,
      sent: this.sentCount,
      received: this.receivedCount,
    };
  }

  destroy() {
    this.leave();
    this.socket?.removeAllListeners?.();
    this.socket = null;
  }
}
