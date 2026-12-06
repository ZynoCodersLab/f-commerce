import { resolveTimeZone } from '@f-commerce/contracts';
import type {
  PasswordChangedEmailContent,
  PasswordResetEmailContent,
} from '../../application/services/invite-email.port.js';
import { DEFAULT_TIME_ZONE, isValidTimeZone } from '../../domain/timezone.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Render a timestamp in the given IANA timezone, falling back to `Asia/Dhaka`:
 * e.g. `"7 December 2026 at 14:05 (Asia/Dhaka)"` (spec 0014 AC-4, AC-10).
 *
 * Uses `formatToParts` with `hourCycle: 'h23'` so midnight renders as `00:xx`
 * rather than `24:xx` across ICU builds.
 */
export function formatInTimeZone(date: Date, timeZone: string): string {
  const zone = isValidTimeZone(timeZone)
    ? (resolveTimeZone(timeZone) ?? DEFAULT_TIME_ZONE)
    : DEFAULT_TIME_ZONE;

  const parts = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
    timeZone: zone,
  }).formatToParts(date);

  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  const hour = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('day')} ${pick('month')} ${pick('year')} at ${hour}:${pick('minute')} (${zone})`;
}

export function buildPasswordResetSubject(): string {
  return 'Reset your F Commerce password';
}

export function buildPasswordResetText(content: PasswordResetEmailContent): string {
  const expiry = formatInTimeZone(content.expiresAt, content.timeZone);
  const requested = formatInTimeZone(content.requestedAt, content.timeZone);

  return [
    'Someone asked to reset the password for your F Commerce account.',
    '',
    'Choose a new password:',
    content.resetUrl,
    '',
    `This link works once and expires on ${expiry}.`,
    `Requested from ${content.device}, IP ${content.ipAddress}, on ${requested}.`,
    '',
    'If you did not ask for this, ignore this email; your password will not change.',
    '',
    'F Commerce Order desk',
  ].join('\n');
}

export function buildPasswordResetHtml(content: PasswordResetEmailContent): string {
  const safeUrl = escapeHtml(content.resetUrl);
  const expiry = escapeHtml(formatInTimeZone(content.expiresAt, content.timeZone));
  const requested = escapeHtml(formatInTimeZone(content.requestedAt, content.timeZone));
  const device = escapeHtml(content.device);
  const ip = escapeHtml(content.ipAddress);

  // Inline styles only: email clients strip stylesheets. `lang` and `dir` are
  // set on both `<html>` and the body wrapper because several clients drop them
  // from `<html>`.
  return `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset your F Commerce password</title>
  </head>
  <body style="margin:0;padding:24px;background:#f6f8fb;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f172a;">
    <div lang="en" dir="ltr">
      <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#f6f8fb;">
        This link works once and expires in 1 hour.
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;">
        <tr>
          <td style="padding:28px;">
            <p style="margin:0 0 6px;font-size:12px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:#075985;">F Commerce</p>
            <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0f172a;">Reset your password</h1>
            <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#334155;">
              Someone asked to reset the password for your F Commerce account.
            </p>
            <p style="margin:0 0 20px;">
              <a href="${safeUrl}" style="display:inline-block;padding:12px 22px;line-height:20px;border-radius:8px;background:#0369a1;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;">Choose a new password</a>
            </p>
            <p style="margin:0 0 6px;font-size:14px;line-height:1.5;color:#475569;">
              Or copy and open this password reset link:
            </p>
            <p style="margin:0 0 20px;font-size:14px;line-height:1.6;word-break:break-all;color:#0369a1;">
              ${safeUrl}
            </p>
            <p style="margin:0 0 10px;font-size:14px;line-height:1.6;color:#334155;">
              This link works once and expires on ${expiry}.
            </p>
            <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155;">
              Requested from ${device}, IP ${ip}, on ${requested}.
            </p>
            <p style="margin:0 0 16px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:14px;line-height:1.6;color:#334155;">
              If you did not ask for this, ignore this email; your password will not change.
            </p>
            <p style="margin:0;font-size:14px;font-weight:600;line-height:1.6;color:#475569;">
              F Commerce Order desk
            </p>
          </td>
        </tr>
      </table>
    </div>
  </body>
</html>`;
}

export function buildPasswordChangedSubject(): string {
  return 'Your F Commerce password was changed';
}

export function buildPasswordChangedText(content: PasswordChangedEmailContent): string {
  const changed = formatInTimeZone(content.changedAt, content.timeZone);

  return [
    `The password for your F Commerce account was changed on ${changed} from ${content.device}, IP ${content.ipAddress}.`,
    '',
    'Every other signed in device has been signed out.',
    '',
    `If this was not you, reset your password now at ${content.forgotPasswordUrl} and tell the business owner.`,
    '',
    'F Commerce Order desk',
  ].join('\n');
}

export function buildPasswordChangedHtml(content: PasswordChangedEmailContent): string {
  const changed = escapeHtml(formatInTimeZone(content.changedAt, content.timeZone));
  const device = escapeHtml(content.device);
  const ip = escapeHtml(content.ipAddress);
  const safeForgotUrl = escapeHtml(content.forgotPasswordUrl);

  return `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your F Commerce password was changed</title>
  </head>
  <body style="margin:0;padding:24px;background:#f6f8fb;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f172a;">
    <div lang="en" dir="ltr">
      <div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#f6f8fb;">
        Every other signed in device has been signed out.
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;">
        <tr>
          <td style="padding:28px;">
            <p style="margin:0 0 6px;font-size:12px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:#075985;">F Commerce</p>
            <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0f172a;">Your password was changed</h1>
            <p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#334155;">
              The password for your F Commerce account was changed on ${changed} from ${device}, IP ${ip}.
            </p>
            <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#334155;">
              Every other signed in device has been signed out.
            </p>
            <p style="margin:0 0 20px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:14px;line-height:1.6;color:#334155;">
              If this was not you, <a href="${safeForgotUrl}" style="color:#0369a1;font-weight:600;">reset your password now</a> at ${safeForgotUrl} and tell the business owner.
            </p>
            <p style="margin:0;font-size:14px;font-weight:600;line-height:1.6;color:#475569;">
              F Commerce Order desk
            </p>
          </td>
        </tr>
      </table>
    </div>
  </body>
</html>`;
}
