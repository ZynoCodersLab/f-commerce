import type { MetadataRoute } from 'next';
import { MARKETING_ROUTES } from '@/lib/marketing-routes';
import { getSiteOrigin } from '@/lib/site-env';

/** Lists exactly the nine public marketing pages with absolute URLs (AC-20). */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getSiteOrigin();

  return MARKETING_ROUTES.map((route) => ({
    url: new URL(route.href, `${origin}/`).toString(),
    changeFrequency: route.href === '/' ? 'weekly' : 'monthly',
    priority: route.href === '/' ? 1 : 0.8,
  }));
}
