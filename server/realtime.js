import { Server } from 'socket.io';
import { RoomRegistry } from './roomRegistry.js';
import {
  REACTION_KINDS,
  isValidRoomCode,
  normalizeRoomCode,
  sanitizeChatMessage,
  sanitizePeerState,
} from '../src/realtimeProtocol.js';

/**
 * Socket.IO wiring for "play together": two phones, one little island.
 * - room:create / room:join / room:leave  → pairing with a 4-character code
 * - state                                 → live position, heading and pose (~10 updates a second)
 * - chat / typing / reaction              → real-time messages, "likh raha hai…" and reactions
 */
export function createRealtimeServer(httpServer, options = {}) {
  const registry = options.registry ?? new RoomRegistry(options);
  const io = new Server(httpServer, {
    path: options.path ?? '/socket.io',
    serveClient: false,
    cors: { origin: options.origin ?? true, methods: ['GET', 'POST'] },
    pingInterval: 20000,
    pingTimeout: 15000,
    maxHttpBufferSize: 16 * 1024,
  });
  attachRealtime(io, { registry, logger: options.logger ?? null });
  return {
    io,
    registry,
    close: () => new Promise((resolve) => io.close(() => resolve())),
  };
}

export function attachRealtime(io, { registry = new RoomRegistry(), logger = null } = {}) {
  io.on('connection', (socket) => {
    const done = (callback) => (typeof callback === 'function' ? callback : () => {});

    const leaveCurrent = () => {
      const context = registry.context(socket.id);
      if (!context) return null;
      const result = registry.leave(socket.id);
      socket.leave(context.code);
      if (result?.peer) io.to(result.peer.socketId).emit('room:peer', { joined: false, actor: context.actor });
      logger?.debug?.(`[live] ${context.actor} left ${context.code}`);
      return result;
    };

    socket.on('room:create', (payload, callback) => {
      const reply = done(callback);
      const preferred = payload && typeof payload === 'object' ? payload.preferred : undefined;
      leaveCurrent();
      const result = registry.create(socket.id, preferred);
      if (!result.ok) { reply({ ok: false, error: result.error }); return; }
      socket.join(result.code);
      reply({ ok: true, code: result.code, actor: result.actor, partner: result.partner });
    });

    socket.on('room:join', (payload, callback) => {
      const reply = done(callback);
      const code = normalizeRoomCode(payload?.code);
      if (!isValidRoomCode(code)) { reply({ ok: false, error: 'invalid_code' }); return; }
      if (!registry.rooms.has(code)) { reply({ ok: false, error: 'not_found' }); return; }
      const current = registry.context(socket.id);
      if (current && current.code !== code) leaveCurrent();
      const result = registry.join(socket.id, code, payload?.preferred);
      if (!result.ok) { reply({ ok: false, error: result.error }); return; }
      socket.join(result.code);
      reply({ ok: true, code: result.code, actor: result.actor, partner: result.partner });
      if (result.peerSocketId && !result.rejoined) {
        io.to(result.peerSocketId).emit('room:peer', { joined: true, actor: result.actor });
      }
    });

    socket.on('room:leave', (_payload, callback) => {
      leaveCurrent();
      done(callback)({ ok: true });
    });

    socket.on('state', (payload) => {
      const context = registry.context(socket.id);
      if (!context) return;
      socket.to(context.code).emit('peer:state', { actor: context.actor, ...sanitizePeerState(payload) });
    });

    socket.on('chat', (payload, callback) => {
      const reply = done(callback);
      const context = registry.context(socket.id);
      if (!context) { reply({ ok: false, error: 'not_in_room' }); return; }
      const text = sanitizeChatMessage(payload?.text);
      if (!text) { reply({ ok: false, error: 'empty' }); return; }
      const message = { id: registry.nextChatId(context.code), from: context.actor, text, at: Date.now() };
      socket.to(context.code).emit('peer:chat', message);
      reply({ ok: true, id: message.id, at: message.at });
    });

    socket.on('typing', (payload) => {
      const context = registry.context(socket.id);
      if (!context) return;
      socket.to(context.code).emit('peer:typing', { actor: context.actor, typing: Boolean(payload?.typing) });
    });

    socket.on('reaction', (payload) => {
      const context = registry.context(socket.id);
      if (!context) return;
      const kind = payload?.kind;
      if (!REACTION_KINDS.includes(kind)) return;
      socket.to(context.code).emit('peer:reaction', { actor: context.actor, kind });
    });

    socket.on('disconnect', () => {
      leaveCurrent();
    });
  });
  return io;
}
