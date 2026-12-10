export interface FaqItem {
  readonly id: string;
  readonly topicId: string;
  readonly question: string;
  readonly answer: string;
}

export interface FaqTopic {
  readonly id: string;
  readonly title: string;
}

export const FAQ_TOPICS: readonly FaqTopic[] = [
  { id: 'pricing-free', title: 'Pricing and the free plan' },
  { id: 'data-safety', title: 'Data safety' },
  { id: 'team-access', title: 'Team access' },
  { id: 'currencies', title: 'Currencies and timezones' },
  { id: 'mobile-channels', title: 'Mobile use and channels' },
  { id: 'export-support', title: 'Exporting, leaving, and support' },
] as const;

/**
 * Single array feeding the visible FAQ `<details>` list, Home's FAQ teaser,
 * and `/faq`'s `FAQPage` JSON-LD (AC-11). Keep answers plain text so visible
 * copy and structured data stay identical.
 */
export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: 'free-plan-included',
    topicId: 'pricing-free',
    question: 'Is the Free plan really free, and do I need a credit card?',
    answer:
      'Yes. You can create a workspace and use orders, customers, products with variants, the payments ledger, the daily dashboard, and team invites on the Free plan without entering a credit card.',
  },
  {
    id: 'when-paid-plans',
    topicId: 'pricing-free',
    question: 'When will Growth and Pro plans launch, and will my data stay safe?',
    answer:
      'Paid plans are marked Coming soon while we build inventory, courier tracking, invoices, and reports. Everyone starts on Free, and we will share advance notice before any billing tiers open. Your existing workspace and records stay intact.',
  },
  {
    id: 'data-isolation',
    topicId: 'data-safety',
    question: 'How is my shop and customer data kept private?',
    answer:
      'Every business workspace is strictly isolated in the database by business ID, passwords are hashed with bcrypt, and sessions use short-lived access tokens with HTTP-only refresh cookies. We do not run third-party advertising trackers or sell seller data.',
  },
  {
    id: 'team-roles',
    topicId: 'team-access',
    question: 'Can my staff log orders without seeing settings or issuing refunds?',
    answer:
      'Yes. You can invite teammates by email with either the Owner or Staff role. Staff members can manage daily orders, customers, and products, while Owners control business settings, team access, refunds, and voided payment entries.',
  },
  {
    id: 'remove-staff',
    topicId: 'team-access',
    question: 'What happens when a staff member leaves my team?',
    answer:
      'An Owner can remove a team member from Settings at any time. Membership status is checked on every request, so removed accounts lose access to your business immediately.',
  },
  {
    id: 'supported-currencies',
    topicId: 'currencies',
    question: 'Which currencies and payment methods are supported?',
    answer:
      'You can configure your workspace currency during onboarding or in business settings, including USD, BDT, GBP, EUR, INR, and other major currencies. Payment method options adapt automatically so shops in Bangladesh see bKash, Nagad, and Rocket alongside cash, bank transfer, and card.',
  },
  {
    id: 'business-timezone',
    topicId: 'currencies',
    question: 'How do daily totals work if my moderators are in another timezone?',
    answer:
      'Every workspace stores one IANA business timezone. Daily revenue windows, greetings, and overdue delivery badges all calculate against your business timezone so everyone on the team sees the exact same business day.',
  },
  {
    id: 'mobile-friendly',
    topicId: 'mobile-channels',
    question: 'Can I use F Commerce Order Desk from my phone?',
    answer:
      'Yes. Every screen in the seller console and marketing site is built mobile-first with a bottom navigation bar on phones, comfortable touch targets, and card layouts for orders, customers, and payments.',
  },
  {
    id: 'social-channels',
    topicId: 'mobile-channels',
    question: 'Does it connect directly to my Facebook Page or WhatsApp Business API?',
    answer:
      'Today F Commerce Order Desk works alongside Facebook, WhatsApp, and Instagram without requiring risky social account permissions or complex Meta app reviews. You copy details from chats into a fast structured desk so every channel lives in one place.',
  },
  {
    id: 'export-and-support',
    topicId: 'export-support',
    question: 'What if I want to export my data, leave, or get help?',
    answer:
      'You always own the customer and order records you enter. Printable invoices and CSV export reports are on our roadmap, and until self-serve export ships you can contact our support team anytime by email or WhatsApp for data assistance or account questions.',
  },
] as const;

export const FAQ_CONTENT = {
  metaTitle: 'FAQ',
  metaDescription:
    'Answers to common questions about F Commerce Order Desk pricing, data safety, team access, currencies, mobile use, channels, and support.',
  eyebrow: 'Frequently asked questions',
  heading: 'Straight answers before you start.',
  intro:
    'Everything sellers ask about the Free plan, team permissions, currencies, and how the desk works alongside Facebook, WhatsApp, and Instagram.',
  stillHaveQuestionsHeading: 'Still have a question?',
  stillHaveQuestionsCopy:
    'Send us a note on the contact page or message us directly on WhatsApp and we will reply within 1 to 2 business days.',
  contactCtaLabel: 'Contact our team',
  ctaBand: {
    eyebrow: 'See it yourself',
    heading: 'Try the order desk on the Free plan today.',
    description:
      'Register in under two minutes and see how cleanly your daily chat orders fit together.',
    primaryLabel: 'Start free',
  },
} as const;
