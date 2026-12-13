import type { MetadataRoute } from 'next';
import { getSiteOrigin } from '@/lib/site-env';

/**
 * Allows public marketing routes, disallows `/api/` and every seller console /
 * auth route, and advertises the absolute sitemap URL (AC-20).
 */
export default function robots(): MetadataRoute.Robots {
  const origin = getSiteOrigin();

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/dashboard',
        '/orders',
        '/customers',
        '/products',
        '/payments',
        '/settings',
        '/onboarding',
        '/login',
        '/invite',
        '/forgot-password',
        '/reset-password',
      ],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
