export const DEFAULT_SETTINGS = Object.freeze({
  music: 0.55,
  effects: 0.65,
  muted: false,
  quality: 'low',
  sensitivity: 0.9,
  joystickSize: 1,
  language: 'hi',
  reducedMotion: false,
});

export const DEFAULT_SAVE = Object.freeze({
  version: 1,
  selected: 'girl',
  hasSelected: false,
  introSeen: false,
  position: { x: 0, y: 0, z: 38 },
  pov: 'third',
  discovered: { letter: false, boat: false, balloon: false, dance: false },
  finaleSeen: false,
  settings: DEFAULT_SETTINGS,
});

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clampNumber = (value, fallback, min, max) => finite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const boolOr = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const validPosition = (position, fallback) => {
  if (!position || !finite(position.x) || !finite(position.z) || Math.hypot(position.x, position.z) > 115) {
    return { ...fallback };
  }
  return { x: position.x, y: finite(position.y) && position.y >= 0 && position.y < 5 ? position.y : 0, z: position.z };
};

export function sanitizeSave(input = {}, { reducedMotion = false } = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const candidate = source.version === 1 ? source : {};
  const s = candidate.settings && typeof candidate.settings === 'object' ? candidate.settings : DEFAULT_SETTINGS;
  const discovered = candidate.discovered && typeof candidate.discovered === 'object' ? candidate.discovered : {};
  return {
    version: 1,
    selected: candidate.selected === 'boy' ? 'boy' : 'girl',
    hasSelected: boolOr(candidate.hasSelected, false),
    introSeen: boolOr(candidate.introSeen, false),
    position: validPosition(candidate.position, DEFAULT_SAVE.position),
    pov: candidate.pov === 'first' ? 'first' : 'third',
    discovered: {
      letter: boolOr(discovered.letter, false),
      boat: boolOr(discovered.boat, false),
      balloon: boolOr(discovered.balloon, false),
      dance: boolOr(discovered.dance, false),
    },
    finaleSeen: boolOr(candidate.finaleSeen, false),
    settings: {
      music: clampNumber(s.music, DEFAULT_SETTINGS.music, 0, 1),
      effects: clampNumber(s.effects, DEFAULT_SETTINGS.effects, 0, 1),
      muted: boolOr(s.muted, false),
      quality: s.quality === 'high' ? 'high' : 'low',
      sensitivity: clampNumber(s.sensitivity, DEFAULT_SETTINGS.sensitivity, 0.3, 2),
      joystickSize: clampNumber(s.joystickSize, 1, 0.8, 1.3),
      language: s.language === 'en' ? 'en' : 'hi',
      reducedMotion: boolOr(s.reducedMotion, reducedMotion),
    },
  };
}

/** Settings and small progress only; captured photo blobs belong in IndexedDB. */
export class SaveStore {
  constructor(storage) {
    try { this.storage = storage ?? globalThis.localStorage; } catch { this.storage = null; }
    this.memory = null;
  }

  load() {
    let raw = null;
    try { raw = this.storage?.getItem('our-new-year-island:v1'); } catch { /* storage can be blocked */ }
    if (!raw) return this.memory ? sanitizeSave(this.memory) : sanitizeSave(null, { reducedMotion: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches });
    try { return sanitizeSave(JSON.parse(raw)); } catch { return this.memory ? sanitizeSave(this.memory) : sanitizeSave(); }
  }

  update(patch) {
    const next = sanitizeSave({ ...this.load(), ...patch, version: 1 });
    this.memory = next;
    try { this.storage?.setItem('our-new-year-island:v1', JSON.stringify(next)); } catch { /* memory fallback */ }
    return next;
  }

  reset() {
    try { this.storage?.removeItem('our-new-year-island:v1'); } catch { /* memory fallback */ }
    this.memory = null;
    return this.load();
  }
}
