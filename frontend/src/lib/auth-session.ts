export const TOKEN_KEY = 'accessToken';
export const BUSINESS_ID_KEY = 'businessId';

type AuthListener = () => void;
const authListeners = new Set<AuthListener>();
let authSessionGeneration = 0;

export interface AuthUser {
  accessToken: string;
  businessId: string;
}

/**
 * Monotonically increasing counter bumped on sign in, sign out, and business
 * switches (`setAuth` / `clearAuth`), but not on silent token refreshes.
 * Consumers with non-JWT tokens use it to detect session changes across awaits.
 */
export function getAuthSessionGeneration(): number {
  return authSessionGeneration;
}

export function bumpAuthSessionGeneration(): void {
  authSessionGeneration += 1;
}

/** Notify subscribers when the active auth changes in this tab. */
export function subscribeToAuth(listener: AuthListener): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function notifyAuthChange(): void {
  authListeners.forEach((listener) => listener());
}

/**
 * Subscribe to session changes in this tab and across tabs (`storage` events).
 * Kept free of API and schema imports so public marketing pages never bundle
 * seller app token-refresh or validation code.
 */
export function subscribeToSession(onChange: () => void): () => void {
  const unsubscribeAuth = subscribeToAuth(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    unsubscribeAuth();
    window.removeEventListener('storage', onChange);
  };
}

export function getAuth(): AuthUser | null {
  const accessToken = localStorage.getItem(TOKEN_KEY);
  const businessId = localStorage.getItem(BUSINESS_ID_KEY);
  if (!accessToken || !businessId) return null;
  return { accessToken, businessId };
}
