import { CONTACT_CONTENT } from '@/content/marketing/contact';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'Contact · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: CONTACT_CONTENT.eyebrow,
    title: CONTACT_CONTENT.metaTitle,
    subtitle: CONTACT_CONTENT.heading,
  });
}
