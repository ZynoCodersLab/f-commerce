'use client';

import type { ComponentType, ReactNode } from 'react';
import { useState } from 'react';
import {
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  Settings,
  ShoppingBag,
  Store,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react';
import Image from 'next/image';
import NextLink from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Badge, Button, Sheet } from '@/components/ui/primitives';
import { ThemeToggle } from '@/components/theme/theme';
import { useBusinessSettings } from '@/components/business/business-settings-provider';
import { OwnerNameBanner } from '@/components/shell/owner-name-banner';
import { logout } from '@/lib/auth-client';
import { formatBusinessDayLabel, formatBusinessGreeting, todayInTimeZone } from '@/lib/timezone';

type RouteItem = {
  href: string;
  label: string;
  icon: ComponentType<{ 'aria-hidden'?: boolean; size?: number }>;
};

const routes: RouteItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/orders', label: 'Orders', icon: ShoppingBag },
  { href: '/customers', label: 'Customers', icon: Users },
  { href: '/products', label: 'Products', icon: Package },
];

const paymentsRoute: RouteItem = { href: '/payments', label: 'Payments', icon: Wallet };

/** Desktop sidebar shows Payments directly; phone bottom bar stays at 5 slots (4 + More). */
const desktopRoutes: RouteItem[] = [...routes, paymentsRoute];

const desktopSecondaryRoutes: RouteItem[] = [
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/settings/team', label: 'Team', icon: UsersRound },
];

const mobileSecondaryRoutes: RouteItem[] = [paymentsRoute, ...desktopSecondaryRoutes];

function activeHref(pathname: string, items: RouteItem[]): string | null {
  let active: string | null = null;
  for (const item of items) {
    if (pathname !== item.href && !pathname.startsWith(`${item.href}/`)) continue;
    if (!active || item.href.length > active.length) active = item.href;
  }
  return active;
}

