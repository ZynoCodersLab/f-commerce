'use client';

import type { ComponentType } from 'react';
import { Globe, LifeBuoy, Mail, MessageCircle, UsersRound } from 'lucide-react';
import { AppShell } from '@/components/shell/shell';
import { Card, Link } from '@/components/ui/primitives';
import { SITE_CONTENT, getSupportMailtoUrl, getWhatsAppUrl } from '@/content/marketing/site';
import { useRequireAuth } from '@/lib/auth-guard';

interface SupportChannel {
  id: string;
  title: string;
  description: string;
  linkLabel: string;
  href: string;
  icon: ComponentType<{ 'aria-hidden'?: boolean; size?: number }>;
  external?: boolean;
}

const SUPPORT_CHANNELS: readonly SupportChannel[] = [
  {
    id: 'email',
    title: 'Email support',
    description: 'Send us a note and we will reply by email, usually within 1 to 2 business days.',
    linkLabel: SITE_CONTENT.supportEmail,
    href: getSupportMailtoUrl(),
    icon: Mail,
  },
  {
    id: 'whatsapp',
    title: 'WhatsApp',
    description: 'Chat directly with our support desk on WhatsApp.',
    linkLabel: 'Chat on WhatsApp',
    href: getWhatsAppUrl(),
    icon: MessageCircle,
    external: true,
  },
  {
    id: 'facebook',
    title: 'Facebook',
    description: 'Send our support desk a message on Facebook.',
    linkLabel: 'Message on Facebook',
    href: SITE_CONTENT.facebookUrl,
    icon: Globe,
    external: true,
  },
  {
    id: 'community',
    title: 'Community group',
    description:
      'Share thoughts, get support, and connect with other sellers in the F Commerce Community Facebook group.',
    linkLabel: 'Join the Facebook group',
    href: SITE_CONTENT.facebookGroupUrl,
    icon: UsersRound,
    external: true,
  },
];

export default function SupportPage() {
  const ready = useRequireAuth();

  if (!ready) {
    return (
      <AppShell>
        <div className="p-8" role="status">
          <span className="sr-only">Loading...</span>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-8">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-ink">
            <LifeBuoy aria-hidden="true" className="shrink-0 text-sky-strong" size={22} />
            Support
          </h1>
          <p className="mt-1 text-sm text-body">
            Reach the support desk by email, WhatsApp, or Facebook, or join the community group to
            share thoughts and connect with other sellers.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {SUPPORT_CHANNELS.map((channel) => {
            const Icon = channel.icon;
            return (
              <Card aria-labelledby={`support-${channel.id}-title`} key={channel.id}>
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-md bg-sky-soft text-sky-strong">
                    <Icon aria-hidden={true} size={18} />
                  </span>
                  <div className="min-w-0">
                    <h2
                      className="text-lg font-semibold text-ink"
                      id={`support-${channel.id}-title`}
                    >
                      {channel.title}
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-body">{channel.description}</p>
                    <Link
                      className="mt-3 gap-2 font-semibold"
                      href={channel.href}
                      {...(channel.external
                        ? { target: '_blank', rel: 'noopener noreferrer' }
                        : {})}
                    >
                      {channel.linkLabel}
                    </Link>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
