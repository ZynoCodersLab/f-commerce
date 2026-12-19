import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeBoundary } from '@/components/theme/theme';
import { SITE_CONTENT, getSupportMailtoUrl, getWhatsAppUrl } from '@/content/marketing/site';
import { clearAuth, setAuth } from '@/lib/auth-client';
import { render } from '@/test-utils/render';

const replaceMock = vi.fn();
const stableRouter = { replace: replaceMock, push: vi.fn() };
vi.mock('next/navigation', () => ({
  usePathname: () => '/support',
  useRouter: () => stableRouter,
}));

import SupportPage from './page';

function jsonResponse(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const businessBody = {
  success: true,
  data: {
    name: 'Maya Traders',
    currency: 'BDT',
    timezone: 'Asia/Dhaka',
    logoUrl: null,
    role: 'STAFF',
    userName: 'Sam Staff',
    userEmail: 'sam@example.com',
    needsNameConfirmation: false,
  },
  message: 'Business loaded',
};

describe('SupportPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => jsonResponse(200, businessBody)),
    );
  });

  it('redirects unauthenticated visitors to /login', async () => {
    clearAuth();

    render(
      <ThemeBoundary>
        <SupportPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/login');
    });
    expect(screen.queryByRole('heading', { name: /^support$/i })).toBeNull();
  });

  it('lists email, WhatsApp, Facebook, and community support for signed in staff', async () => {
    setAuth({ accessToken: 'tok', businessId: 'biz-1' });

    render(
      <ThemeBoundary>
        <SupportPage />
      </ThemeBoundary>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: 'Support' })).toBeVisible();
    expect(await screen.findByText('Staff workspace')).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Sidebar' })).toBeVisible();

    for (const heading of ['Email support', 'WhatsApp', 'Facebook', 'Community group']) {
      expect(screen.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    }

    const emailLink = screen.getByRole('link', { name: SITE_CONTENT.supportEmail });
    expect(emailLink).toHaveAttribute('href', getSupportMailtoUrl());
    expect(emailLink).not.toHaveAttribute('target');

    const whatsappLink = screen.getByRole('link', { name: 'Chat on WhatsApp' });
    expect(whatsappLink).toHaveAttribute('href', getWhatsAppUrl());
    expect(whatsappLink).toHaveAttribute('target', '_blank');
    expect(whatsappLink).toHaveAttribute('rel', 'noopener noreferrer');

    const facebookLink = screen.getByRole('link', { name: 'Message on Facebook' });
    expect(facebookLink).toHaveAttribute('href', SITE_CONTENT.facebookUrl);
    expect(facebookLink).toHaveAttribute('target', '_blank');
    expect(facebookLink).toHaveAttribute('rel', 'noopener noreferrer');

    const groupLink = screen.getByRole('link', { name: 'Join the Facebook group' });
    expect(groupLink).toHaveAttribute('href', 'https://www.facebook.com/groups/fcommercecommunity');
    expect(groupLink).toHaveAttribute('target', '_blank');
    expect(groupLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(
      screen.getByText(
        'Share thoughts, get support, and connect with other sellers in the F Commerce Community Facebook group.',
      ),
    ).toBeVisible();
  });
});
