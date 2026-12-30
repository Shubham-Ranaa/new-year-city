import * as THREE from 'three';

/**
 * Live reactions exchanged between the two people on the island.
 * The active player sends one; the companion receives it and answers back.
 */
export const REACTIONS = Object.freeze({
  heart: Object.freeze({ id: 'heart', glyph: '♥', clip: 'idle_look_around', en: 'Heart', hi: 'Dil', sound: 'heart', color: '#ffb2c9' }),
  smile: Object.freeze({ id: 'smile', glyph: '☺', clip: 'talk', en: 'Smile', hi: 'Muskaan', sound: 'heart', color: '#ffe0ad' }),
  sparkle: Object.freeze({ id: 'sparkle', glyph: '✦', clip: 'wave', en: 'Sparkle', hi: 'Chamak', sound: 'bell', color: '#fff0c2' }),
  dance: Object.freeze({ id: 'dance', glyph: '♪', clip: 'dance', en: 'Dance', hi: 'Dance', sound: 'bell', color: '#c5e8ff' }),
});

export const REACTION_ORDER = Object.freeze(['heart', 'smile', 'sparkle', 'dance']);

/** One exchange: send at 0s, companion replies at 0.55s, reply returns at 1.15s, both settle at 1.9s. */
export const REACTION_TIMING = Object.freeze({
  replyAt: 0.55,
  returnAt: 1.15,
  settleAt: 1.9,
});

export function isReactionKind(kind) {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(REACTIONS, kind);
}

export function partnerOf(id) {
  return id === 'girl' ? 'boy' : id === 'boy' ? 'girl' : null;
}

export function reactionLabel(kind, language = 'hi') {
  const spec = REACTIONS[kind];
  if (!spec) return '';
  return language === 'en' ? spec.en : spec.hi;
}

export function createExchange(kind, senderId, id = 1) {
  if (!isReactionKind(kind)) throw new Error(`Unknown reaction: ${kind}`);
  const recipientId = partnerOf(senderId);
  if (!recipientId) throw new Error(`Unknown sender: ${senderId}`);
  return {
    id,
    kind,
    senderId,
    recipientId,
    elapsed: 0,
    replied: false,
    returned: false,
    completed: false,
  };
}

/**
 * Advance one exchange deterministically and return the live events for this tick.
 * Pure helper so timing and mutual replies can be tested without WebGL or timers.
 */
export function stepExchange(exchange, dt) {
  if (!exchange || exchange.completed) return [];
  const events = [];
  exchange.elapsed += Math.max(0, Number.isFinite(dt) ? dt : 0);
  if (!exchange.replied && exchange.elapsed >= REACTION_TIMING.replyAt) {
    exchange.replied = true;
    events.push({ type: 'reply', actorId: exchange.recipientId, kind: exchange.kind });
  }
  if (!exchange.returned && exchange.elapsed >= REACTION_TIMING.returnAt) {
    exchange.returned = true;
    events.push({ type: 'return', actorId: exchange.senderId, kind: exchange.kind });
  }
  if (exchange.elapsed >= REACTION_TIMING.settleAt) {
    exchange.completed = true;
    events.push({ type: 'settle', kind: exchange.kind });
  }
  return events;
}

export class ReactionSystem {
  constructor({ characters = null, camera = null, ui = null, audio = null, layer = null } = {}) {
    this.characters = characters;
    this.camera = camera;
    this.ui = ui;
    this.audio = audio;
    this.layer = layer ?? (typeof document !== 'undefined' ? document.getElementById('reaction-layer') : null);
    this.active = null;
    this.last = null;
    this.history = [];
    this.sequence = 0;
    this.floats = new Set();
    this.onPerform = null;
  }

  attach(characters) {
    this.cancel();
    this.characters = characters;
  }

  setCamera(camera) {
    this.camera = camera;
  }

  /** Send a live reaction from the active player to the companion (or from an explicit actor). */
  send(kind, { fromId } = {}) {
    if (!this.characters || !isReactionKind(kind)) return null;
    const senderId = fromId ?? this.characters.activeId;
    if (!this.characters.actors?.[senderId]) return null;
    const exchange = createExchange(kind, senderId, ++this.sequence);
    this.active = exchange;
    this.history.push(exchange);
    if (this.history.length > 24) this.history.shift();
    const spec = REACTIONS[kind];
    this.perform(exchange.senderId, spec, 'send');
    this.ui?.reactionEvent?.({ phase: 'send', kind, senderId: exchange.senderId, recipientId: exchange.recipientId, glyph: spec.glyph });
    return exchange;
  }

