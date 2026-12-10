import { CONTACT_TOPIC_LABELS } from '@f-commerce/contracts';
import type { ContactEmailContent } from '../../application/services/invite-email.port.js';

export const CONTACT_SUBJECT_NAME_MAX_LENGTH = 80;

/** Strip CR and LF from email header values to prevent header injection (AC-16). */
export function sanitiseEmailHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildContactSubject(content: ContactEmailContent): string {
  const topicLabel = sanitiseEmailHeaderValue(CONTACT_TOPIC_LABELS[content.topic]);
  const safeName = sanitiseEmailHeaderValue(content.name).slice(0, CONTACT_SUBJECT_NAME_MAX_LENGTH);
  return `[Contact · ${topicLabel}] ${safeName}`;
}

export function buildContactText(content: ContactEmailContent): string {
  const topicLabel = CONTACT_TOPIC_LABELS[content.topic];
  const phone = content.phone && content.phone.trim().length > 0 ? content.phone : 'not given';

  return [
    'New message from F Commerce Order Desk contact form',
    '',
    `Name: ${content.name}`,
    `Email: ${content.email}`,
    `Phone / WhatsApp: ${phone}`,
    `Topic: ${topicLabel}`,
    `Received (UTC): ${content.receivedAt}`,
    '',
    'Message:',
    content.message,
  ].join('\n');
}

export function buildContactHtml(content: ContactEmailContent): string {
  const topicLabel = escapeHtml(CONTACT_TOPIC_LABELS[content.topic]);
  const name = escapeHtml(content.name);
  const email = escapeHtml(content.email);
  const phone = escapeHtml(
    content.phone && content.phone.trim().length > 0 ? content.phone : 'not given',
  );
  const receivedAt = escapeHtml(content.receivedAt);
  const messageHtml = escapeHtml(content.message).replace(/\r?\n/g, '<br>');

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f4f5f7;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:#1b1f24;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #d9dee5;border-radius:12px;">
      <tr>
        <td style="padding:28px;">
          <p style="margin:0 0 4px;font-size:12px;letter-spacing:0.16em;text-transform:uppercase;color:#0369a1;">F Commerce Order Desk</p>
          <h1 style="margin:0 0 18px;font-size:20px;line-height:1.3;">New contact message · ${topicLabel}</h1>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-collapse:collapse;font-size:14px;line-height:1.6;">
            <tr>
              <td style="padding:6px 12px 6px 0;font-weight:600;color:#475569;vertical-align:top;width:130px;">Name</td>
              <td style="padding:6px 0;color:#0f172a;">${name}</td>
            </tr>
            <tr>
              <td style="padding:6px 12px 6px 0;font-weight:600;color:#475569;vertical-align:top;">Email</td>
              <td style="padding:6px 0;color:#0f172a;">${email}</td>
            </tr>
            <tr>
              <td style="padding:6px 12px 6px 0;font-weight:600;color:#475569;vertical-align:top;">Phone / WhatsApp</td>
              <td style="padding:6px 0;color:#0f172a;">${phone}</td>
            </tr>
            <tr>
              <td style="padding:6px 12px 6px 0;font-weight:600;color:#475569;vertical-align:top;">Topic</td>
              <td style="padding:6px 0;color:#0f172a;">${topicLabel}</td>
            </tr>
            <tr>
              <td style="padding:6px 12px 6px 0;font-weight:600;color:#475569;vertical-align:top;">Received (UTC)</td>
              <td style="padding:6px 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;color:#334155;">${receivedAt}</td>
            </tr>
          </table>
          <div style="border-top:1px solid #e2e8f0;padding-top:16px;">
            <p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#475569;">Message</p>
            <p style="margin:0;font-size:15px;line-height:1.65;color:#0f172a;">${messageHtml}</p>
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
