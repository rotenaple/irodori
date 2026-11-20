import { describe, expect, it } from 'vitest';
import { JobGuard } from '../../../utils/jobGuard';

describe('JobGuard', () => {
  it('accepts only the current job id', () => {
    const guard = new JobGuard();
    const first = guard.start();

    expect(guard.isCurrent(first)).toBe(true);
    expect(guard.isCurrent(first - 1)).toBe(false);
    expect(guard.isCurrent(undefined)).toBe(false);
  });

  it('rejects stale results after a new job starts', () => {
    const guard = new JobGuard();
    const first = guard.start();
    const second = guard.start();

    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
    expect(second).toBeGreaterThan(first);
  });

  it('rejects every response after cancellation', () => {
    const guard = new JobGuard();
    const first = guard.start();
    guard.cancel();

    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.activeJobId).toBeNull();
  });

  it('keeps increasing ids even after cancellation', () => {
    const guard = new JobGuard();
    const first = guard.start();
    guard.cancel();
    const second = guard.start();

    expect(second).toBeGreaterThan(first);
    expect(guard.isCurrent(second)).toBe(true);
  });
});
