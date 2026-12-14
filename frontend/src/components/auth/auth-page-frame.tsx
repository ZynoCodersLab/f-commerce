'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import { ArrowLeft } from 'lucide-react';
import { HardNavLink } from '@/components/marketing/hard-nav-link';
import { Card } from '@/components/ui/primitives';
import { ThemeToggle } from '@/components/theme/theme';

interface AuthPageFrameProps {
  children: ReactNode;
  footer?: ReactNode;
  showBackToHome?: boolean;
}

/**
 * Shared public authentication surface matching `/login`: light and dark
 * adaptive F Commerce logo linking to home, wordmark, theme switch, elevated
 * card, optional footer note, and a full-document link back to `/`.
 */
export function AuthPageFrame({ children, footer, showBackToHome = true }: AuthPageFrameProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-8 sm:px-6">
      <div className="w-full max-w-md space-y-6">
        <header className="flex items-center justify-between gap-4">
          <HardNavLink
            className="inline-flex min-h-11 items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            href="/"
          >
            <span className="inline-flex shrink-0">
              <Image
                alt=""
                className="app-logo-light size-12 rounded-md object-contain"
                height={48}
                src="/logo-light.png"
                unoptimized
                width={48}
              />
              <Image
                alt=""
                className="app-logo-dark size-12 rounded-md object-contain"
                height={48}
                src="/logo-dark.png"
                unoptimized
                width={48}
              />
            </span>
            <span>
              <span className="block font-mono text-xs uppercase tracking-widest text-sky-strong">
                F Commerce
              </span>{' '}
              <span className="block text-sm font-semibold text-ink">Order Desk</span>
            </span>
          </HardNavLink>
          <ThemeToggle />
        </header>

        <Card className="p-6 sm:p-8">{children}</Card>

        {(footer || showBackToHome) && (
          <div className="space-y-2 text-center">
            {footer && <p className="px-2 text-xs leading-relaxed text-muted">{footer}</p>}
            {showBackToHome && (
              <div className="flex justify-center">
                <HardNavLink
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-body transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                  href="/"
                >
                  <ArrowLeft aria-hidden="true" size={16} />
                  <span>Back to home</span>
                </HardNavLink>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
