import type { PasswordResetEmailContent } from '../../application/services/invite-email.port.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPasswordResetSubject(): string {
  return 'Reset your F Commerce password';
}

export function buildPasswordResetText(content: PasswordResetEmailContent): string {
  return [
    'Someone asked to reset the password for your F Commerce account.',
    '',
    'Choose a new password:',
    content.resetUrl,
    '',
    `This link works once and expires on ${content.expiresAt.toISOString()}.`,
    'If you did not ask for this, ignore this email; your password will not change.',
    '',
    'F Commerce Order desk',
  ].join('\n');
}

export function buildPasswordResetHtml(content: PasswordResetEmailContent): string {
  const safeUrl = escapeHtml(content.resetUrl);
  const expiry = escapeHtml(content.expiresAt.toISOString());

  return `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <title>Reset your F Commerce password</title>
  </head>
  <body style="margin:0;padding:24px;background:#f4f5f7;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:#1b1f24;">
    <div lang="en" dir="ltr">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d9dee5;border-radius:12px;">
        <tr>
          <td style="padding:28px;">
            <p style="margin:0 0 4px;font-size:12px;letter-spacing:0.16em;text-transform:uppercase;color:#075985;">F Commerce</p>
            <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0f172a;">Reset your password</h1>
            <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#334155;">
              Someone asked to reset the password for your F Commerce account.
            </p>
            <p style="margin:0 0 24px;">
              <a href="${safeUrl}" style="display:inline-block;padding:12px 20px;min-height:20px;border-radius:8px;background:#0369a1;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;">Choose a new password</a>
            </p>
            <p style="margin:0 0 20px;font-size:14px;line-height:1.6;word-break:break-all;color:#334155;">
              <a href="${safeUrl}" style="color:#0369a1;">${safeUrl}</a>
            </p>
            <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">
              This link works once and expires on ${expiry}.
            </p>
            <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
              If you did not ask for this, ignore this email; your password will not change.
            </p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:#526276;">
              F Commerce Order desk
            </p>
          </td>
        </tr>
      </table>
    </div>
  </body>
</html>`;
}
