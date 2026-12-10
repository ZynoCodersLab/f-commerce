import { HOME_CONTENT } from '@/content/marketing/home';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: HOME_CONTENT.hero.eyebrow,
    title: HOME_CONTENT.hero.headline,
    subtitle: HOME_CONTENT.metaDescription,
  });
}
