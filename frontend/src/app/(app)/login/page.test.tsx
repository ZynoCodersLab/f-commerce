import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeBoundary } from '@/components/theme/theme';
import { getAuth, setAuth } from '@/lib/auth-client';

const replaceMock = vi.fn();
const stableRouter = { replace: replaceMock };
let currentSearchParams = new URLSearchParams();
vi.mock('next/navigation', () => ({
  usePathname: () => '/login',
  useRouter: () => stableRouter,
  useSearchParams: () => currentSearchParams,
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => {
    void _prefetch;
    return (
      <a data-next-link="true" href={href} {...props}>
        {children}
      </a>
    );
  },
}));

import LoginPage from './page';

function jsonResponse(status: number, body: object): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    currentSearchParams = new URLSearchParams();
  });

  it('renders the sign in form by default', () => {
    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeVisible();
    expect(screen.getByRole('textbox', { name: /email/i })).toBeVisible();
    expect(screen.getByLabelText(/password/i)).toBeVisible();
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeEnabled();
  });

  it('toggles to the register form and shows Business name, Your name, Email, and Password in order (AC-9, AC-12)', async () => {
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));

    expect(screen.getByRole('heading', { name: /create your account/i })).toBeVisible();
    const businessInput = screen.getByLabelText(/business name/i);
    const ownerInput = screen.getByLabelText(/your name/i);
    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);

    expect(businessInput).toHaveAttribute('id', 'business-name');
    expect(businessInput).toHaveAttribute('name', 'businessName');
    expect(businessInput).toHaveAttribute('autocomplete', 'organization');
    expect(businessInput).toHaveAttribute('maxlength', '120');

    expect(ownerInput).toHaveAttribute('id', 'owner-name');
    expect(ownerInput).toHaveAttribute('name', 'name');
    expect(ownerInput).toHaveAttribute('autocomplete', 'name');
    expect(ownerInput).toHaveAttribute('maxlength', '120');

    expect(emailInput).toHaveAttribute('id', 'email');
    expect(emailInput).toHaveAttribute('name', 'email');
    expect(emailInput).toHaveAttribute('type', 'email');
    expect(emailInput).toHaveAttribute('autocomplete', 'email');

    expect(passwordInput).toHaveAttribute('id', 'password');
    expect(passwordInput).toHaveAttribute('name', 'password');
    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(passwordInput).toHaveAttribute('autocomplete', 'new-password');

    const form = businessInput.closest('form');
    expect(form).not.toBeNull();
    expect(form).toHaveAttribute('novalidate');
    const orderedIds = Array.from(form!.querySelectorAll('input')).map((el) => el.id);
    expect(orderedIds).toEqual(['business-name', 'owner-name', 'email', 'password']);

    expect(screen.getByRole('button', { name: /^create account$/i })).toBeEnabled();
  });

  it('stores token and businessId and sends a fresh owner to /onboarding', async () => {
    // The sign in succeeds, then the profile check says onboarding is unfinished.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'tok-123', businessId: 'biz-1' }))
      .mockResolvedValueOnce(
        jsonResponse(403, {
          error: 'Onboarding required',
          message: 'Please complete your business profile before accessing this resource',
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByRole('textbox', { name: /email/i }), 'a@b.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/onboarding');
    });
    expect(getAuth()).toEqual({ accessToken: 'tok-123', businessId: 'biz-1' });
    // The profile check runs after the session is stored and carries its token.
    const profileCall = fetchMock.mock.calls[1];
    expect(profileCall[0]).toBe('/api/business/me');
    expect(new Headers(profileCall[1].headers).get('Authorization')).toBe('Bearer tok-123');
  });

  // covers the post sign in redirect: a completed owner must not see the wizard.
  it('sends a completed owner straight to /dashboard instead of the wizard', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'tok-123', businessId: 'biz-1' }))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          success: true,
          data: {
            name: 'Maya Traders',
            currency: 'BDT',
            timezone: 'Asia/Dhaka',
            logoUrl: null,
            address: null,
            onboardingComplete: true,
            onboardingDraft: null,
          },
          message: 'Business profile retrieved',
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByRole('textbox', { name: /email/i }), 'a@b.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    // Snapshot before the router's post redirect guard runs, so this proves the
    // sign in handler's own choice rather than what the guard does afterwards.
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard');
    });
    const destinations = replaceMock.mock.calls.map((call) => call[0]);
    expect(destinations[0]).toBe('/dashboard');
  });

  it('lands on the wizard when the profile check cannot be read', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'tok-123', businessId: 'biz-1' }))
      .mockRejectedValueOnce(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByRole('textbox', { name: /email/i }), 'a@b.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/onboarding');
    });
    // The session is kept; only the destination fell back.
    expect(getAuth()).toEqual({ accessToken: 'tok-123', businessId: 'biz-1' });
  });

  it('does not send a completed profile to the dashboard when the flag is not true', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: 'tok-123', businessId: 'biz-1' }))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          success: true,
          data: { onboardingComplete: 'yes' },
          message: 'Business profile retrieved',
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByRole('textbox', { name: /email/i }), 'a@b.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/onboarding');
    });
  });

  it('submits trimmed owner name and business name on registration without deriving from email (AC-9)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(201, { accessToken: 'tok', businessId: 'biz' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), '  Maya Traders  ');
    await user.type(screen.getByLabelText(/your name/i), '  Farhana Rahman  ');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toEqual({
      businessName: 'Maya Traders',
      name: 'Farhana Rahman',
      email: 'owner@shop.com',
      password: 'password123',
    });
  });

  it('validates client-side with RegisterSchema, focuses the first invalid input, and clears errors on edit (AC-9, AC-12)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), '   ');
    await user.type(screen.getByLabelText(/^email$/i), 'bad-email');
    await user.type(screen.getByLabelText(/^password$/i), 'short');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    expect(fetchMock).not.toHaveBeenCalled();

    const ownerInput = screen.getByLabelText(/your name/i);
    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);

    expect(ownerInput).toHaveAttribute('aria-invalid', 'true');
    expect(ownerInput).toHaveAttribute('aria-describedby', 'owner-name-error');
    expect(document.getElementById('owner-name-error')).toHaveTextContent('Name is required');
    expect(ownerInput).toHaveFocus();

    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(passwordInput).toHaveAttribute('aria-invalid', 'true');

    // Editing clears only that field's error
    await user.clear(ownerInput);
    await user.type(ownerInput, 'Farhana');
    expect(ownerInput).not.toHaveAttribute('aria-invalid');
    expect(document.getElementById('owner-name-error')).toBeNull();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
  });

  it('maps server 400 field errors inline and surfaces unmapped or root errors in the top alert (AC-9)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(400, {
        error: 'Invalid input',
        message: 'Name cannot include control characters or line breaks',
        fields: {
          name: 'Name cannot include control characters or line breaks',
          plan: 'Unsupported plan',
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), 'Farhana');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    await waitFor(() => {
      expect(document.getElementById('owner-name-error')).toHaveTextContent(
        'Name cannot include control characters or line breaks',
      );
    });
    expect(screen.getByLabelText(/your name/i)).toHaveFocus();
    expect(document.getElementById('login-error')).toHaveTextContent('Unsupported plan');
  });

  it('keeps root errors from details._errors visible alongside mapped field errors when message duplicates a field error (AC-9)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(400, {
        error: 'Invalid input',
        message: 'Name cannot include control characters or line breaks',
        fields: {
          name: 'Name cannot include control characters or line breaks',
        },
        details: {
          _errors: [
            'Account registration requires a matching domain',
            'Name cannot include control characters or line breaks',
          ],
          name: { _errors: ['Name cannot include control characters or line breaks'] },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), 'Farhana');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    await waitFor(() => {
      expect(document.getElementById('owner-name-error')).toHaveTextContent(
        'Name cannot include control characters or line breaks',
      );
    });
    expect(screen.getByLabelText(/your name/i)).toHaveFocus();
    expect(document.getElementById('login-error')).toHaveTextContent(
      /^Account registration requires a matching domain$/,
    );
  });

  it('keeps distinct root errors visible alongside unmapped field errors without duplicates (AC-9)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(400, {
        error: 'Invalid input',
        message: 'Registration temporarily blocked',
        fields: {
          plan: 'Unsupported plan',
        },
        details: {
          _errors: ['Registration temporarily blocked', 'Contact support to enable signup'],
          plan: { _errors: ['Unsupported plan'] },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), 'Farhana');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    await waitFor(() => {
      expect(document.getElementById('login-error')).toHaveTextContent(
        /^Registration temporarily blocked Contact support to enable signup Unsupported plan$/,
      );
    });
  });

  it('ignores non string and blank details entries and shows each trimmed root error once (AC-9)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(400, {
        error: 'Invalid input',
        message: 'Name is required',
        fields: {
          name: 'Name is required',
        },
        details: {
          _errors: [42, null, ' Contact support ', 'Contact support', ''],
          name: { _errors: ['Name is required'] },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), 'Farhana');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    await waitFor(() => {
      expect(document.getElementById('owner-name-error')).toHaveTextContent('Name is required');
    });
    expect(screen.getByLabelText(/your name/i)).toHaveFocus();
    expect(document.getElementById('login-error')).toHaveTextContent(/^Contact support$/);
  });

  it('falls back to the server message when details is not an object (AC-9)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(400, {
        error: 'Invalid input',
        message: 'Body must be a JSON object',
        fields: {},
        details: 'not an object',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), 'Farhana');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    await waitFor(() => {
      expect(document.getElementById('login-error')).toHaveTextContent(
        'Body must be a JSON object',
      );
    });
  });

  it('shows server 400 root errors and 409, 429, 500 errors in the top alert (AC-9)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: 'Invalid input',
          message: 'Body must be a JSON object',
          fields: {},
        }),
      )
      .mockResolvedValueOnce(jsonResponse(409, { error: 'Email already exists' }))
      .mockResolvedValueOnce(
        jsonResponse(429, { error: 'RATE_LIMITED', message: 'Too many requests.' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(500, { error: 'INTERNAL_ERROR', message: 'The server failed.' }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), 'Farhana');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');

    const submit = screen.getByRole('button', { name: /^create account$/i });
    await user.click(submit);
    expect(await screen.findByText('Body must be a JSON object')).toBeVisible();

    await user.click(submit);
    expect(await screen.findByText('Email already exists')).toBeVisible();

    await user.click(submit);
    expect(await screen.findByText('Too many requests.')).toBeVisible();

    await user.click(submit);
    expect(await screen.findByText('The server failed.')).toBeVisible();
  });

  it('clears errors and password while keeping email, businessName, and name when switching modes (AC-9)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(409, { error: 'Email exists' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    await user.type(screen.getByLabelText(/business name/i), 'Maya Traders');
    await user.type(screen.getByLabelText(/your name/i), 'Farhana Rahman');
    await user.type(screen.getByLabelText(/^email$/i), 'owner@shop.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^create account$/i }));

    expect(await screen.findByText('Email exists')).toBeVisible();

    // Switch to Sign in: clears alert & password, keeps email
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(document.getElementById('login-error')).toBeNull();
    expect(screen.getByLabelText(/^email$/i)).toHaveValue('owner@shop.com');
    expect(screen.getByLabelText(/^password$/i)).toHaveValue('');

    // Trigger inline validation error in Sign in mode
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(document.getElementById('password-error')).toHaveTextContent('Password is required');

    // Switch back to Register: clears inline error & password, keeps businessName, name, email
    await user.click(screen.getByRole('button', { name: /^register$/i }));
    expect(document.getElementById('password-error')).toBeNull();
    expect(screen.getByLabelText(/business name/i)).toHaveValue('Maya Traders');
    expect(screen.getByLabelText(/your name/i)).toHaveValue('Farhana Rahman');
    expect(screen.getByLabelText(/^email$/i)).toHaveValue('owner@shop.com');
    expect(screen.getByLabelText(/^password$/i)).toHaveValue('');
  });

  it('shows an error when authentication fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(401, { error: 'Invalid credentials' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByRole('textbox', { name: /email/i }), 'a@b.com');
    await user.type(screen.getByLabelText(/password/i), 'wrong');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid credentials/i);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('shows an error when the response has no business association', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { accessToken: 'not-a-jwt' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByRole('textbox', { name: /email/i }), 'a@b.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/no business association/i);
  });

  it('falls back to decoding the JWT when businessId is missing from the response', async () => {
    const payload = btoa(JSON.stringify({ memberships: [{ businessId: 'biz-from-jwt' }] }));
    const fakeJwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { accessToken: fakeJwt }))
      .mockResolvedValueOnce(jsonResponse(403, { error: 'Onboarding required' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await user.type(screen.getByRole('textbox', { name: /email/i }), 'a@b.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/onboarding');
    });
    expect(getAuth()).toEqual({ accessToken: fakeJwt, businessId: 'biz-from-jwt' });
  });

  it('redirects already authenticated visitors to /onboarding without rendering the form', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(403, { error: 'Onboarding required' }));
    vi.stubGlobal('fetch', fetchMock);
    setAuth({ accessToken: 'tok', businessId: 'biz' });

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/onboarding');
    });
    expect(screen.queryByRole('textbox', { name: /email/i })).toBeNull();
  });

  it('shows an already authenticated owner the dashboard, not the wizard', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        success: true,
        data: {
          name: 'Maya Traders',
          currency: 'BDT',
          timezone: 'Asia/Dhaka',
          logoUrl: null,
          address: null,
          onboardingComplete: true,
          onboardingDraft: null,
        },
        message: 'Business profile retrieved',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    setAuth({ accessToken: 'tok', businessId: 'biz' });

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard');
    });
    // One navigation only: the guard resolves the destination before it moves.
    expect(replaceMock.mock.calls).toHaveLength(1);
  });

  it('shows Forgot password? and ?reset=success only in sign in mode even before window.location updates (AC-1, AC-9)', async () => {
    const user = userEvent.setup();
    // Simulate a Next.js App Router soft navigation where SearchParamsContext
    // carries ?reset=success during render before history.replaceState runs.
    window.history.replaceState(null, '', '/reset-password');
    currentSearchParams = new URLSearchParams('reset=success');

    try {
      render(
        <ThemeBoundary>
          <LoginPage />
        </ThemeBoundary>,
      );

      expect(screen.getByRole('link', { name: /forgot password\?/i })).toHaveAttribute(
        'href',
        '/forgot-password',
      );
      expect(screen.getByText('Password updated. Sign in with your new password.')).toBeVisible();

      await user.click(screen.getByRole('button', { name: /^register$/i }));

      expect(screen.queryByRole('link', { name: /forgot password\?/i })).not.toBeInTheDocument();
      expect(
        screen.queryByText('Password updated. Sign in with your new password.'),
      ).not.toBeInTheDocument();
    } finally {
      window.history.replaceState(null, '', '/login');
    }
  });

  // Covers AC-9: hides the banner unless reset=success and restores it on mode switch back to Sign in.
  it('hides the reset success banner when reset=success is absent and restores it when returning to Sign in (AC-9)', async () => {
    const user = userEvent.setup();
    currentSearchParams = new URLSearchParams('reset=other');
    const { rerender } = render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    expect(
      screen.queryByText('Password updated. Sign in with your new password.'),
    ).not.toBeInTheDocument();

    currentSearchParams = new URLSearchParams('reset=success');
    rerender(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );
    expect(screen.getByText('Password updated. Sign in with your new password.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    expect(
      screen.queryByText('Password updated. Sign in with your new password.'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(screen.getByText('Password updated. Sign in with your new password.')).toBeVisible();
  });

  // Covers Spec 0015 AC-5: /login?mode=register opens in register mode and toggles cleanly.
  it('opens in register mode when mode=register and keeps sign in mode for other values (AC-5)', async () => {
    const user = userEvent.setup();
    currentSearchParams = new URLSearchParams('mode=register');

    const { unmount } = render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    expect(screen.getByRole('heading', { name: /create your account/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /^create account$/i })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeVisible();

    unmount();

    currentSearchParams = new URLSearchParams('mode=signin');
    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );
    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeVisible();
  });

  // Covers Spec 0015 AC-5: an authenticated visitor reaching /login?mode=register is still redirected.
  it('redirects an already authenticated visitor even when mode=register is set (AC-5)', async () => {
    currentSearchParams = new URLSearchParams('mode=register');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(200, {
          success: true,
          data: {
            name: 'Maya Traders',
            currency: 'BDT',
            timezone: 'Asia/Dhaka',
            logoUrl: null,
            address: null,
            onboardingComplete: true,
            onboardingDraft: null,
          },
          message: 'Business profile retrieved',
        }),
      ),
    );
    setAuth({ accessToken: 'tok', businessId: 'biz' });

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('exposes full-document home links via the brand logo and Back to home in both sign in and register modes', async () => {
    const user = userEvent.setup();

    render(
      <ThemeBoundary>
        <LoginPage />
      </ThemeBoundary>,
    );

    const assertHomeLinks = () => {
      const brandLink = screen.getByRole('link', { name: /f commerce\s+order desk/i });
      expect(brandLink).toBeVisible();
      expect(brandLink).toHaveAttribute('href', '/');
      expect(brandLink).not.toHaveAttribute('data-next-link');

      const backToHome = screen.getByRole('link', { name: /^back to home$/i });
      expect(backToHome).toBeVisible();
      expect(backToHome).toHaveAttribute('href', '/');
      expect(backToHome).not.toHaveAttribute('data-next-link');
    };

    assertHomeLinks();
    expect(screen.getByRole('link', { name: /forgot password\?/i })).toHaveAttribute(
      'data-next-link',
      'true',
    );

    await user.click(screen.getByRole('button', { name: /^register$/i }));
    expect(screen.getByRole('heading', { name: /create your account/i })).toBeVisible();
    assertHomeLinks();
  });
});