  perform(actorId, spec, role) {
    const settle = REACTION_TIMING.settleAt;
    const duration = role === 'reply'
      ? settle - REACTION_TIMING.replyAt
      : role === 'return'
        ? settle - REACTION_TIMING.returnAt
        : settle;
    this.characters?.performReaction?.(actorId, spec.id, { duration });
    this.spawnFloat(actorId, spec, role);
    this.onPerform?.(actorId, spec, role);
    if (role !== 'return') this.audio?.effect?.(spec.sound);
  }

  update(dt) {
    if (!this.active) return;
    const exchange = this.active;
    const events = stepExchange(exchange, dt);
    for (const event of events) {
      if (event.type === 'reply') {
        const spec = REACTIONS[event.kind];
        this.perform(exchange.recipientId, spec, 'reply');
        this.ui?.reactionEvent?.({ phase: 'reply', kind: event.kind, senderId: exchange.senderId, recipientId: exchange.recipientId, glyph: spec.glyph });
      } else if (event.type === 'return') {
        const spec = REACTIONS[event.kind];
        this.perform(exchange.senderId, spec, 'return');
        this.ui?.reactionEvent?.({ phase: 'return', kind: event.kind, senderId: exchange.senderId, recipientId: exchange.recipientId, glyph: spec.glyph });
      } else if (event.type === 'settle') {
        this.last = { ...exchange };
        this.active = null;
        this.ui?.clearReactionStatus?.();
      }
    }
  }

  headScreen(actorId) {
    const actor = this.characters?.actors?.[actorId];
    const camera = this.camera;
    if (!actor || !camera) return null;
    const height = actor.id === 'girl' ? 1.95 : 2.1;
    const point = new THREE.Vector3(
      actor.holder.position.x,
      actor.holder.position.y + height,
      actor.holder.position.z,
    );
    point.project(camera);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.z > 1) return null;
    const width = typeof window !== 'undefined' ? window.innerWidth : 0;
    const screenHeight = typeof window !== 'undefined' ? window.innerHeight : 0;
    const x = (point.x * 0.5 + 0.5) * width;
    const y = (-point.y * 0.5 + 0.5) * screenHeight;
    if (x < 12 || x > width - 12 || y < 12 || y > screenHeight - 12) return null;
    return { x, y };
  }

  spawnFloat(actorId, spec, role) {
    if (typeof document === 'undefined') return null;
    this.layer ??= document.getElementById('reaction-layer');
    if (!this.layer) return null;
    const point = this.headScreen(actorId);
    if (!point) return null;
    const node = document.createElement('span');
    node.className = `reaction-float reaction-float--${spec.id} reaction-float--${role}`;
    node.dataset.actor = actorId;
    node.dataset.reaction = spec.id;
    node.dataset.role = role;
    node.textContent = spec.glyph;
    node.setAttribute('aria-hidden', 'true');
    node.style.left = `${point.x.toFixed(1)}px`;
    node.style.top = `${point.y.toFixed(1)}px`;
    const seed = this.sequence + this.floats.size;
    const drift = ((seed * 37) % 45) - 22;
    const tilt = ((seed * 23) % 18) - 9;
    node.style.setProperty('--drift', `${drift}px`);
    node.style.setProperty('--tilt', `${tilt}deg`);
    this.layer.append(node);
    this.floats.add(node);
    const remove = () => { node.remove(); this.floats.delete(node); };
    if (typeof setTimeout === 'function') setTimeout(remove, 1550);
    return node;
  }

  cancel() {
    this.active = null;
    this.characters?.cancelReactions?.();
    for (const node of this.floats) node.remove();
    this.floats.clear();
    this.ui?.clearReactionStatus?.();
  }

  debug() {
    const pick = (exchange) => exchange ? {
      id: exchange.id,
      kind: exchange.kind,
      senderId: exchange.senderId,
      recipientId: exchange.recipientId,
      elapsed: Number(exchange.elapsed.toFixed(3)),
      replied: exchange.replied,
      returned: exchange.returned,
      completed: exchange.completed,
    } : null;
    return {
      active: pick(this.active),
      last: pick(this.last),
      count: this.history.length,
      floats: this.floats.size,
    };
  }
}
