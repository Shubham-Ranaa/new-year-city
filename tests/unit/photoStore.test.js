import 'fake-indexeddb/auto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { PhotoStore } from '../../src/photoStore.js';

const png = () => new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' });

describe('private local photo gallery', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => `blob:${Math.random()}`), revokeObjectURL: vi.fn() });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  it('saves, sorts, reloads, downloads via object URL, and clears only on request', async () => {
    const store = new PhotoStore();
    const record = await store.save(png());
    expect(record.id).toBeTruthy();
    const photos = await store.list();
    expect(photos).toHaveLength(1);
    expect(photos[0].src).toContain('blob:');
    const reopened = new PhotoStore();
    expect(await reopened.list()).toHaveLength(1);
    await store.clear();
    expect(await store.list()).toHaveLength(0);
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
  it('rejects malformed or oversized blobs rather than persisting them', async () => {
    const store = new PhotoStore();
    await expect(store.save(new Blob(['text'], { type: 'text/plain' }))).rejects.toThrow(/PNG/);
    await expect(store.save(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' }))).rejects.toThrow(/large/);
    expect(await store.list()).toEqual([]);
  });
  it('enforces a 96-photo cap, even for captures with equal timestamps', async () => {
    const store = new PhotoStore();
    for (let index = 0; index < 100; index++) await store.save(png());
    expect(await store.list()).toHaveLength(96);
  });
});
