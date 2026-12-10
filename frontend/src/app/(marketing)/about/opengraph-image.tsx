import { ABOUT_CONTENT } from '@/content/marketing/about';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'About · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: ABOUT_CONTENT.eyebrow,
    title: ABOUT_CONTENT.metaTitle,
    subtitle: ABOUT_CONTENT.heading,
  });
}
