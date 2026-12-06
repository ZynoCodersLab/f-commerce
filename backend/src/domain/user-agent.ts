/**
 * Extracts a short, readable device label such as "Chrome on Android" from a
 * raw `User-Agent` header (spec 0014 AC-4, AC-10).
 *
 * Browser and OS order is intentional: Chromium forks (Edge, Opera, Samsung
 * Internet) advertise `Chrome/` and `Safari/`, and iOS strings include
 * `Mac OS X`, so more specific tokens are tested first.
 */

const BROWSER_MATCHERS: readonly { name: string; tokens: readonly string[] }[] = [
  { name: 'Edge', tokens: ['Edg/'] },
  { name: 'Opera', tokens: ['OPR/'] },
  { name: 'Samsung Internet', tokens: ['SamsungBrowser/'] },
  { name: 'Firefox', tokens: ['Firefox/', 'FxiOS/'] },
  { name: 'Chrome', tokens: ['Chrome/', 'CriOS/'] },
  { name: 'Safari', tokens: ['Safari/'] },
];

const OS_MATCHERS: readonly { name: string; tokens: readonly string[] }[] = [
  { name: 'iOS', tokens: ['iPhone', 'iPad'] },
  { name: 'Android', tokens: ['Android'] },
  { name: 'ChromeOS', tokens: ['CrOS'] },
  { name: 'Windows', tokens: ['Windows'] },
  { name: 'macOS', tokens: ['Mac OS X'] },
  { name: 'Linux', tokens: ['Linux'] },
];

function matchFirst(
  value: string,
  matchers: readonly { name: string; tokens: readonly string[] }[],
): string | null {
  for (const matcher of matchers) {
    if (matcher.tokens.some((token) => value.includes(token))) {
      return matcher.name;
    }
  }
  return null;
}

export function describeDevice(userAgent: string | null | undefined): string {
  if (!userAgent) return 'an unknown device';
  const trimmed = userAgent.trim();
  if (!trimmed) return 'an unknown device';

  const browser = matchFirst(trimmed, BROWSER_MATCHERS);
  const os = matchFirst(trimmed, OS_MATCHERS);

  if (browser && os) return `${browser} on ${os}`;
  if (browser) return browser;
  if (os) return os;
  return 'an unknown device';
}
