'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import { Card } from '@/components/ui/primitives';
import { ThemeToggle } from '@/components/theme/theme';

/**
 * Shared public authentication surface matching `/login`: light and dark
 * adaptive F Commerce logo, wordmark, theme switch, and elevated card.
 */
export function AuthPageFrame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-8 sm:px-6">
      <div className="w-full max-w-md space-y-6">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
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
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-sky-strong">
                F Commerce
              </p>
              <p className="text-sm font-semibold text-ink">Order Desk</p>
            </div>
          </div>
          <ThemeToggle />
        </header>

        <Card className="p-6 sm:p-8">{children}</Card>

        {footer && <p className="px-2 text-center text-xs leading-relaxed text-muted">{footer}</p>}
      </div>
    </main>
  );
}
