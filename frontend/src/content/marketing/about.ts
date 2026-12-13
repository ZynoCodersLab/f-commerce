export interface AboutValue {
  readonly title: string;
  readonly description: string;
}

export interface TeamRolePlaceholder {
  readonly role: string;
  readonly focus: string;
}

export const ABOUT_CONTENT = {
  metaTitle: 'About',
  metaDescription:
    'Why we built F Commerce Order Desk for social sellers worldwide, the principles behind our product, and how to reach the team.',
  eyebrow: 'About us',
  heading: 'Built for the sellers running real businesses inside chat threads.',
  intro:
    // TODO(launch): replace placeholder mission intro with your founder story before launch
    'Millions of independent shops take orders every day through Facebook comments, WhatsApp chats, and Instagram DMs. Most software forces them to choose between chaotic spreadsheets and heavy enterprise ERPs. We built F Commerce Order Desk to sit calmly in the middle.',
  missionHeading: 'Our mission',
  missionParagraphs: [
    // TODO(launch): replace placeholder mission story paragraphs before launch
    'Social commerce moves fast. A buyer asks for a size, sends a partial mobile-wallet transfer, updates their address in a second message, and expects tracking the next morning. Spreadsheets break the moment a second moderator joins the inbox.',
    'F Commerce Order Desk gives small teams one dependable source of truth for orders, repeat customers, product variants, and payment balances—fast enough to use while answering live messages, and structured enough to trust at the end of the month.',
  ] as readonly string[],
  valuesHeading: 'What guides how we build',
  values: [
    {
      title: 'Calm operational clarity',
      description:
        'Software you open fifty times a day should feel steady and legible, never cluttered with popups, ads, or noisy dashboards.',
    },
    {
      title: 'Honest accounting from day one',
      description:
        'Order totals snapshot catalog prices and payments live in an append-only ledger, so past records stay trustworthy as your shop grows.',
    },
    {
      title: 'Built for global social sellers',
      description:
        'Whether you collect USD by card or BDT by mobile wallet, your desk runs in your own currency and your own business timezone.',
    },
  ] as readonly AboutValue[],
  team: {
    eyebrow: 'The team',
    heading: 'Small, focused, and close to sellers',
    // TODO(launch): replace placeholder team copy before launch
    description:
      'We are an independent product and engineering team focused on practical tools for chat-first commerce. We talk directly with shop owners, ship in small reliable slices, and answer support messages ourselves.',
    roles: [
      {
        role: 'Product & Engineering',
        focus:
          'Designing fast daily workflows, reliable data integrity, and accessible web interfaces.',
      },
      {
        role: 'Seller Support & Onboarding',
        focus:
          'Helping social shops move cleanly from spreadsheets and chat notes onto one shared desk.',
      },
    ] as readonly TeamRolePlaceholder[],
  },
  contactPrompt: {
    heading: 'Want to talk with us?',
    description:
      'Whether you have feedback on the roadmap, a question about moving your shop over, or a partnership idea, we would love to hear from you.',
    ctaLabel: 'Get in touch',
  },
  ctaBand: {
    eyebrow: 'Start organizing today',
    heading: 'Give your team one calm place for every order.',
    description:
      'Create a free workspace and test the order, customer, catalog, and payment workflows with your own shop setup.',
    primaryLabel: 'Start free',
  },
} as const;
