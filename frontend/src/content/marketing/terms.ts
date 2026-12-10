import type { LegalSection } from './privacy';

export const TERMS_CONTENT = {
  metaTitle: 'Terms of Service',
  metaDescription:
    'Starter Terms of Service for F Commerce Order Desk covering accounts, acceptable use, seller data responsibilities, plans, liability, and termination.',
  eyebrow: 'Legal',
  heading: 'Terms of Service',
  // TODO(launch): have a lawyer review this draft and confirm updatedAt before launch
  updatedAt: '2026-12-11',
  draftNotice: 'Draft, review with a lawyer before launch',
  intro:
    'These Terms of Service govern your access to and use of the F Commerce Order Desk website and seller workspace. By creating an account or using the service, you agree to these terms.',
  sections: [
    {
      id: 'service',
      heading: '1. The service',
      paragraphs: [
        'F Commerce Order Desk provides a web-based order, customer, product catalog, and payment ledger workspace designed for social commerce sellers and their teams. We may improve, modify, or discontinue individual features as the product evolves.',
      ],
    },
    {
      id: 'accounts',
      heading: '2. Accounts and team access',
      paragraphs: [
        'You must provide accurate registration details and keep your password confidential. Workspace Owners are responsible for managing who holds Owner and Staff access in their business and for promptly removing teammates who should no longer have access.',
      ],
    },
    {
      id: 'acceptable-use',
      heading: '3. Acceptable use',
      paragraphs: ['You agree not to misuse F Commerce Order Desk. In particular, you may not:'],
      bullets: [
        'Use the service for unlawful goods, fraud, harassment, or spam.',
        'Attempt to bypass authentication, rate limits, tenant isolation, or bot protections.',
        'Upload malware, unlawful content, or media you do not have the right to use.',
        'Interfere with the availability or integrity of the service for other sellers.',
      ],
    },
    {
      id: 'seller-data',
      heading: '4. Your responsibility for your customers’ data',
      paragraphs: [
        'You retain ownership of the business, catalog, customer, order, and payment records you enter into F Commerce Order Desk. You are responsible for ensuring that you have the necessary permission and lawful basis to store and process your customers’ personal information (such as names, phone numbers, and delivery addresses) in the service and to comply with applicable consumer and privacy laws.',
      ],
    },
    {
      id: 'plans',
      heading: '5. Free plan and future paid plans',
      paragraphs: [
        'F Commerce Order Desk is currently offered on the Free plan with no subscription fee. Paid plans (Growth and Pro) are planned for the future and are marked Coming soon. We will never charge you automatically without your explicit choice to subscribe, and we will give reasonable advance notice before introducing plan limits or paid upgrades.',
      ],
    },
    {
      id: 'liability',
      heading: '6. Disclaimers and limitation of liability',
      paragraphs: [
        'The service is provided on an "as is" and "as available" basis without warranties of any kind, whether express or implied, to the fullest extent permitted by law.',
        'To the maximum extent permitted by applicable law, F Commerce Order Desk and its operators are not liable for indirect, incidental, special, consequential, or punitive damages, or for lost profits, lost sales, or lost data arising from your use of or inability to use the service.',
      ],
    },
    {
      id: 'termination',
      heading: '7. Suspension and termination',
      paragraphs: [
        'You may stop using F Commerce Order Desk at any time. We may suspend or terminate access if an account violates these terms, poses a security risk, or is used for abuse. Where practical and lawful, we will notify the workspace Owner before closing an account.',
      ],
    },
    {
      id: 'governing-law',
      heading: '8. Governing law and contact',
      paragraphs: [
        // TODO(launch): replace placeholder governing law jurisdiction and entity details after legal review
        'These terms are governed by the applicable laws of the jurisdiction specified by the operator prior to commercial launch, without regard to conflict-of-law rules.',
        'Questions about these Terms of Service can be sent through our Contact page or by email to our support address.',
      ],
    },
  ] as readonly LegalSection[],
} as const;
