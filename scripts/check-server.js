import { describe, expect, it } from 'vitest';

// This connection check runs outside the browser so a stopped dev server is visible.
describe('local test server', () => {
  it('serves the game HTML', async () => {
    const response = await fetch('http://127.0.0.1:5173/', { signal: AbortSignal.timeout(5000) });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Our New Year Island');
  });
});
