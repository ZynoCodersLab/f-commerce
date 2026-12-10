'use client';

import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { MarketingLink } from './hard-nav-link';

interface ActiveMarketingLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  activeClassName?: string;
  inactiveClassName?: string;
  children: ReactNode;
}

/**
 * Navigation link that marks the active marketing route with
 * `aria-current="page"` while staying compatible with static prerendering.
 * Delegates `/contact` and app paths to a full document anchor (AC-2, AC-4).
 */
export function ActiveMarketingLink({
  href,
  className = '',
  activeClassName = '',
  inactiveClassName = '',
  children,
  ...props
}: ActiveMarketingLinkProps) {
  const pathname = usePathname();
  const isCurrent = pathname === href;

  return (
    <MarketingLink
      href={href}
      aria-current={isCurrent ? 'page' : undefined}
      className={`${className} ${isCurrent ? activeClassName : inactiveClassName}`.trim()}
      {...props}
    >
      {children}
    </MarketingLink>
  );
}
