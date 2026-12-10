import type { Metadata } from 'next';
import { TERMS_CONTENT } from '@/content/marketing/terms';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { LegalDocument } from '@/components/marketing/legal-document';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/terms',
  title: TERMS_CONTENT.metaTitle,
  description: TERMS_CONTENT.metaDescription,
});

export default function TermsPage() {
  return (
    <LegalDocument
      eyebrow={TERMS_CONTENT.eyebrow}
      heading={TERMS_CONTENT.heading}
      updatedAt={TERMS_CONTENT.updatedAt}
      draftNotice={TERMS_CONTENT.draftNotice}
      intro={TERMS_CONTENT.intro}
      sections={TERMS_CONTENT.sections}
    />
  );
}
