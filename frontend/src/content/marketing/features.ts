import type { ScreenshotAsset } from '@/components/marketing/screenshot-frame';

export type FeatureIconName =
  'shopping-bag' | 'users' | 'package' | 'wallet' | 'layout-dashboard' | 'user-plus' | 'globe';

export interface FeatureSectionItem {
  readonly id:
    'orders' | 'customers' | 'products' | 'payments' | 'dashboard' | 'team' | 'currencies-timezone';
  readonly eyebrow: string;
  readonly heading: string;
  readonly summary: string;
  readonly bullets: readonly string[];
  readonly icon: FeatureIconName;
  readonly screenshot?: ScreenshotAsset;
}

export interface RoadmapItem {
  readonly title: string;
  readonly summary: string;
}

export const FEATURES_CONTENT = {
  metaTitle: 'Features',
  metaDescription:
    'Explore orders, customers, product variants, the payments ledger, daily dashboard, team invites, and multi-currency timezone support in F Commerce Order Desk.',
  eyebrow: 'Product tour',
  heading: 'Everything a busy chat seller needs to stay on top of every order.',
  intro:
    'Every screen is designed around how social sellers actually work: fast entry from messages, clear payment balances, and one shared view for owners and staff.',
  jumpNavLabel: 'Jump to capability',
  includedLabel: 'Built into every workspace',
  capabilities: [
    {
      id: 'orders',
      eyebrow: 'Orders & status workflow',
      heading: 'Move orders from Pending to Delivered without losing a single message.',
      summary:
        'Log orders taken over Facebook Messenger, WhatsApp, or Instagram in seconds, attach delivery deadlines, and track every status transition in one clean queue.',
      bullets: [
        'Structured lifecycle from Pending, Confirmed, Processing, and Shipped to Delivered, Cancelled, or Returned',
        'Delivery deadline tracking in your business timezone with overdue visibility',
        'Snapshot pricing on every order line so later catalog edits never rewrite past receipts',
      ],
      icon: 'shopping-bag',
      screenshot: {
        lightSrc: '/marketing/orders-light.png',
        darkSrc: '/marketing/orders-dark.png',
        alt: 'F Commerce Order Desk orders list showing order statuses, customer names, delivery deadlines, and due balances.',
        caption:
          'Filter orders by status, due balance, or date range in one keyboard-friendly queue.',
        placeholderLabel: 'Orders & Workflow View',
        placeholderSummary:
          'Status filters, delivery deadlines, quick new-order entry, and live due balances per order.',
      },
    },
    {
      id: 'customers',
      eyebrow: 'Customers',
      heading: 'Know every repeat buyer before you reply to their next message.',
      summary:
        'Keep phone numbers, delivery addresses, notes, and complete order history together so anyone on your team can confirm an order without asking for details twice.',
      bullets: [
        'Fast lookup by name or phone number while taking orders',
        'Full order history and spending summary on every customer profile',
        'Clean archive support without breaking historical orders',
      ],
      icon: 'users',
      screenshot: {
        lightSrc: '/marketing/customers-light.png',
        darkSrc: '/marketing/customers-dark.png',
        alt: 'F Commerce Order Desk customers directory showing repeat buyers, contact numbers, and order counts.',
        caption: 'Instant buyer history and delivery details whenever a customer messages back.',
        placeholderLabel: 'Customer Directory View',
        placeholderSummary:
          'Searchable buyer records with phone numbers, delivery addresses, and past order totals.',
      },
    },
    {
      id: 'products',
      eyebrow: 'Products, variants & images',
      heading: 'Organise sizes, colours, and photos once so every order line stays accurate.',
      summary:
        'Build a catalog with categories, variant matrices, and Cloudinary-hosted product photos, and pick exact variants directly inside the order form.',
      bullets: [
        'Simple items and multi-option variant matrices (size, colour, pack) with individual pricing',
        'Product image uploads stored cleanly and visible while selecting order items',
        'Safe variant archiving that keeps past order lines readable',
      ],
      icon: 'package',
      screenshot: {
        lightSrc: '/marketing/products-light.png',
        darkSrc: '/marketing/products-dark.png',
        alt: 'F Commerce Order Desk product catalog showing items with photos, variant counts, and stock statuses.',
        caption:
          'Structured product variants keep quotes and order totals consistent across your team.',
        placeholderLabel: 'Catalog & Variants View',
        placeholderSummary:
          'Categories, variant matrices, pricing, and product imagery ready for fast order entry.',
      },
    },
    {
      id: 'payments',
      eyebrow: 'Payments ledger',
      heading: 'See every advance, partial payment, refund, and remaining due balance.',
      summary:
        'An append-only payments ledger records cash on delivery, mobile wallets, bank transfers, and card payments against each order so balances stay auditable.',
      bullets: [
        'Automatic Paid, Partial, Unpaid, and Refund Owed status derived from ledger entries',
        'Support for local mobile wallets (bKash, Nagad, Rocket) alongside cash, bank, and card',
        'Owner-only void and refund controls that preserve a clear audit trail',
      ],
      icon: 'wallet',
      screenshot: {
        lightSrc: '/marketing/payments-light.png',
        darkSrc: '/marketing/payments-dark.png',
        alt: 'F Commerce Order Desk payments ledger showing recorded payments, methods, references, and order balances.',
        caption: 'Every advance payment and refund sits in one auditable ledger.',
        placeholderLabel: 'Payments Ledger View',
        placeholderSummary:
          'Append-only payment and refund log filtered by method, type, and date range.',
      },
    },
    {
      id: 'dashboard',
      eyebrow: 'Daily dashboard',
      heading: 'Start every morning knowing what needs packing, shipping, and collecting.',
      summary:
        'Check today, this week, or this month in one glance: revenue collected, balances still due, open orders by stage, and stock alerts.',
      bullets: [
        'Switch between Today, 7 days, 30 days, and This month with period comparisons',
        'Clear getting-started checklist for new shops and quick actions for daily work',
        'Aligned to your configured business timezone so midnight never splits the wrong day',
      ],
      icon: 'layout-dashboard',
      screenshot: {
        lightSrc: '/marketing/dashboard-light.png',
        darkSrc: '/marketing/dashboard-dark.png',
        alt: 'F Commerce Order Desk seller dashboard showing daily sales, unpaid balances, and open order counts.',
        caption: 'One calm daily overview built for repeated morning and evening check-ins.',
        placeholderLabel: 'Seller Dashboard View',
        placeholderSummary:
          'Headline revenue, open order counts, overdue deliveries, and recent activity in your business zone.',
      },
    },
    {
      id: 'team',
      eyebrow: 'Team invites & roles',
      heading: 'Bring staff onto the same desk without handing over owner controls.',
      summary:
        'Invite moderators and order handlers by email with time-limited links, assign Owner or Staff roles, and remove access cleanly whenever someone leaves.',
      bullets: [
        'Email invitation links that expire automatically and work once',
        'Role separation between Owners (settings, team, refunds, voids) and Staff (daily orders and customers)',
        'Immediate access revocation on removal or role change',
      ],
      icon: 'user-plus',
    },
    {
      id: 'currencies-timezone',
      eyebrow: 'Currencies & business timezone',
      heading: 'Run your desk in your own currency and your own local business day.',
      summary:
        'Choose your shop currency and IANA timezone during onboarding or in settings so every price, report window, and delivery deadline matches how your team actually counts the day.',
      bullets: [
        'Multi-currency support including USD, BDT, EUR, GBP, INR, and more',
        'Payment methods tailored automatically to your active currency',
        'Business-timezone date boundaries so remote staff always see the same business day',
      ],
      icon: 'globe',
    },
  ] as readonly FeatureSectionItem[],
  roadmap: {
    eyebrow: 'On the roadmap',
    heading: 'What we are building next',
    description:
      'We ship in focused slices based on seller workflows. These capabilities are planned next, with no fixed release dates yet.',
    items: [
      {
        title: 'Inventory',
        summary:
          'Automatic stock reservation on order creation, deduction on confirmation, and restoration on cancellation or return.',
      },
      {
        title: 'Delivery and shipping',
        summary:
          'Courier selection, tracking numbers, shipping address formatting, and delivery milestone history.',
      },
      {
        title: 'Invoices',
        summary:
          'Clean printable customer invoices with business details, itemised totals, and payment status.',
      },
      {
        title: 'Reports',
        summary:
          'Exportable sales, collection, and top-product summaries for bookkeeping and monthly reviews.',
      },
    ] as readonly RoadmapItem[],
  },
  ctaBand: {
    eyebrow: 'Try the desk',
    heading: 'Set up your shop in minutes and log your next order cleanly.',
    description:
      'Start on the Free plan today with full access to orders, customers, catalog variants, payments, and team roles.',
    primaryLabel: 'Start free',
  },
} as const;
