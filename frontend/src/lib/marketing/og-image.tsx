import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { SITE_CONTENT } from '@/content/marketing/site';

let logoDataUriPromise: Promise<string> | null = null;

function getLogoDataUri(): Promise<string> {
  logoDataUriPromise ??= readFile(join(process.cwd(), 'public', 'logo-light.png')).then(
    (buffer) => `data:image/png;base64,${buffer.toString('base64')}`,
  );
  return logoDataUriPromise;
}

interface OgImageOptions {
  eyebrow?: string;
  title: string;
  subtitle: string;
}

/**
 * Shared 1200x630 Open Graph image renderer for marketing routes (AC-20).
 * Reads the static brand logo from `public/` once and uses `next/og`'s built-in
 * font so static builds make zero external network requests.
 */
export async function renderMarketingOgImage({
  eyebrow = 'F Commerce Order Desk',
  title,
  subtitle,
}: OgImageOptions): Promise<ImageResponse> {
  const logoSrc = await getLogoDataUri();

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#f6f8fb',
        padding: '56px 64px',
        color: '#0f172a',
        fontFamily: 'sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logoSrc}
            alt=""
            width={64}
            height={64}
            style={{ borderRadius: '12px', objectFit: 'contain' }}
          />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span
              style={{
                fontSize: '18px',
                fontWeight: 700,
                letterSpacing: '0.16em',
                textTransform: 'uppercase',
                color: '#075985',
              }}
            >
              {SITE_CONTENT.shortBrandTop}
            </span>
            <span style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a' }}>
              {SITE_CONTENT.shortBrandBottom}
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            borderRadius: '999px',
            backgroundColor: '#e0f2fe',
            border: '1px solid #bae6fd',
            padding: '10px 20px',
            fontSize: '18px',
            fontWeight: 600,
            color: '#075985',
          }}
        >
          {eyebrow}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          backgroundColor: '#ffffff',
          border: '1px solid #cbd5e1',
          borderRadius: '20px',
          padding: '44px 48px',
        }}
      >
        <div
          style={{
            fontSize: '54px',
            fontWeight: 700,
            lineHeight: 1.12,
            letterSpacing: '-0.02em',
            color: '#0f172a',
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: '26px',
            lineHeight: 1.4,
            color: '#334155',
          }}
        >
          {subtitle}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '20px',
          color: '#526276',
        }}
      >
        <span>Orders · Customers · Catalog · Payments</span>
        <span style={{ color: '#0369a1', fontWeight: 700 }}>Start free</span>
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
    },
  );
}
