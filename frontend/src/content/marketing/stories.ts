export interface CustomerStory {
  readonly id: string;
  readonly shopName: string;
  readonly businessType: string;
  readonly location: string;
  readonly channels: readonly string[];
  readonly quote: string;
  readonly narrator: string;
  readonly outcomes: readonly string[];
  /** When true, UI renders a visible "Sample story" badge (AC-9). */
  readonly isSample: boolean;
}

export const STORIES_CONTENT = {
  metaTitle: 'Customer Stories',
  metaDescription:
    'See how fashion, cosmetics, and home goods social sellers organise daily chat orders, variants, and advance payments with F Commerce Order Desk.',
  eyebrow: 'Customer stories',
  heading: 'How social commerce teams keep daily orders calm and accurate.',
  intro:
    'From seasonal clothing drops to repeat skincare orders, see how structured order tracking replaces scattered screenshots and spreadsheets.',
  sampleLabel: 'Sample story',
  outcomesHeading: 'Key outcomes',
  stories: [
    {
      id: 'fashion-seller',
      // TODO(launch): replace sample fashion seller story with a real verified customer story (set isSample: false)
      shopName: 'Loom & Thread Studio',
      businessType: 'Fashion & Apparel Seller',
      location: 'Dhaka',
      channels: ['Facebook', 'Instagram', 'WhatsApp'],
      quote:
        'Before F Commerce Order Desk, two moderators could confirm the same dress in different sizes and nobody knew who paid an advance. Now every variant and partial payment sits on one screen.',
      narrator: 'Farhana, Shop Owner',
      outcomes: [
        'Cut order confirmation mistakes during weekend live sales',
        'Tracked advance mobile-wallet payments alongside remaining COD balances',
        'Onboarded two chat moderators with Staff access in ten minutes',
      ],
      isSample: true,
    },
    {
      id: 'cosmetics-seller',
      // TODO(launch): replace sample cosmetics seller story with a real verified customer story (set isSample: false)
      shopName: 'Petal & Glow Skincare',
      businessType: 'Cosmetics & Beauty Seller',
      location: 'London',
      channels: ['Instagram', 'WhatsApp'],
      quote:
        'Half of our revenue comes from repeat buyers messaging on WhatsApp. Pulling up their last shade, address, and payment status in two seconds completely changed how fast we reply.',
      narrator: 'Nadia, Founder',
      outcomes: [
        'Instant repeat-buyer lookup without scrolling old chat threads',
        'Consistent bundle and shade pricing from the variant catalog',
        'Clear morning packing list aligned to the shop’s local timezone',
      ],
      isSample: true,
    },
    {
      id: 'home-goods-seller',
      // TODO(launch): replace sample home goods seller story with a real verified customer story (set isSample: false)
      shopName: 'Clay & Linen Home',
      businessType: 'Home Goods & Decor Seller',
      location: 'Toronto',
      channels: ['Facebook', 'Instagram'],
      quote:
        'Custom decor orders take deposits up front and final payment on dispatch. The append-only payments ledger gave us one trustworthy number for what is paid and what is still due.',
      narrator: 'Tariq, Operations Lead',
      outcomes: [
        'Zero lost deposit records across multi-week made-to-order items',
        'Separated owner refund approvals from daily staff order updates',
        'Replaced three fragile spreadsheets with one shared dashboard',
      ],
      isSample: true,
    },
  ] as readonly CustomerStory[],
  ctaBand: {
    eyebrow: 'Build your own workflow',
    heading: 'Bring the same clarity to your next social sales drop.',
    description:
      'Start free today and log your orders, customers, and payments from one calm workspace.',
    primaryLabel: 'Start free',
  },
} as const;
