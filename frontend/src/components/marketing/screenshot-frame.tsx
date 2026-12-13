import Image from 'next/image';

export interface ScreenshotAsset {
  readonly lightSrc?: string;
  readonly darkSrc?: string;
  readonly alt: string;
  readonly caption?: string;
  readonly placeholderLabel: string;
  readonly placeholderSummary?: string;
}

interface ScreenshotFrameProps {
  asset: ScreenshotAsset;
  priority?: boolean;
  loading?: 'lazy' | 'eager';
  sizes?: string;
}

/**
 * 16:10 product screenshot container (AC-23). Swaps light and dark variants
 * through `.app-logo-light` / `.app-logo-dark` CSS rules without React theme
 * hydration mismatches, and shows a styled 16:10 studio placeholder until
 * screenshots are captured.
 */
export function ScreenshotFrame({
  asset,
  priority = false,
  loading = 'lazy',
  sizes = '(max-width: 768px) 100vw, 640px',
}: ScreenshotFrameProps) {
  const hasRealImages = Boolean(asset.lightSrc && asset.darkSrc);
  const imageLoading = priority ? undefined : loading;

  return (
    <figure className="m-0">
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <div
          aria-hidden="true"
          className="flex items-center justify-between border-b border-border bg-surface-muted px-4 py-2.5"
        >
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-border bg-surface" />
            <span className="size-2.5 rounded-full border border-border bg-surface" />
            <span className="size-2.5 rounded-full border border-border bg-surface" />
          </span>
          <span className="font-mono text-[0.6875rem] font-medium text-muted">
            {asset.placeholderLabel}
          </span>
          <span className="w-10" />
        </div>

        <div className="relative aspect-16/10 w-full bg-canvas">
          {hasRealImages && asset.lightSrc && asset.darkSrc ? (
            <>
              <Image
                alt={asset.alt}
                className="app-logo-light h-full w-full object-cover object-top"
                fill
                loading={imageLoading}
                priority={priority}
                sizes={sizes}
                src={asset.lightSrc}
              />
              <Image
                alt={asset.alt}
                className="app-logo-dark h-full w-full object-cover object-top"
                fill
                loading={loading}
                sizes={sizes}
                src={asset.darkSrc}
              />
            </>
          ) : (
            <div
              role="img"
              aria-label={asset.alt}
              className="flex h-full w-full flex-col justify-between p-5 sm:p-8"
            >
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-border bg-surface p-3 sm:p-4">
                  <div className="h-2 w-12 rounded bg-surface-muted" />
                  <div className="mt-2.5 h-5 w-20 rounded bg-sky-soft" />
                </div>
                <div className="rounded-lg border border-border bg-surface p-3 sm:p-4">
                  <div className="h-2 w-16 rounded bg-surface-muted" />
                  <div className="mt-2.5 h-5 w-16 rounded bg-surface-muted" />
                </div>
                <div className="rounded-lg border border-border bg-surface p-3 sm:p-4">
                  <div className="h-2 w-14 rounded bg-surface-muted" />
                  <div className="mt-2.5 h-5 w-24 rounded bg-success-soft" />
                </div>
              </div>

              <div className="my-auto rounded-lg border border-border bg-surface p-4 text-center sm:p-6">
                <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-sky-strong">
                  {asset.placeholderLabel}
                </p>
                {asset.placeholderSummary && (
                  <p className="mx-auto mt-2 max-w-md text-sm text-body">
                    {asset.placeholderSummary}
                  </p>
                )}
              </div>

              <div className="grid gap-2">
                <div className="h-3 w-full rounded bg-surface-muted" />
                <div className="h-3 w-5/6 rounded bg-surface-muted" />
                <div className="h-3 w-2/3 rounded bg-surface-muted" />
              </div>
            </div>
          )}
        </div>
      </div>

      {asset.caption && (
        <figcaption className="mt-3 text-sm text-muted">{asset.caption}</figcaption>
      )}
    </figure>
  );
}
