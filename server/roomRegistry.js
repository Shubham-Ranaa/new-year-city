import {
  ACTOR_IDS,
  assignActor,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from '../src/realtimeProtocol.js';

/**
 * In-memory rooms for two people. Each room holds at most two members, one per actor
 * (girl / boy). A room survives a short while with nobody in it so a phone that loses
 * signal can come back to the same code.
 */
export class RoomRegistry {
  constructor({ random = Math.random, now = () => Date.now(), maxRooms = 500, emptyTtlMs = 90000, maxCodeAttempts = 40 } = {}) {
    this.random = random;
    this.now = now;
    this.maxRooms = maxRooms;
    this.emptyTtlMs = emptyTtlMs;
    this.maxCodeAttempts = maxCodeAttempts;
    this.rooms = new Map();
    this.socketRooms = new Map();
  }

  get size() {
    return this.rooms.size;
  }

  prune() {
    const time = this.now();
    for (const [code, room] of this.rooms) {
      if (room.members.length === 0 && time - room.emptySince >= this.emptyTtlMs) this.rooms.delete(code);
    }
  }

  context(socketId) {
    const entry = this.socketRooms.get(socketId);
    if (!entry) return null;
    const room = this.rooms.get(entry.code);
    if (!room) return null;
    return { code: entry.code, actor: entry.actor, room };
  }

  roomOf(socketId) {
    return this.socketRooms.get(socketId)?.code ?? null;
  }

  members(code) {
    return [...(this.rooms.get(code)?.members ?? [])];
  }

  create(socketId, preferred) {
    this.prune();
    if (this.rooms.size >= this.maxRooms) {
      this.prune();
      if (this.rooms.size >= this.maxRooms) return { ok: false, error: 'busy' };
    }
    let code = '';
    for (let attempt = 0; attempt < this.maxCodeAttempts; attempt += 1) {
      const candidate = generateRoomCode(this.random);
      if (!this.rooms.has(candidate)) { code = candidate; break; }
    }
    if (!code) return { ok: false, error: 'busy' };
    const actor = assignActor(preferred, []) ?? ACTOR_IDS[0];
    const room = { code, createdAt: this.now(), emptySince: 0, sequence: 0, members: [] };
    room.members.push({ socketId, actor, joinedAt: this.now() });
    this.rooms.set(code, room);
    this.socketRooms.set(socketId, { code, actor });
    return { ok: true, code, actor, partner: null };
  }

  join(socketId, rawCode, preferred) {
    this.prune();
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) return { ok: false, error: 'invalid_code' };
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'not_found' };
    const existing = room.members.find((member) => member.socketId === socketId);
    if (existing) {
      const partner = room.members.find((member) => member.socketId !== socketId) ?? null;
      return { ok: true, code, actor: existing.actor, partner: partner?.actor ?? null, peerSocketId: partner?.socketId ?? null, rejoined: true };
    }
    if (room.members.length >= 2) return { ok: false, error: 'full' };
    const actor = assignActor(preferred, room.members.map((member) => member.actor));
    if (!actor) return { ok: false, error: 'full' };
    room.emptySince = 0;
    room.members.push({ socketId, actor, joinedAt: this.now() });
    this.socketRooms.set(socketId, { code, actor });
    const partner = room.members.find((member) => member.socketId !== socketId) ?? null;
    return { ok: true, code, actor, partner: partner?.actor ?? null, peerSocketId: partner?.socketId ?? null };
  }

  leave(socketId) {
    const entry = this.socketRooms.get(socketId);
    if (!entry) return null;
    this.socketRooms.delete(socketId);
    const room = this.rooms.get(entry.code);
    if (!room) return { code: entry.code, actor: entry.actor, peer: null, deleted: true };
    const index = room.members.findIndex((member) => member.socketId === socketId);
    if (index >= 0) room.members.splice(index, 1);
    const peer = room.members[0] ?? null;
    if (room.members.length === 0) {
      room.emptySince = this.now();
      this.prune();
    }
    return {
      code: entry.code,
      actor: entry.actor,
      peer: peer ? { socketId: peer.socketId, actor: peer.actor } : null,
      deleted: room.members.length === 0,
    };
  }

  nextChatId(code) {
    const room = this.rooms.get(code);
    if (!room) return 0;
    room.sequence += 1;
    return room.sequence;
  }
}
