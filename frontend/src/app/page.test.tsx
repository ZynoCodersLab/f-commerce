import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirectMock = vi.fn();

vi.mock('next/navigation', () => ({
  redirect: (...args: unknown[]) => redirectMock(...args),
}));

import Home from './page';

describe('Home route redirect', () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  // covers: AC-1
  it('redirects temporarily to /dashboard (AC-1)', () => {
    Home();
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith('/dashboard');
  });
});
