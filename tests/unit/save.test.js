import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SaveStore, sanitizeSave, DEFAULT_SETTINGS } from '../../src/save.js';

function memoryStorage() {
  const values = new Map();
  return { getItem: vi.fn(key => values.get(key) ?? null), setItem: vi.fn((key, value) => values.set(key, value)), removeItem: vi.fn(key => values.delete(key)) };
}

describe('safe saved progress', () => {
  it('sanitizes corrupt and malicious persisted values', () => {
    expect(sanitizeSave({ version: 2, hasSelected: true }).hasSelected).toBe(false);
    expect(sanitizeSave({ version: 1, position: { x: Infinity, z: NaN } }).position).toEqual({ x: 0, y: 0, z: 38 });
    expect(sanitizeSave({ version: 1, selected: 'cat', pov: 'inside', settings: { music: 200 } }).selected).toBe('girl');
    expect(sanitizeSave({ version: 1, settings: { music: 200 } }).settings.music).toBe(1);
    expect(() => sanitizeSave(null)).not.toThrow();
  });
  it('persists settings without mutating defaults', () => {
    const storage = memoryStorage();
    const store = new SaveStore(storage);
    const saved = store.update({ hasSelected: true, selected: 'boy', pov: 'first', discovered: { letter: true } });
    expect(saved.selected).toBe('boy');
    expect(store.load().hasSelected).toBe(true);
    expect(DEFAULT_SETTINGS).toMatchObject({ quality: 'low', music: 0.55 });
    store.reset();
    expect(store.load().pov).toBe('third');
  });
  it('continues in memory when browser storage is forbidden', () => {
    const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
    const store = new SaveStore(blocked);
    store.update({ hasSelected: true, pov: 'first' });
    expect(store.load().pov).toBe('first');
    expect(store.reset().hasSelected).toBe(false);
  });
  it('handles a corrupt saved JSON without stopping the game', () => {
    const storage = memoryStorage(); storage.getItem.mockReturnValue('{broken');
    expect(new SaveStore(storage).load().position.z).toBe(38);
  });
});
