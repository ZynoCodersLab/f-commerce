'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mail, MessageCircle } from 'lucide-react';
import { CONTACT_LIMITS, ContactRequestSchema } from '@f-commerce/contracts';
import { Button, Field, Input, Select, Textarea } from '@/components/ui/primitives';
import { CONTACT_CONTENT, CONTACT_TOPIC_OPTIONS } from '@/content/marketing/contact';
import { SITE_CONTENT, getSupportMailtoUrl, getWhatsAppUrl } from '@/content/marketing/site';
import { submitContactForm } from '@/lib/contact-client';
import { TurnstileWidget } from './turnstile-widget';

type ContactFieldName = 'name' | 'email' | 'phone' | 'topic' | 'message';
type FieldErrors = Partial<Record<ContactFieldName, string>>;

const FIELD_ORDER: readonly ContactFieldName[] = ['name', 'email', 'phone', 'topic', 'message'];

type BannerErrorKind = 'widget_failed' | 'challenge_failed' | 'rate_limited' | 'unavailable';

interface BannerErrorState {
  kind: BannerErrorKind;
  seq: number;
}

interface ContactFormProps {
  siteKey: string;
}

function DirectFallbackLinks({ includeWhatsApp }: { includeWhatsApp: boolean }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <a
        href={getSupportMailtoUrl()}
        className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
      >
        <Mail aria-hidden="true" size={16} />
        <span>{SITE_CONTENT.supportEmail}</span>
      </a>
      {includeWhatsApp && (
        <a
          href={getWhatsAppUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          <MessageCircle aria-hidden="true" size={16} />
          <span>{CONTACT_CONTENT.directWhatsAppLabel}</span>
        </a>
      )}
    </div>
  );
}

/**
 * Public contact form backed by Cloudflare Turnstile and `POST /api/contact`
 * (spec 0015 AC-13, AC-14, AC-17).
 */
