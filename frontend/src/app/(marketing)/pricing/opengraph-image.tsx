import { PRICING_CONTENT } from '@/content/marketing/pricing';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'Pricing · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: PRICING_CONTENT.eyebrow,
    title: PRICING_CONTENT.metaTitle,
    subtitle: PRICING_CONTENT.heading,
  });
}
