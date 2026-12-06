import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('__MP_BUILD__', { sha: 'aaaaaaa', time: '2026-12-06T10:00:00.000Z' });
const { buildDate, isNewer } = await import('../../app/utils/build');

describe('app build', () => {
  it('a different commit or build time is newer; the same build is not', () => {
    const cur = { sha: 'aaaaaaa', time: '2026-12-06T10:00:00.000Z' };
    expect(isNewer(null, cur)).toBe(false);
    expect(isNewer({ ...cur }, cur)).toBe(false);
    expect(isNewer({ ...cur, sha: 'bbbbbbb' }, cur)).toBe(true);
    expect(isNewer({ ...cur, time: '2026-12-06T11:00:00.000Z' }, cur)).toBe(true);
  });
  it('formats the build date, with the year only when it differs', () => {
    const now = new Date('2026-12-07T00:00:00Z');
    expect(buildDate('2026-12-06T10:00:00.000Z', now)).not.toMatch(/2026/);
    expect(buildDate('2025-12-06T10:00:00.000Z', now)).toMatch(/2025/);
    expect(buildDate('nope', now)).toBe('');
  });
});
