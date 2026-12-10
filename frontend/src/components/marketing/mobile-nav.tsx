'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { HEADER_NAV_ROUTES } from '@/lib/marketing-routes';
import { SITE_CONTENT } from '@/content/marketing/site';
import { MarketingLink } from './hard-nav-link';
import { HeaderAuthActions } from './header-auth-actions';

/**
 * Mobile disclosure navigation shown below the `md` breakpoint (AC-2).
 * Houses the marketing page links and the AC-3 auth actions so the header bar
 * never overflows at 320px. Escape or selecting a link closes the panel and
 * returns focus to the toggle button.
 */
export function MobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const closeAndReturnFocus = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="md:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? 'Close menu' : 'Open menu'}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border bg-surface text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
      >
        {open ? <X aria-hidden="true" size={20} /> : <Menu aria-hidden="true" size={20} />}
      </button>

      {open && (
        <div
          id={panelId}
          className="absolute inset-x-0 top-full z-40 border-b border-border bg-surface px-4 pb-5 pt-3 shadow-panel"
        >
          <nav aria-label={SITE_CONTENT.mobileNavAriaLabel}>
            <ul className="space-y-1">
              {HEADER_NAV_ROUTES.map((route) => {
                const isCurrent = pathname === route.href;
                return (
                  <li key={route.href}>
                    <MarketingLink
                      href={route.href}
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={closeAndReturnFocus}
                      className={`flex min-h-11 items-center rounded-md px-3 text-base font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky ${
                        isCurrent
                          ? 'bg-sky-soft font-semibold text-sky-strong underline decoration-2 underline-offset-4'
                          : 'text-body hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      {route.label}
                    </MarketingLink>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="mt-4 border-t border-border pt-4">
            <HeaderAuthActions layout="stacked" onNavigate={closeAndReturnFocus} />
          </div>
        </div>
      )}
    </div>
  );
}
