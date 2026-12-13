import type { ScreenshotAsset } from '@/components/marketing/screenshot-frame';

export interface HomeHeroContent {
  readonly eyebrow: string;
  readonly headline: string;
  readonly subline: string;
  readonly primaryCtaLabel: string;
  readonly secondaryCtaLabel: string;
  readonly secondaryCtaHref: string;
  readonly trustNotes: readonly string[];
  readonly screenshot: ScreenshotAsset;
}

export interface ChannelItem {
  readonly id: 'facebook' | 'whatsapp' | 'instagram';
  readonly name: string;
  readonly note: string;
}

export interface PainSolutionItem {
  readonly problem: string;
  readonly solution: string;
}

export interface HomeFeatureHighlight {
  readonly id: 'orders' | 'customers' | 'payments' | 'dashboard';
  readonly title: string;
  readonly description: string;
  readonly href: `/features#${'orders' | 'customers' | 'payments' | 'dashboard'}`;
  readonly linkLabel: string;
}

export interface HowItWorksStep {
  readonly step: string;
  readonly title: string;
  readonly description: string;
}

export interface HomeCtaBandContent {
  readonly eyebrow: string;
  readonly heading: string;
  readonly description: string;
  readonly primaryLabel: string;
}

export const HOME_CONTENT = {
  metaTitle: 'F Commerce Order Desk',
  metaDescription:
    'A calm, structured order desk for Facebook, WhatsApp, and Instagram sellers. Track orders, customers, products, and payments in one place.',
  hero: {
    eyebrow: 'Built for social commerce teams',
    headline: 'Keep every chat order, customer, and payment in one calm desk.',
    subline:
      'Stop losing orders across Facebook comments, WhatsApp threads, and spreadsheets. F Commerce Order Desk turns daily social sales into a clear workflow from Pending to Delivered.',
    primaryCtaLabel: 'Start free',
    secondaryCtaLabel: 'See pricing',
    secondaryCtaHref: '/pricing',
    trustNotes: [
      'Free to start, no credit card required',
      'Built for Facebook, WhatsApp, and Instagram sellers',
      'Multi-currency and business timezone ready',
    ],
    screenshot: {
      lightSrc: '/marketing/dashboard-light.png',
      darkSrc: '/marketing/dashboard-dark.png',
      alt: 'F Commerce Order Desk seller dashboard showing daily sales totals, open orders, and recent order status updates.',
      caption: 'Live daily totals, open orders, and payment balances in one workspace.',
      placeholderLabel: 'Seller Dashboard Preview',
      placeholderSummary:
        'Daily order totals, due balances, stock alerts, and quick order entry built for busy chat sellers.',
    },
  } as HomeHeroContent,
  channelStrip: {
    label: 'Made for sellers closing orders across social channels',
    channels: [
      {
        id: 'facebook',
        name: 'Facebook',
        note: 'Pages, Messenger & live drops',
      },
      {
        id: 'whatsapp',
        name: 'WhatsApp',
        note: 'Direct chats & repeat buyers',
      },
      {
        id: 'instagram',
        name: 'Instagram',
        note: 'DMs, stories & product launches',
      },
    ] as readonly ChannelItem[],
  },
  painToSolution: {
    eyebrow: 'Why spreadsheets fall apart',
    heading: 'Three everyday chat-order headaches, solved cleanly.',
    problemLabel: 'The problem',
    solutionLabel: 'With Order Desk',
    items: [
      {
        problem: 'Orders buried in chat screenshots and notebooks',
        solution:
          'Log every order in one structured queue with statuses from Pending and Confirmed to Processing, Shipped, and Delivered.',
      },
      {
        problem: 'Guessing who paid an advance and who still owes COD',
        solution:
          'Record every partial payment, mobile-wallet deposit, and refund in an append-only ledger that calculates due balances automatically.',
      },
      {
        problem: 'Asking repeat buyers for their address all over again',
        solution:
          'Pull up any customer’s phone, delivery address, and full past order history in seconds while you reply.',
      },
    ] as readonly PainSolutionItem[],
  },
  featureHighlights: {
    eyebrow: 'Core workspace',
    heading: 'Four focused tools that work together.',
    description: 'No bloated ERP menus—just the screens your team uses every single day.',
    items: [
      {
        id: 'orders',
        title: 'Orders & status flow',
        description:
          'Capture catalog items, delivery deadlines, and notes, then move orders cleanly from Pending to Delivered.',
        href: '/features#orders',
        linkLabel: 'Explore orders',
      },
      {
        id: 'customers',
        title: 'Customer profiles',
        description:
          'Keep phone numbers, addresses, and complete purchase history one search away for every moderator.',
        href: '/features#customers',
        linkLabel: 'Explore customers',
      },
      {
        id: 'payments',
        title: 'Payments ledger',
        description:
          'Track cash on delivery, bank transfers, cards, and local mobile wallets with clear paid and due totals.',
        href: '/features#payments',
        linkLabel: 'Explore payments',
      },
      {
        id: 'dashboard',
        title: 'Daily dashboard',
        description:
          'Check revenue collected, open orders, and overdue deliveries aligned to your local business timezone.',
        href: '/features#dashboard',
        linkLabel: 'Explore dashboard',
      },
    ] as readonly HomeFeatureHighlight[],
    allFeaturesLabel: 'See all features',
  },
  howItWorks: {
    eyebrow: 'How it works',
    heading: 'From sign up to your first logged order in three steps.',
    stepPrefix: 'Step',
    steps: [
      {
        step: '01',
        title: 'Register your shop',
        description:
          'Create your free account, pick your currency and business timezone, and invite moderators if you work with a team.',
      },
      {
        step: '02',
        title: 'Add your products',
        description:
          'Set up items with sizes, colours, prices, and photos once so every order quote uses consistent numbers.',
      },
      {
        step: '03',
        title: 'Take orders & track payments',
        description:
          'Log orders as messages arrive, record advances or COD payments, and pack with confidence every morning.',
      },
    ] as readonly HowItWorksStep[],
  },
  storiesTeaser: {
    eyebrow: 'Customer stories',
    heading: 'Built for fashion, beauty, and home goods sellers.',
    description: 'See how social shops replace chaotic chat notes with one dependable order desk.',
    linkLabel: 'Read all stories',
  },
  pricingTeaser: {
    eyebrow: 'Pricing',
    heading: 'Simple plans. Start free today.',
    description: 'Every seller starts on the Free plan while Growth and Pro are coming soon.',
    linkLabel: 'Compare plans & BDT / USD pricing',
    comingSoonPriceLabel: 'Coming soon',
  },
  faqTeaser: {
    eyebrow: 'Common questions',
    heading: 'Quick answers before you begin.',
    linkLabel: 'View all FAQ',
    previewIds: ['free-plan-included', 'team-roles', 'supported-currencies'] as readonly string[],
  },
  finalCta: {
    eyebrow: 'Start in two minutes',
    heading: 'Replace scattered chat notes with one reliable order desk.',
    description:
      'Create your free workspace, set your currency and timezone, and log your next social order without spreadsheets.',
    primaryLabel: 'Start free',
  } as HomeCtaBandContent,
} as const;
