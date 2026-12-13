import type { ReactNode } from 'react';

type SectionTone = 'canvas' | 'surface' | 'muted';

interface SectionProps {
  id?: string;
  tone?: SectionTone;
  deferRender?: boolean;
  className?: string;
  containerClassName?: string;
  children: ReactNode;
}

const toneClasses: Record<SectionTone, string> = {
  canvas: 'bg-canvas',
  surface: 'border-y border-border bg-surface',
  muted: 'border-y border-border bg-surface-muted',
};

/**
 * Consistent horizontal container and vertical rhythm across marketing pages.
 */
export function Section({
  id,
  tone = 'canvas',
  deferRender = false,
  className = '',
  containerClassName = '',
  children,
}: SectionProps) {
  return (
    <section
      id={id}
      className={`scroll-mt-24 py-14 sm:py-20 ${toneClasses[tone]} ${deferRender ? 'marketing-deferred-section' : ''} ${className}`}
    >
      <div className={`mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 ${containerClassName}`}>
        {children}
      </div>
    </section>
  );
}
