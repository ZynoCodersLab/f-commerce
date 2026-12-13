import { STORIES_CONTENT } from '@/content/marketing/stories';
import { renderMarketingOgImage } from '@/lib/marketing/og-image';

export const alt = 'Customer Stories · F Commerce Order Desk';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  return renderMarketingOgImage({
    eyebrow: STORIES_CONTENT.eyebrow,
    title: STORIES_CONTENT.metaTitle,
    subtitle: STORIES_CONTENT.heading,
  });
}
