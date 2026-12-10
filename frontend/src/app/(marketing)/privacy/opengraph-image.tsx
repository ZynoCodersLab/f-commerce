import { PRIVACY_CONTENT } from '@/content/marketing/privacy';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'Privacy Policy · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: PRIVACY_CONTENT.eyebrow,
    title: PRIVACY_CONTENT.metaTitle,
    subtitle: PRIVACY_CONTENT.metaDescription,
  });
}
