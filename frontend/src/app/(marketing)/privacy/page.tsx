import type { Metadata } from 'next';
import { PRIVACY_CONTENT } from '@/content/marketing/privacy';
import { buildMarketingMetadata } from '@/lib/marketing/metadata';
import { LegalDocument } from '@/components/marketing/legal-document';

export const metadata: Metadata = buildMarketingMetadata({
  path: '/privacy',
  title: PRIVACY_CONTENT.metaTitle,
  description: PRIVACY_CONTENT.metaDescription,
});

export default function PrivacyPage() {
  return (
    <LegalDocument
      eyebrow={PRIVACY_CONTENT.eyebrow}
      heading={PRIVACY_CONTENT.heading}
      updatedAt={PRIVACY_CONTENT.updatedAt}
      draftNotice={PRIVACY_CONTENT.draftNotice}
      intro={PRIVACY_CONTENT.intro}
      sections={PRIVACY_CONTENT.sections}
    />
  );
}
