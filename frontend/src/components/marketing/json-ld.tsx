export interface JsonLdProps {
  data: Record<string, unknown> | readonly Record<string, unknown>[];
}

/**
 * Serialises structured data for `<script type="application/ld+json">` while
 * escaping `<` so no content value can terminate the script tag early.
 */
export function serialiseJsonLd(data: JsonLdProps['data']): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function JsonLd({ data }: JsonLdProps) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serialiseJsonLd(data) }}
    />
  );
}
