import { CONTACT_TOPIC_LABELS, type ContactTopic } from '@f-commerce/contracts';

export interface ContactTopicOption {
  readonly value: ContactTopic;
  readonly label: string;
}

export const CONTACT_TOPIC_OPTIONS: readonly ContactTopicOption[] = [
  { value: 'SALES', label: CONTACT_TOPIC_LABELS.SALES },
  { value: 'SUPPORT', label: CONTACT_TOPIC_LABELS.SUPPORT },
  { value: 'PARTNERSHIP', label: CONTACT_TOPIC_LABELS.PARTNERSHIP },
  { value: 'OTHER', label: CONTACT_TOPIC_LABELS.OTHER },
] as const;

export const CONTACT_CONTENT = {
  metaTitle: 'Contact',
  metaDescription:
    'Send a message to the F Commerce Order Desk team or reach us directly on email, WhatsApp, or Facebook.',
  eyebrow: 'Contact us',
  heading: 'Talk with the Order Desk team',
  intro:
    'Have a question about moving your social shop off spreadsheets, setting up your team, or upcoming plans? Send us a note and we will reply by email.',
  formHeading: 'Send a message',
  formNote: 'We reply by email and do not store your message in a marketing database.',
  fields: {
    nameLabel: 'Name',
    namePlaceholder: 'Amina Rahman',
    emailLabel: 'Email',
    emailPlaceholder: 'you@shop.com',
    phoneLabel: 'Phone or WhatsApp (optional)',
    phoneDescription: 'Include your country code if you prefer a WhatsApp reply.',
    phonePlaceholder: '+880 1700 000000',
    topicLabel: 'Topic',
    topicPlaceholder: 'Select a topic',
    messageLabel: 'Message',
    messageDescription: 'At least 10 characters. Tell us a little about your shop or question.',
    messagePlaceholder: 'How can we help your team?',
  },
  submitLabel: 'Send message',
  submittingLabel: 'Sending...',
  waitingForCheckNote: 'Completing the human verification check before enabling send.',
  successHeading: 'Message sent',
  successMessage: 'Thanks, we got your message. We usually reply within 1 to 2 business days.',
  errors: {
    widgetLoadFailed: 'The contact form verification check could not load right now.',
    challengeFailed: 'We could not verify you are human. Please try again.',
    rateLimited: 'Too many messages. Please try again later or email us directly.',
    unavailable: 'We could not send your message right now.',
  },
  directHeading: 'Direct channels',
  directIntro: 'Prefer to message us directly? Reach our support desk on any channel below.',
  directEmailLabel: 'Email support',
  directWhatsAppLabel: 'Chat on WhatsApp',
  directFacebookLabel: 'Message on Facebook',
  responseTimeHeading: 'Response time',
  responseTimeBody:
    'Messages go straight to our support inbox. We usually reply within 1 to 2 business days.',
  noScriptNotice:
    'JavaScript is turned off in your browser, so the form verification widget cannot run. You can reach us directly using the email, WhatsApp, or Facebook links below.',
} as const;
