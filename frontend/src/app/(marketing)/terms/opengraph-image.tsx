import { TERMS_CONTENT } from '@/content/marketing/terms';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'Terms of Service · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: TERMS_CONTENT.eyebrow,
    title: TERMS_CONTENT.metaTitle,
    subtitle: TERMS_CONTENT.metaDescription,
  });
}
