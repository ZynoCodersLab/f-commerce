import Image from 'next/image';
import { SITE_CONTENT } from '@/content/marketing/site';

interface BrandMarkProps {
  size?: number;
  compact?: boolean;
}

/**
 * Server-rendered F Commerce Order Desk logo and wordmark. Light and dark PNG
 * variants swap via `.app-logo-light` / `.app-logo-dark` CSS rules in
 * `globals.css`, avoiding any React hydration mismatch.
 */
export function BrandMark({ size = 36, compact = false }: BrandMarkProps) {
  const imageClassName = compact
    ? 'size-9 rounded-md object-contain'
    : 'size-10 rounded-md object-contain';

  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="inline-flex shrink-0">
        <Image
          alt=""
          className={`app-logo-light ${imageClassName}`}
          height={size}
          src="/logo-light.png"
          unoptimized
          width={size}
        />
        <Image
          alt=""
          className={`app-logo-dark ${imageClassName}`}
          height={size}
          src="/logo-dark.png"
          unoptimized
          width={size}
        />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-sky-strong">
          {SITE_CONTENT.shortBrandTop}
        </span>
        <span className="text-sm font-semibold text-ink">{SITE_CONTENT.shortBrandBottom}</span>
      </span>
    </span>
  );
}
