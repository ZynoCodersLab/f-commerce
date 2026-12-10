'use client';

import { useCallback, useEffect, useRef } from 'react';
import Script from 'next/script';

const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
  'error-callback'?: () => void;
}

interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

interface TurnstileWidgetProps {
  siteKey: string;
  resetKey: number;
  onToken: (token: string) => void;
  onExpire: () => void;
  onError: () => void;
}

/**
 * Cloudflare Turnstile managed-mode widget for `/contact` (AC-13, AC-17).
 * Loads the explicit script via `next/script`, passes `action: 'contact'`,
 * surfaces script/widget failures to the parent fallback alert, supports resets
 * via `resetKey`, and always removes the widget on unmount.
 */
export function TurnstileWidget({
  siteKey,
  resetKey,
  onToken,
  onExpire,
  onError,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onToken, onExpire, onError });

  useEffect(() => {
    callbacksRef.current = { onToken, onExpire, onError };
  }, [onToken, onExpire, onError]);

  const mountWidget = useCallback(() => {
    if (widgetIdRef.current !== null) return;
    const container = containerRef.current;
    const api = typeof window !== 'undefined' ? window.turnstile : undefined;
    if (!container || !api) return;

    try {
      widgetIdRef.current = api.render(container, {
        sitekey: siteKey,
        action: 'contact',
        theme: 'auto',
        callback: (token: string) => callbacksRef.current.onToken(token),
        'expired-callback': () => callbacksRef.current.onExpire(),
        'timeout-callback': () => callbacksRef.current.onExpire(),
        'error-callback': () => callbacksRef.current.onError(),
      });
    } catch {
      callbacksRef.current.onError();
    }
  }, [siteKey]);

  useEffect(() => {
    mountWidget();

    return () => {
      const id = widgetIdRef.current;
      widgetIdRef.current = null;
      if (id !== null && typeof window !== 'undefined') {
        try {
          window.turnstile?.remove(id);
        } catch {
          // Ignore teardown errors when the script was blocked or unloaded.
        }
      }
    };
  }, [mountWidget]);

  useEffect(() => {
    if (resetKey === 0) return;
    const id = widgetIdRef.current;
    if (id !== null && typeof window !== 'undefined') {
      try {
        window.turnstile?.reset(id);
      } catch {
        callbacksRef.current.onError();
      }
    }
  }, [resetKey]);

  return (
    <div>
      <Script
        src={TURNSTILE_SCRIPT_SRC}
        strategy="afterInteractive"
        onReady={mountWidget}
        onError={() => callbacksRef.current.onError()}
      />
      <div ref={containerRef} className="min-h-[65px] max-w-full overflow-x-auto" />
    </div>
  );
}
