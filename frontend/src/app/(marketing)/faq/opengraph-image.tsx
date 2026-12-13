import { FAQ_CONTENT } from '@/content/marketing/faq';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'FAQ · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: FAQ_CONTENT.eyebrow,
    title: FAQ_CONTENT.metaTitle,
    subtitle: FAQ_CONTENT.heading,
  });
}
