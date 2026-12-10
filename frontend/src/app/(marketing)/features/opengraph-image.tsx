import { FEATURES_CONTENT } from '@/content/marketing/features';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'Features · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: FEATURES_CONTENT.eyebrow,
    title: FEATURES_CONTENT.metaTitle,
    subtitle: FEATURES_CONTENT.heading,
  });
}
