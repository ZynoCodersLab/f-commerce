export interface LegalSection {
  readonly id: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly bullets?: readonly string[];
}

export const PRIVACY_CONTENT = {
  metaTitle: 'Privacy Policy',
  metaDescription:
    'How F Commerce Order Desk collects, uses, and protects account, business, and contact data, including our processors and browser storage.',
  eyebrow: 'Legal',
  heading: 'Privacy Policy',
  // TODO(launch): have a lawyer review this draft and confirm updatedAt before launch
  updatedAt: '2026-12-11',
  draftNotice: 'Draft, review with a lawyer before launch',
  intro:
    'This Privacy Policy explains what information F Commerce Order Desk collects when you browse our public pages, contact us, or run a seller workspace, which processors help us operate the service, and what rights you have over your data.',
  sections: [
    {
      id: 'data-collected',
      heading: '1. Information we collect',
      paragraphs: [
        'We collect only the information needed to provide the order management service and answer support enquiries:',
      ],
      bullets: [
        'Account information: your name, email address, and securely hashed password when you register or accept a team invitation.',
        'Business information: your business name, currency, timezone, address, business logo, and team role assignments.',
        'Seller-entered records: customer names, phone numbers, delivery addresses, notes, orders, product catalogs, and payment ledger entries that you and your invited team enter into your workspace.',
        'Product and business images: images you upload are stored and served through Cloudflare R2.',
        'Contact form enquiries: when you submit the public contact form on /contact, your name, email address, optional phone or WhatsApp number, topic, and message are delivered by email to our support inbox. We do not store contact form submissions in our application database.',
      ],
    },
    {
      id: 'processors',
      heading: '2. Service providers and processors',
      paragraphs: [
        'We rely on a small set of infrastructure processors to deliver the service. Each processor handles only the data required for its role:',
      ],
      bullets: [
        'Cloudflare R2: stores and serves uploaded business logos and product images.',
        'Resend: delivers transactional emails including team invitations, password reset links, password change notices, and contact form messages to our support inbox.',
        'Cloudflare Turnstile: operates on the /contact page only to protect the contact form from automated spam and bots.',
      ],
    },
    {
      id: 'browser-storage',
      heading: '3. Cookies and browser storage',
      paragraphs: [
        'We keep browser storage strictly minimal and necessary for the product to work:',
      ],
      bullets: [
        'Session access token and active business ID: stored in localStorage while you are signed in to the seller console.',
        'Theme preference: stored in localStorage so your light or dark theme choice persists across visits.',
        'Refresh cookie: a strictly necessary, HTTP-only, SameSite=Strict cookie used only to keep authenticated seller sessions working securely.',
      ],
    },
    {
      id: 'no-trackers',
      heading: '4. No analytics or advertising trackers',
      paragraphs: [
        'Version one of F Commerce Order Desk uses no third-party web analytics, no advertising pixels, and no cross-site tracking cookies. Public marketing pages do not load third-party tracking scripts.',
      ],
    },
    {
      id: 'retention',
      heading: '5. Data retention',
      paragraphs: [
        'We retain your account and workspace records for as long as your account remains active so your team has continuous order and payment history. Contact form payloads are held transiently in our background email queue only until delivered (or up to 7 days if delivery fails permanently for troubleshooting) and then live only in our support email inbox.',
      ],
    },
    {
      id: 'rights',
      heading: '6. Your privacy rights',
      paragraphs: [
        'Depending on where you live, including under the GDPR and similar data protection laws, you may request access to, correction of, export of, or deletion of your personal data, or object to certain processing. Our lawful basis for processing contact form details is responding to your own enquiry; for workspace data it is performing the service you requested.',
        'Sellers using F Commerce Order Desk act as the data controller for the customer and order records they enter into their workspace and are responsible for honouring their own buyers’ privacy requests.',
      ],
    },
    {
      id: 'contact',
      heading: '7. How to reach us',
      paragraphs: [
        // TODO(launch): add legal entity name and registered postal address after legal review
        'If you have questions about this Privacy Policy or want to exercise a privacy right, email us or use our Contact page.',
      ],
    },
  ] as readonly LegalSection[],
} as const;
