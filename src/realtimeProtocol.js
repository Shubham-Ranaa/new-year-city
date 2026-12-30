/**
 * Shared helpers for live "play together".
 * Pure functions only: imported by the browser client, the Socket.IO server and the tests,
 * so both sides agree on who is who, validation and remote smoothing.
 *
 * There are no rooms or codes: the whole game has one little island shared by the two
 * people — one plays as the girl, the other as the boy.
 */
export const ACTOR_IDS = Object.freeze(['girl', 'boy']);
export const REACTION_KINDS = Object.freeze(['heart', 'smile', 'sparkle', 'dance']);
export const CHAT_MAX_LENGTH = 160;
export const ROOM_CODE_LENGTH = 4;
/** Readable room codes: no 0/1/O/I look-alikes. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(random = Math.random) {
  let code = '';
  for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
    const roll = Math.min(0.999999, Math.max(0, Number(random()) || 0));
    code += ROOM_CODE_ALPHABET[Math.floor(roll * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(code) {
  return typeof code === 'string' && code.length === ROOM_CODE_LENGTH && /^[A-Z0-9]+$/.test(code);
}

/** Read ?room=CODE from a full URL or a query string. Returns '' when missing or malformed. */
export function roomCodeFromUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  let query = value;
  const queryIndex = query.indexOf('?');
  if (queryIndex >= 0) query = query.slice(queryIndex + 1);
  const hashIndex = query.indexOf('#');
  if (hashIndex >= 0) query = query.slice(0, hashIndex);
  if (!query) return '';
  let raw = '';
  try { raw = new URLSearchParams(query).get('room') ?? ''; } catch { return ''; }
  const code = normalizeRoomCode(raw);
  return isValidRoomCode(code) ? code : '';
}

/** Build the shareable invite link: <origin><pathname>?room=CODE */
export function shareLink(origin, pathname = '/', code = '') {
  const base = String(origin ?? '').replace(/\/+$/, '');
  const path = String(pathname || '/').startsWith('/') ? String(pathname || '/') : `/${pathname}`;
  const room = normalizeRoomCode(code);
  return `${base}${path}${isValidRoomCode(room) ? `?room=${room}` : ''}`;
}
export const REMOTE_POSES = Object.freeze([
  'roam', 'walk', 'run', 'jump', 'swim', 'idle', 'idle_breathe', 'idle_look_around',
  'talk', 'wave', 'dance', 'sit_chair_idle', 'ride',
]);

export function partnerActor(id) {
  return id === 'girl' ? 'boy' : id === 'boy' ? 'girl' : null;
}

/** Pick the actor a player controls: their chosen one if free, else whichever of the two is free. */
export function assignActor(preferred, taken = []) {
  const used = new Set(Array.isArray(taken) ? taken : []);
  if (ACTOR_IDS.includes(preferred) && !used.has(preferred)) return preferred;
  for (const id of ACTOR_IDS) if (!used.has(id)) return id;
  return null;
}

export function wrapAngle(angle) {
  const value = Number.isFinite(Number(angle)) ? Number(angle) : 0;
  let wrapped = (value + Math.PI) % (Math.PI * 2);
  if (wrapped < 0) wrapped += Math.PI * 2;
  return wrapped - Math.PI;
}

const round = (value, digits = 3) => Number(Number(value).toFixed(digits));

/** Accept only plausible, finite movement from the other phone. */
export function sanitizePeerState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const number = (value, fallback, min, max) => {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  };
  const pose = typeof source.pose === 'string' && REMOTE_POSES.includes(source.pose) ? source.pose : 'roam';
  const activity = typeof source.activity === 'string' && /^[a-z]{1,16}$/.test(source.activity) ? source.activity : '';
  return {
    x: round(number(source.x, 0, -125, 125)),
    y: round(number(source.y, 0, -4, 60)),
    z: round(number(source.z, 0, -125, 125)),
    heading: round(wrapAngle(number(source.heading, 0, -1000, 1000))),
    pose,
    activity,
  };
}

/**
 * Move the remote partner smoothly towards the last received state.
 * Large jumps (joining, teleport) snap; ordinary walking glides with exponential smoothing.
 */
export function smoothRemoteState(current, target, dt, { speed = 11, turnSpeed = 13, snapDistance = 14 } = {}) {
  const from = {
    x: Number(current?.x) || 0,
    y: Number(current?.y) || 0,
    z: Number(current?.z) || 0,
    heading: Number(current?.heading) || 0,
  };
  const to = {
    x: Number(target?.x) || 0,
    y: Number(target?.y) || 0,
    z: Number(target?.z) || 0,
    heading: Number(target?.heading) || 0,
  };
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  if (distance >= snapDistance) return { x: to.x, y: to.y, z: to.z, heading: to.heading };
  const step = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
  const blend = 1 - Math.exp(-speed * step);
  const turn = 1 - Math.exp(-turnSpeed * step);
  const delta = wrapAngle(to.heading - from.heading);
  return {
    x: from.x + (to.x - from.x) * blend,
    y: from.y + (to.y - from.y) * blend,
    z: from.z + (to.z - from.z) * blend,
    heading: wrapAngle(from.heading + delta * turn),
  };
}

/** Same rules as the in-game chat: strip control characters, collapse whitespace, cap the length. */
export function sanitizeChatMessage(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= CHAT_MAX_LENGTH) return cleaned;
  return cleaned.slice(0, CHAT_MAX_LENGTH).trimEnd();
}