export function ContactForm({ siteKey }: ContactFormProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [topic, setTopic] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [bannerError, setBannerError] = useState<BannerErrorState | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const topicRef = useRef<HTMLSelectElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);

  const showBannerError = useCallback((kind: BannerErrorKind) => {
    setBannerError((prev) => ({ kind, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (bannerError) {
      alertRef.current?.focus();
    }
  }, [bannerError]);

  useEffect(() => {
    if (submitted) {
      successRef.current?.focus();
    }
  }, [submitted]);

  const clearFieldError = (field: ContactFieldName) => {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    if (bannerError && bannerError.kind !== 'widget_failed') {
      setBannerError(null);
    }
  };

  const focusFirstInvalid = (errors: FieldErrors) => {
    const refs: Record<ContactFieldName, React.RefObject<HTMLElement | null>> = {
      name: nameRef,
      email: emailRef,
      phone: phoneRef,
      topic: topicRef,
      message: messageRef,
    };

    for (const field of FIELD_ORDER) {
      if (errors[field]) {
        refs[field].current?.focus();
        return;
      }
    }
  };

  const handleTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token);
    setWidgetFailed(false);
    setBannerError((prev) => (prev && prev.kind !== 'rate_limited' ? null : prev));
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken('');
  }, []);

  const handleTurnstileError = useCallback(() => {
    setTurnstileToken('');
    setWidgetFailed(true);
    showBannerError('widget_failed');
  }, [showBannerError]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !turnstileToken) return;

    const candidate = {
      name,
      email,
      phone,
      topic,
      message,
      turnstileToken,
      website: website || undefined,
    };

    const parsed = ContactRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (
          typeof key === 'string' &&
          FIELD_ORDER.includes(key as ContactFieldName) &&
          !(key in nextErrors)
        ) {
          nextErrors[key as ContactFieldName] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      focusFirstInvalid(nextErrors);
      return;
    }

    setFieldErrors({});
    setBannerError(null);
    setSubmitting(true);

    try {
      const result = await submitContactForm(parsed.data);

      if (result.status === 'accepted') {
        setSubmitted(true);
        return;
      }

      if (result.status === 'validation_error') {
        const serverFields: FieldErrors = {};
        for (const field of FIELD_ORDER) {
          if (result.fields[field]) {
            serverFields[field] = result.fields[field];
          }
        }
        if (Object.keys(serverFields).length > 0) {
          setFieldErrors(serverFields);
          focusFirstInvalid(serverFields);
        } else {
          showBannerError('unavailable');
        }
        return;
      }

      if (result.status === 'challenge_failed') {
        setTurnstileToken('');
        setResetKey((prev) => prev + 1);
        showBannerError('challenge_failed');
        return;
      }

      if (result.status === 'rate_limited') {
        showBannerError('rate_limited');
        return;
      }

      showBannerError('unavailable');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div
        ref={successRef}
        tabIndex={-1}
        role="status"
        className="rounded-lg border border-success/30 bg-success-soft p-6 text-success focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 shrink-0" size={20} />
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-ink">{CONTACT_CONTENT.successHeading}</h2>
            <p className="text-base leading-relaxed text-body">{CONTACT_CONTENT.successMessage}</p>
          </div>
        </div>
      </div>
    );
  }

  const canSubmit = Boolean(turnstileToken) && !submitting && !widgetFailed;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-ink">{CONTACT_CONTENT.formHeading}</h2>
        <p className="mt-1 text-sm text-muted">{CONTACT_CONTENT.formNote}</p>
      </div>

      {bannerError && (
        <div
          ref={alertRef}
          tabIndex={-1}
          role="alert"
          className="rounded-md border border-danger/40 bg-danger-soft p-4 text-sm text-danger focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          {bannerError.kind === 'widget_failed' && (
            <>
              <p className="font-semibold">{CONTACT_CONTENT.errors.widgetLoadFailed}</p>
              <DirectFallbackLinks includeWhatsApp />
            </>
          )}
          {bannerError.kind === 'challenge_failed' && (
            <p className="font-semibold">{CONTACT_CONTENT.errors.challengeFailed}</p>
          )}
          {bannerError.kind === 'rate_limited' && (
            <>
              <p className="font-semibold">{CONTACT_CONTENT.errors.rateLimited}</p>
              <DirectFallbackLinks includeWhatsApp={false} />
            </>
          )}
          {bannerError.kind === 'unavailable' && (
            <>
              <p className="font-semibold">{CONTACT_CONTENT.errors.unavailable}</p>
              <DirectFallbackLinks includeWhatsApp />
            </>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <Field
          label={CONTACT_CONTENT.fields.nameLabel}
          htmlFor="contact-name"
          error={fieldErrors.name}
        >
          <Input
            ref={nameRef}
            id="contact-name"
            name="name"
            type="text"
            autoComplete="name"
            maxLength={CONTACT_LIMITS.nameMax}
            enterKeyHint="next"
            placeholder={CONTACT_CONTENT.fields.namePlaceholder}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearFieldError('name');
            }}
            required
          />
        </Field>

        <Field
          label={CONTACT_CONTENT.fields.emailLabel}
          htmlFor="contact-email"
          error={fieldErrors.email}
        >
          <Input
            ref={emailRef}
            id="contact-email"
            name="email"
            type="email"
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={CONTACT_LIMITS.emailMax}
            enterKeyHint="next"
            placeholder={CONTACT_CONTENT.fields.emailPlaceholder}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearFieldError('email');
            }}
            required
          />
        </Field>

        <Field
          label={CONTACT_CONTENT.fields.phoneLabel}
          htmlFor="contact-phone"
          description={CONTACT_CONTENT.fields.phoneDescription}
          error={fieldErrors.phone}
        >
          <Input
            ref={phoneRef}
            id="contact-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={CONTACT_LIMITS.phoneMax}
            enterKeyHint="next"
            placeholder={CONTACT_CONTENT.fields.phonePlaceholder}
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              clearFieldError('phone');
            }}
          />
        </Field>

        <Field
          label={CONTACT_CONTENT.fields.topicLabel}
          htmlFor="contact-topic"
          error={fieldErrors.topic}
        >
          <Select
            ref={topicRef}
            id="contact-topic"
            name="topic"
            value={topic}
            onChange={(event) => {
              setTopic(event.target.value);
              clearFieldError('topic');
            }}
            required
          >
            <option value="">{CONTACT_CONTENT.fields.topicPlaceholder}</option>
            {CONTACT_TOPIC_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={CONTACT_CONTENT.fields.messageLabel}
          htmlFor="contact-message"
          description={CONTACT_CONTENT.fields.messageDescription}
          error={fieldErrors.message}
        >
          <Textarea
            ref={messageRef}
            id="contact-message"
            name="message"
            rows={5}
            maxLength={CONTACT_LIMITS.messageMax}
            placeholder={CONTACT_CONTENT.fields.messagePlaceholder}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              clearFieldError('message');
            }}
            required
          />
        </Field>

        {/* Off-screen honeypot field ignored by keyboards and screen readers (AC-13). */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px overflow-hidden opacity-0"
        >
          <label htmlFor="contact-website">Website</label>
          <input
            id="contact-website"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <TurnstileWidget
            siteKey={siteKey}
            resetKey={resetKey}
            onToken={handleTurnstileToken}
            onExpire={handleTurnstileExpire}
            onError={handleTurnstileError}
          />
          {!turnstileToken && !widgetFailed && (
            <p className="text-xs text-muted">{CONTACT_CONTENT.waitingForCheckNote}</p>
          )}
        </div>

        <Button type="submit" disabled={!canSubmit} className="w-full sm:w-auto">
          {submitting ? CONTACT_CONTENT.submittingLabel : CONTACT_CONTENT.submitLabel}
        </Button>
      </form>
    </div>
  );
}
