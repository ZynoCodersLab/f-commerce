import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUSINESS_ID_KEY,
  TOKEN_KEY,
  getAuth,
  notifyAuthChange,
  subscribeToSession,
} from './auth-session';

describe('auth-session (AC-3)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns null unless both accessToken and businessId exist in localStorage (AC-3)', () => {
    expect(getAuth()).toBeNull();

    window.localStorage.setItem(TOKEN_KEY, 'tok-only');
    expect(getAuth()).toBeNull();

    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.setItem(BUSINESS_ID_KEY, 'biz-only');
    expect(getAuth()).toBeNull();

    window.localStorage.setItem(TOKEN_KEY, 'tok-1');
    expect(getAuth()).toEqual({ accessToken: 'tok-1', businessId: 'biz-only' });
  });

  it('subscribes to same-tab auth changes and cross-tab storage events, and cleans up both listeners (AC-3)', () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeToSession(onChange);

    notifyAuthChange();
    window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY, newValue: 'tok-2' }));
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();
    notifyAuthChange();
    window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY, newValue: null }));
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