function RouteLink({
  active,
  item,
  mobile = false,
}: {
  active: boolean;
  item: RouteItem;
  mobile?: boolean;
}) {
  return (
    <NextLink
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-11 items-center rounded-md px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky ${mobile ? 'min-w-0 flex-col justify-center gap-1 px-1 text-[0.65rem] whitespace-nowrap' : 'gap-3'} ${active ? 'bg-sky-soft text-sky-strong' : 'text-body hover:bg-surface-muted hover:text-ink'}`}
      href={item.href}
    >
      <item.icon aria-hidden={true} size={18} />
      <span>{item.label}</span>
    </NextLink>
  );
}

function LogoutButton({ loggingOut, onLogout }: { loggingOut: boolean; onLogout: () => void }) {
  return (
    <Button
      className="w-full"
      disabled={loggingOut}
      onClick={onLogout}
      type="button"
      variant="secondary"
    >
      <LogOut aria-hidden="true" size={18} />
      {loggingOut ? 'Logging out...' : 'Log out'}
    </Button>
  );
}

function MoreMenu({
  items,
  loggingOut,
  onClose,
  onLogout,
  pathname,
}: {
  items: RouteItem[];
  loggingOut: boolean;
  onClose: () => void;
  onLogout: () => void;
  pathname: string;
}) {
  const currentHref = activeHref(pathname, items);

  return (
    <div className="grid gap-2">
      <p className="text-sm text-body">
        Utilities and secondary areas live here as they are added.
      </p>
      <nav aria-label="Secondary navigation" className="grid gap-1">
        {items.map((item) => (
          <div
            className={item.href === paymentsRoute.href ? 'lg:hidden' : undefined}
            key={item.href}
            onClick={onClose}
          >
            <RouteLink active={currentHref === item.href} item={item} />
          </div>
        ))}
      </nav>
      <div className="mt-2 border-t border-border pt-3">
        <LogoutButton loggingOut={loggingOut} onLogout={onLogout} />
      </div>
    </div>
  );
}

function businessInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function AppLogo({
  size,
  imageClassName,
  wrapperClassName,
}: {
  size: number;
  imageClassName: string;
  wrapperClassName?: string;
}) {
  return (
    <span className={wrapperClassName}>
      <Image
        alt=""
        className={`app-logo-light ${imageClassName}`}
        height={size}
        src="/logo-light.png"
        unoptimized
        width={size}
      />
      <Image
        alt=""
        className={`app-logo-dark ${imageClassName}`}
        height={size}
        src="/logo-dark.png"
        unoptimized
        width={size}
      />
    </span>
  );
}

function BusinessLogo({ logoUrl, name }: { logoUrl: string | null; name: string }) {
  if (logoUrl) {
    return (
      // Cloudinary already serves the stored asset from its CDN; keep the
      // URL as-is instead of proxying it through the image optimizer.
      <Image
        alt=""
        className="size-10 shrink-0 rounded-md bg-surface object-contain"
        height={40}
        src={logoUrl}
        unoptimized
        width={40}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center rounded-md bg-sky-soft font-mono text-xs font-semibold text-sky-strong"
    >
      {businessInitials(name) || <Store aria-hidden="true" size={18} />}
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const currentHref = activeHref(pathname, desktopRoutes);
  const router = useRouter();
  const [moreSource, setMoreSource] = useState<'desktop' | 'mobile' | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const {
    businessId,
    currency,
    timezone,
    name: businessName,
    logoUrl,
    role,
    userName,
    userEmail,
    needsNameConfirmation,
    mounted,
  } = useBusinessSettings();
  const businessDay = mounted ? todayInTimeZone(timezone) : null;
  const businessDayLabel = mounted ? formatBusinessDayLabel(timezone) : null;
  const greetingPrefix = mounted ? formatBusinessGreeting(timezone) : null;
  const displayPerson = (userName ?? '').trim() || (userEmail ?? '').trim();
  const headerGreeting = greetingPrefix
    ? displayPerson
      ? `${greetingPrefix}, ${displayPerson}`
      : greetingPrefix
    : 'Welcome';
  const badgeLabel = currency ? `${timezone} · ${currency}` : timezone;
  const workspaceLabel = role === 'STAFF' ? 'Staff workspace' : 'Owner workspace';

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    await logout();
    router.replace('/login');
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <aside
        aria-label="Sidebar"
        className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-border bg-surface px-5 py-6 lg:flex"
      >
        <div className="mb-10 flex items-center gap-3 px-1">
          <AppLogo
            imageClassName="size-20 rounded-md object-contain"
            size={80}
            wrapperClassName="shrink-0"
          />
          <div>
            <p className="font-mono text-sm uppercase tracking-widest text-sky-strong">
              F Commerce
            </p>
            <p className="text-base font-semibold text-ink">Order Desk</p>
          </div>
        </div>
        <nav aria-label="Primary navigation" className="grid gap-1">
          {desktopRoutes.map((item) => (
            <RouteLink active={currentHref === item.href} item={item} key={item.href} />
          ))}
          <button
            className="flex min-h-11 items-center gap-3 rounded-md px-3 text-left text-sm font-semibold text-body transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            onClick={() => setMoreSource('desktop')}
            type="button"
          >
            <MoreHorizontal aria-hidden="true" size={18} />
            <span>More</span>
          </button>
        </nav>
        <div className="mt-auto grid gap-4 rounded-lg border border-border bg-surface-muted p-4">
          <div className="flex min-w-0 items-center gap-3">
            <BusinessLogo logoUrl={logoUrl} name={businessName} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">
                {businessName || 'Your business'}
              </p>
              <p className="text-xs text-muted">{workspaceLabel}</p>
            </div>
          </div>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <Badge className="min-w-0 max-w-full">
              <span className="truncate">{badgeLabel}</span>
            </Badge>
            <ThemeToggle />
          </div>
          <LogoutButton loggingOut={loggingOut} onLogout={handleLogout} />
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur">
          <div className="px-3 py-3 sm:px-6 lg:px-10 lg:py-0">
            <div className="lg:flex lg:min-h-16 lg:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <AppLogo
                    imageClassName="size-11 rounded-md object-contain"
                    size={44}
                    wrapperClassName="shrink-0 lg:hidden"
                  />
                  <p className="min-h-4 min-w-0 whitespace-nowrap font-mono text-[0.65rem] uppercase tracking-wide text-sky-strong">
                    {businessDay && businessDayLabel ? (
                      <time dateTime={businessDay}>{businessDayLabel}</time>
                    ) : null}
                  </p>
                  <div className="ml-auto flex shrink-0 items-center gap-2 lg:hidden">
                    <ThemeToggle />
                    <button
                      aria-label="Open navigation"
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border bg-surface text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                      onClick={() => setMoreSource('mobile')}
                      type="button"
                    >
                      <Menu aria-hidden="true" size={18} />
                    </button>
                  </div>
                </div>

                <div className="mt-2 pl-13 lg:mt-0 lg:pl-0">
                  <Badge className="whitespace-nowrap lg:hidden">{badgeLabel}</Badge>
                  <h1 className="mt-2 text-lg font-semibold text-ink lg:mt-1">{headerGreeting}</h1>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 pb-28 pt-8 sm:px-6 lg:px-10 lg:pb-10">
          {needsNameConfirmation ? <OwnerNameBanner key={`${businessId}:${userEmail}`} /> : null}
          {needsNameConfirmation ? (
            <OwnerNameBanner key={`${businessId}:${userEmail}`} />
          ) : null}
          {children}
        </main>

        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface/95 px-2 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur lg:hidden"
        >
          {routes.map((item) => (
            <RouteLink active={currentHref === item.href} item={item} key={item.href} mobile />
          ))}
          <button
            className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-md text-xs font-semibold text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            onClick={() => setMoreSource('mobile')}
            type="button"
          >
            <MoreHorizontal aria-hidden="true" size={18} />
            <span>More</span>
          </button>
        </nav>
      </div>

      <Sheet onClose={() => setMoreSource(null)} open={moreSource !== null} title="More">
        <MoreMenu
          items={moreSource === 'desktop' ? desktopSecondaryRoutes : mobileSecondaryRoutes}
          loggingOut={loggingOut}
          onClose={() => setMoreSource(null)}
          onLogout={handleLogout}
          pathname={pathname}
        />
      </Sheet>
    </div>
  );
}
